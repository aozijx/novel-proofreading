// 产物回归基线：对 <out>/data 生成结构化快照，用于构建产物回归对照
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { listFilesRecursive } from "../io/fs.ts";
import { sha256Hex } from "../io/hash.ts";
import { canonicalHash, canonicalJson, readJsonFile } from "../io/json.ts";
import { displayPath, outputDir, ROOT } from "../common/paths.ts";
import { expectPositionals, optionString, parseArgs, UsageError } from "../ops/args.ts";
import { buildFingerprint } from "../build/meta.ts";
import { compareCodePoints } from "../text/unicode.ts";
import type { JsonObject } from "../../../contracts/index.ts";

const SNAPSHOT_SCHEMA_VERSION = 3;

interface BookEntry {
  slug: string;
}

interface BooksFile {
  books: BookEntry[];
}

interface ChapterRef {
  id: string;
  file: string;
  text_file: string;
}

interface VolumeRef {
  id: string;
  chapters: ChapterRef[];
}

interface ArtifactEvent {
  eid: string;
  location: JsonObject;
  [key: string]: unknown;
}

interface IndexFile {
  content_version: string;
  data_version: string;
  stats: JsonObject;
  volumes: VolumeRef[];
  unassigned_events: ArtifactEvent[];
}

interface VolumePayload {
  chapter: JsonObject | null;
  events: ArtifactEvent[];
}

interface TextPayload {
  chapter_id: string;
  paragraphs: JsonObject[];
}

interface ArtifactDigests {
  events: string;
  locations: string;
  texts: string;
  chapters: string;
  index: string;
  manifest: string;
}

interface BookSnapshot {
  content_version: string;
  stats: JsonObject;
  counts: {
    events: number;
    chapters: number;
    texts: number;
    unassigned: number;
  };
  file_count: number;
  tree_sha256: string;
  digests: ArtifactDigests;
}

interface ArtifactSnapshot {
  schema_version: number;
  books_json: string;
  books: Record<string, BookSnapshot>;
  overall: string;
}

interface SnapshotDiff {
  path: string;
  left: unknown;
  right: unknown;
}

// 基线只比「内容」：时间戳与代码指纹派生字段（build_version、data_version）不进摘要，
// 否则每次改构建代码都要重录基线；版本字段本身由 check products 校验
function manifestForDigest(manifest: Record<string, unknown>): Record<string, unknown> {
  const copy = { ...manifest };
  delete copy.generated_at;
  delete copy.build_version;
  delete copy.data_version;
  return copy;
}

// index.json 同理：data_version 是缓存键，改代码就会变，不该计入内容基线
function indexForDigest(index: Record<string, unknown>): Record<string, unknown> {
  const copy = { ...index };
  delete copy.data_version;
  return copy;
}

function captureBook(bookDir: string): BookSnapshot {
  const index = readJsonFile<IndexFile>(join(bookDir, "index.json"));
  const manifest = readJsonFile<Record<string, unknown>>(join(bookDir, "manifest.json"));
  const manifestRest = manifestForDigest(manifest);
  const indexRest = indexForDigest(index as unknown as Record<string, unknown>);

  const files = listFilesRecursive(bookDir);
  const treeEntries: string[] = [];
  for (const relativePath of files) {
    const fullPath = join(bookDir, relativePath);
    const hash = relativePath === "manifest.json"
      ? canonicalHash(manifestRest)
      : relativePath === "index.json"
        ? canonicalHash(indexRest)
        : sha256Hex(readFileSync(fullPath));
    treeEntries.push(`${relativePath}\0${hash}`);
  }

  const chapterEvents: Array<{ chapter_id: string; events: ArtifactEvent[] }> = [];
  const chapterMeta: Array<{ chapter_id: string; chapter: JsonObject | null }> = [];
  const texts: Array<{ chapter_id: string; paragraphs: JsonObject[] }> = [];
  const locations: Array<{ eid: string; location: JsonObject }> = [];

  for (const volume of index.volumes ?? []) {
    for (const ref of volume.chapters ?? []) {
      const volumePayload = readJsonFile<VolumePayload>(join(bookDir, ref.file));
      const events = volumePayload.events ?? [];
      chapterEvents.push({ chapter_id: ref.id, events });
      chapterMeta.push({ chapter_id: ref.id, chapter: volumePayload.chapter ?? null });
      for (const event of events) locations.push({ eid: event.eid, location: event.location });
      const textPayload = readJsonFile<TextPayload>(join(bookDir, ref.text_file));
      texts.push({ chapter_id: textPayload.chapter_id ?? ref.id, paragraphs: textPayload.paragraphs ?? [] });
    }
  }

  const unassigned = index.unassigned_events ?? [];
  for (const event of unassigned) locations.push({ eid: event.eid, location: event.location });
  const sortedLocations = locations.toSorted((left, right) => compareCodePoints(left.eid, right.eid)
    || compareCodePoints(canonicalJson(left.location), canonicalJson(right.location)));

  const chapterEventCount = chapterEvents.reduce((total, entry) => total + entry.events.length, 0);
  return {
    content_version: typeof index.content_version === "string" ? index.content_version : "",
    stats: (index.stats ?? {}) as JsonObject,
    counts: {
      events: chapterEventCount + unassigned.length,
      chapters: chapterEvents.length,
      texts: texts.length,
      unassigned: unassigned.length,
    },
    file_count: files.length,
    tree_sha256: sha256Hex(treeEntries.join("\n")),
    digests: {
      events: canonicalHash({ chapters: chapterEvents, unassigned_events: unassigned }),
      locations: canonicalHash(sortedLocations),
      texts: canonicalHash(texts),
      chapters: canonicalHash(chapterMeta),
      index: canonicalHash(indexRest),
      manifest: canonicalHash(manifestRest),
    },
  };
}

