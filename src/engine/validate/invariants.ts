// 自测：构建产物的不变量检查；与 engine/check/invariants.py 对齐
// 不比对某一版的具体数字，只检查产物必须成立的关系
import { spawnSync } from "node:child_process";
import { statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { canonicalJson, readJsonFile } from "../io/json.ts";
import { getConfig } from "../shared/config.ts";
import { ROOT, outputDir } from "../shared/paths.ts";
import { pyListRepr, pyStr } from "../shared/pyformat.ts";
import { codePointLength, pyStrip } from "../text/unicode.ts";
import type {
  BookIndex,
  BookManifest,
  BooksCatalog,
  WireProofEvent,
  TextPayload,
  VolumePayload,
} from "../shared/contracts/index.ts";

const INDEX_BUDGET = 120 * 1024;
const COVER_BUDGET = 24 * 1024;

class Checker {
  errors: string[] = [];

  check(condition: boolean, message: string): void {
    if (!condition) this.errors.push(message);
  }
}

function formatKb(bytes: number): number {
  return Math.round(bytes / 1024);
}

function checkEvent(
  slug: string,
  event: WireProofEvent,
  paragraphs: Map<string, string>,
  checker: Checker,
  seen: Set<string>,
  allowMissingParagraph = false,
): void {
  const eid = event.eid;
  checker.check(!seen.has(eid), `${slug}: 事件 ${eid} 重复出现`);
  seen.add(eid);

  const location = event.location;
  const span = location.span;
  const pid = location.pid;
  if (location.status === "located" && span && !allowMissingParagraph) {
    const text = pid === null ? undefined : paragraphs.get(pid);
    checker.check(text !== undefined, `${slug}/${eid}: located 但段落 ${pyStr(pid)} 不在本章`);
    if (text !== undefined) {
      checker.check(
        0 <= span[0] && span[0] < span[1] && span[1] <= codePointLength(text),
        `${slug}/${eid}: span ${pyListRepr(span)} 越界（段落 ${codePointLength(text)} 字）`,
      );
      const deletion = location.deletion;
      if (deletion) {
        checker.check(
          deletion.at >= 0 && deletion.at <= codePointLength(text),
          `${slug}/${eid}: 删除点 ${pyStr(deletion.at)} 越界`,
        );
      }
    }
  }
  const parts = location.parts;
  if (parts && parts.length > 0) {
    const change = event.change ?? { before: null, after: null, action: "replace" };
    const segments = (change.after || change.before || "")
      .split("⏎")
      .filter((segment) => pyStrip(segment) !== "");
    checker.check(
      parts.length === segments.length,
      `${slug}/${eid}: parts ${parts.length} 段与 ⏎ 切出的 ${segments.length} 段对不上`,
    );
    for (const part of parts) {
      const partText = paragraphs.get(part.pid);
      checker.check(partText !== undefined, `${slug}/${eid}: parts 段落 ${part.pid} 不在本章`);
      if (partText !== undefined) {
        const [start, end] = part.span;
        checker.check(
          0 <= start && start < end && end <= codePointLength(partText),
          `${slug}/${eid}: parts 区间 ${pyListRepr(part.span)} 越界（段落 ${codePointLength(partText)} 字）`,
        );
      }
    }
  }
  if (location.occurrence !== null && location.occurrence !== undefined) {
    checker.check(location.occurrence >= 1, `${slug}/${eid}: occurrence 必须 ≥ 1`);
  }
}

function checkBook(slug: string, dataRoot: string, checker: Checker): Record<string, number> {
  const bookDir = join(dataRoot, slug);
  const index = readJsonFile<BookIndex>(join(bookDir, "index.json"));
  const manifest = readJsonFile<BookManifest>(join(bookDir, "manifest.json"));
  const stats = index.stats;

  checker.check(index.data_version === manifest.data_version, `${slug}: index 与 manifest 版本不一致`);
  checker.check(
    canonicalJson(stats) === canonicalJson(manifest.stats),
    `${slug}: 统计与 manifest 不一致`,
  );

  // 体积预算：首屏要下的东西别悄悄长胖
  const indexSize = statSync(join(bookDir, "index.json")).size;
  checker.check(
    indexSize < INDEX_BUDGET,
    `${slug}: index.json ${formatKb(indexSize)} KB，超出 ${formatKb(INDEX_BUDGET)} KB 预算`,
  );
  const cover = join(bookDir, "cover.webp");
  let coverSize: number | null = null;
  try {
    coverSize = statSync(cover).size;
  } catch {
    coverSize = null;
  }
  if (coverSize !== null) {
    checker.check(
      coverSize < COVER_BUDGET,
      `${slug}: cover.webp ${formatKb(coverSize)} KB，超出 ${formatKb(COVER_BUDGET)} KB 预算`,
    );
  }
  for (const volume of index.volumes) {
    for (const chapterRef of volume.chapters) {
      const chapterPayload = readJsonFile<VolumePayload & { paragraphs?: unknown }>(join(bookDir, chapterRef.file));
      const textPayload = readJsonFile<TextPayload>(join(bookDir, chapterRef.text_file));
      // 有事件的章必须带正文（详情里的「正文上下文」全靠它）；空事件章可以只留章节信息
      if (chapterPayload.events.length > 0 && textPayload.paragraphs.length === 0) {
        checker.check(false, `${slug}: ${chapterRef.id} 有事件却没有正文段落`);
      }
      // 正文单独成片后章节引用必须同时给出两个文件；事件分片里不许再藏 paragraphs
      checker.check(
        "text_file" in chapterRef && "file" in chapterRef,
        `${slug}: ${chapterRef.id} 的章节引用缺少 file 或 text_file`,
      );
      checker.check(
        !("paragraphs" in chapterPayload),
        `${slug}: ${chapterRef.id} 的事件分片里混进了 paragraphs（正文应只在 texts/ 分片）`,
      );
      checker.check(
        !("paragraph_count" in chapterRef),
        `${slug}: ${chapterRef.id} 又带上了没人读的 paragraph_count`,
      );
    }
  }

  const seen = new Set<string>();
  let located = 0;
  let unresolved = 0;
  let chapterOnly = 0;
  let revised = 0;

  const events: WireProofEvent[] = [...(index.unassigned_events ?? [])];
  for (const volume of index.volumes) {
    for (const chapterRef of volume.chapters) {
      const chapter = readJsonFile<VolumePayload>(join(bookDir, chapterRef.file));
      const text = readJsonFile<TextPayload>(join(bookDir, chapterRef.text_file));
      const paragraphs = new Map<string, string>();
      for (const paragraph of text.paragraphs) paragraphs.set(paragraph.pid, paragraph.text);
      events.push(...chapter.events);
      checker.check(
        chapter.events.length === chapterRef.event_count,
        `${slug}: 章 ${chapterRef.id} 事件数与卷目录不符`,
      );
      for (const event of chapter.events) {
        checkEvent(slug, event, paragraphs, checker, seen);
        const status = event.location.status;
        if (status === "located") located += 1;
        else if (status === "unresolved") unresolved += 1;
        else if (status === "chapter_only") chapterOnly += 1;
        else if (status === "revised") revised += 1;
      }
    }
  }

  for (const event of index.unassigned_events ?? []) {
    checkEvent(slug, event, new Map(), checker, seen, true);
    if (event.location.status === "revised") revised += 1;
  }

  checker.check(seen.size === stats.events, `${slug}: 事件去重后 ${seen.size} ≠ 统计 ${stats.events}`);
  checker.check(located === stats.located, `${slug}: located ${located} ≠ 统计 ${stats.located}`);
  checker.check(unresolved === stats.unresolved, `${slug}: unresolved ${unresolved} ≠ 统计 ${stats.unresolved}`);
  checker.check(
    chapterOnly === stats.chapter_only,
    `${slug}: chapter_only ${chapterOnly} ≠ 统计 ${stats.chapter_only}`,
  );
  checker.check(revised === stats.revised, `${slug}: revised ${revised} ≠ 统计 ${stats.revised}`);
  return { events: stats.events, located, chapter_only: chapterOnly };
}

interface InvariantsOptions {
  build: boolean;
  out: string;
  help: boolean;
}

function parseOptions(argv: string[]): InvariantsOptions {
  const options: InvariantsOptions = { build: false, out: getConfig("paths.out") as string, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const item = argv[index] as string;
    if (item === "--build") {
      options.build = true;
    } else if (item === "-o" || item === "--out") {
      const value = argv[index + 1];
      if (value === undefined) throw new Error(`${item} 缺少参数`);
      options.out = value;
      index += 1;
    } else if (item.startsWith("--out=")) {
      options.out = item.slice("--out=".length);
    } else if (item === "-h" || item === "--help") {
      options.help = true;
    } else {
      throw new Error(`未知选项：${item}`);
    }
  }
  return options;
}

export function main(argv: string[] = []): number {
  const options = parseOptions(argv);
  if (options.help) {
    console.log("用法：node src/engine/cli/main.ts check invariants [--build] [-o/--out <目录>]");
    return 0;
  }
  const dataRoot = join(outputDir(options.out), "data");

  if (options.build) {
    const cliEntry = resolve(dirname(fileURLToPath(import.meta.url)), "../cli/main.ts");
    const result = spawnSync(process.execPath, [cliEntry, "build", "--out", options.out], {
      cwd: ROOT,
      stdio: "inherit",
    });
    if (result.status !== 0) {
      console.log("[失败] 构建未通过，先修构建");
      return 1;
    }
  }

  const catalog = readJsonFile<BooksCatalog>(join(dataRoot, "books.json"));
  const checker = new Checker();
  const summary: Array<[string, Record<string, number>]> = [];
  for (const entry of catalog.books) {
    summary.push([entry.slug, checkBook(entry.slug, dataRoot, checker)]);
  }

  for (const [slug, counts] of summary) {
    console.log(
      `[自测] ${slug}：events=${counts.events} located=${counts.located} chapter_only=${counts.chapter_only}`,
    );
  }
  if (checker.errors.length > 0) {
    console.log(`[失败] ${checker.errors.length} 项不成立：`);
    for (const message of checker.errors.slice(0, 40)) console.log(`  - ${message}`);
    return 1;
  }
  console.log("[通过] 产物不变量全部成立");
  return 0;
}