// 基线必须录「当前代码构建出来的产物」：产物指纹与当前指纹不一致时拒绝写入，
// 否则基线会把过期产物固化下来，之后每次重建都会报一堆与本轮改动无关的差异
function assertBuiltByCurrentTool(dataRoot: string, slugs: readonly string[]): void {
  const current = buildFingerprint();
  const stale: string[] = [];
  for (const slug of slugs) {
    const manifestPath = join(dataRoot, slug, "manifest.json");
    if (!existsSync(manifestPath)) continue;
    const manifest = readJsonFile<Record<string, unknown>>(manifestPath);
    if (manifest.build_version !== current) {
      stale.push(`${slug}（产物 ${displayTextValue(manifest.build_version)}，当前 ${current}）`);
    }
  }
  if (stale.length > 0) {
    throw new Error(`产物不是由当前代码构建，先重建再 capture 基线：\n  ${stale.join("\n  ")}\n  重建：npm run build:data`);
  }
}

function displayTextValue(value: unknown): string {
  return typeof value === "string" && value !== "" ? value : "<缺失>";
}

export function captureSnapshot(outDir: string): ArtifactSnapshot {
  const dataRoot = join(outDir, "data");
  const booksPath = join(dataRoot, "books.json");
  const booksRaw = readFileSync(booksPath);
  const booksFile = JSON.parse(booksRaw.toString("utf8")) as BooksFile;
  if (!Array.isArray(booksFile.books)) throw new Error(`books.json 缺少 books 数组：${booksPath}`);

  const books: Record<string, BookSnapshot> = {};
  const entries = booksFile.books
    .map((entry) => entry.slug)
    .filter((slug): slug is string => typeof slug === "string")
    .toSorted(compareCodePoints);
  assertBuiltByCurrentTool(dataRoot, entries);
  for (const slug of entries) {
    books[slug] = captureBook(join(dataRoot, slug));
  }

  // books.json 每项带 data_version（缓存键），同样按内容归一后再摘要
  const booksJson = canonicalHash({
    books: booksFile.books.map((entry) => {
      const copy = { ...(entry as unknown as Record<string, unknown>) };
      delete copy.data_version;
      return copy;
    }),
  });
  const overall = canonicalHash({
    books: Object.entries(books).map(([slug, snapshot]) => [slug, {
      content_version: snapshot.content_version,
      file_count: snapshot.file_count,
      tree_sha256: snapshot.tree_sha256,
      digests: snapshot.digests,
      counts: snapshot.counts,
    }]),
    books_json: booksJson,
  });
  return { schema_version: SNAPSHOT_SCHEMA_VERSION, books_json: booksJson, books, overall };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function diffValue(path: string, left: unknown, right: unknown, diffs: SnapshotDiff[]): void {
  if (isPlainObject(left) && isPlainObject(right)) {
    const keys = Array.from(new Set([...Object.keys(left), ...Object.keys(right)])).toSorted(compareCodePoints);
    for (const key of keys) {
      const hasLeft = Object.hasOwn(left, key);
      const hasRight = Object.hasOwn(right, key);
      if (!hasLeft || !hasRight) {
        if (hasLeft !== hasRight) {
          diffs.push({
            path: `${path}.${key}`,
            left: hasLeft ? left[key] : "<缺失>",
            right: hasRight ? right[key] : "<缺失>",
          });
        }
        continue;
      }
      diffValue(`${path}.${key}`, left[key], right[key], diffs);
    }
    return;
  }
  if (canonicalJson(left) !== canonicalJson(right)) {
    diffs.push({ path, left, right });
  }
}

export function compareSnapshots(left: ArtifactSnapshot, right: ArtifactSnapshot): SnapshotDiff[] {
  const diffs: SnapshotDiff[] = [];
  diffValue("schema_version", left.schema_version, right.schema_version, diffs);
  diffValue("books_json", left.books_json, right.books_json, diffs);
  diffValue("overall", left.overall, right.overall, diffs);
  const leftBooks = left.books ?? {};
  const rightBooks = right.books ?? {};
  const slugs = Array.from(new Set([...Object.keys(leftBooks), ...Object.keys(rightBooks)])).toSorted(compareCodePoints);
  for (const slug of slugs) {
    const a = leftBooks[slug];
    const b = rightBooks[slug];
    if (!a || !b) {
      diffs.push({ path: `books.${slug}`, left: a ?? null, right: b ?? null });
      continue;
    }
    diffValue(`books.${slug}`, a, b, diffs);
  }
  return diffs;
}

function summarize(snapshot: ArtifactSnapshot): string {
  const slugs = Object.keys(snapshot.books);
  const files = slugs.reduce((total, slug) => total + (snapshot.books[slug]?.file_count ?? 0), 0);
  const events = slugs.reduce((total, slug) => total + (snapshot.books[slug]?.counts.events ?? 0), 0);
  return `${slugs.length} 本，${files} 个文件，${events} 条事件，整体摘要 ${snapshot.overall.slice(0, 12)}…`;
}

function formatValue(value: unknown): string {
  if (typeof value === "string") return value.length > 80 ? `${value.slice(0, 80)}…` : value;
  const text = canonicalJson(value);
  return text.length > 120 ? `${text.slice(0, 120)}…` : text;
}

function readSnapshot(path: string): ArtifactSnapshot {
  if (!existsSync(path)) throw new Error(`快照文件不存在：${displayPath(path)}`);
  return readJsonFile<ArtifactSnapshot>(path);
}

function writeSnapshot(path: string, snapshot: ArtifactSnapshot): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");
}

const USAGE = `用法：node src/engine/cli/baseline.ts <capture|verify> [选项]

  capture   从当前产物生成基线文件（默认 baseline/artifacts.json）
  verify    对照基线校验当前产物

选项：
  --out <目录>       数据输出根（默认 config.paths.out，即 dist）
  -f, --file <路径>  基线/快照文件路径（默认 baseline/artifacts.json）`;

const DEFAULT_BASELINE = join(ROOT, "baseline", "artifacts.json");

function printDiffs(diffs: SnapshotDiff[]): void {
  console.log(`[基线] 发现 ${diffs.length} 处差异：`);
  for (const diff of diffs.slice(0, 50)) {
    console.log(`  ${diff.path}: ${formatValue(diff.left)} → ${formatValue(diff.right)}`);
  }
  if (diffs.length > 50) console.log(`  …另有 ${diffs.length - 50} 处`);
}

export function main(argv: string[] = process.argv.slice(2)): number {
  if (argv.length === 0) {
    console.log(USAGE);
    return 2;
  }
  const command = argv[0] as string;
  if (command === "-h" || command === "--help") {
    console.log(USAGE);
    return 0;
  }
  const parsed = parseArgs(argv.slice(1), [
    { name: "out", flags: ["--out"], takesValue: true },
    { name: "file", flags: ["-f", "--file"], takesValue: true },
  ]);
  if (parsed.help) {
    console.log(USAGE);
    return 0;
  }
  expectPositionals(parsed, 0, 0, USAGE);
  const outDir = outputDir(optionString(parsed, "out") || null);
  const file = optionString(parsed, "file") || DEFAULT_BASELINE;

  if (command === "capture") {
    const snapshot = captureSnapshot(outDir);
    writeSnapshot(file, snapshot);
    console.log(`[基线] 写入 ${displayPath(file)}：${summarize(snapshot)}`);
    return 0;
  }
  if (command === "verify") {
    if (!existsSync(file)) {
      throw new Error(`基线文件不存在：${displayPath(file)}，先运行 capture`);
    }
    const baseline = readSnapshot(file);
    const current = captureSnapshot(outDir);
    const diffs = compareSnapshots(baseline, current);
    if (diffs.length === 0) {
      console.log(`[基线] 一致：${summarize(current)}`);
      return 0;
    }
    printDiffs(diffs);
    return 1;
  }
  console.error(`未知命令：${command}\n\n${USAGE}`);
  return 2;
}

const entry = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : "";
if (import.meta.url === entry) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    if (error instanceof UsageError) {
      console.error(error.message);
      process.exitCode = error.code;
    } else {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    }
  }
}
