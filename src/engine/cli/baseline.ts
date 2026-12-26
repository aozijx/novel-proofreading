// 产物回归基线：对 <out>/data 生成结构化快照，用于 Python 引擎与 TS 引擎产物对照
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { listFilesRecursive } from "../io/fs.ts";
import { sha256Hex } from "../io/hash.ts";
import { canonicalHash, canonicalJson, readJsonFile } from "../io/json.ts";
import { displayPath, outputDir, ROOT } from "../shared/paths.ts";
import { compareCodePoints } from "../text/unicode.ts";
import type { JsonObject } from "../shared/contracts/index.ts";

const SNAPSHOT_SCHEMA_VERSION = 1;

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

export interface ArtifactDigests {
  events: string;
  locations: string;
  texts: string;
  chapters: string;
  index: string;
  manifest: string;
}

export interface BookSnapshot {
  data_version: string;
  build_version: string;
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

export interface ArtifactSnapshot {
  schema_version: number;
  books_json: string;
  books: Record<string, BookSnapshot>;
  overall: string;
}

export interface SnapshotDiff {
  path: string;
  left: unknown;
  right: unknown;
}

function manifestWithoutTimestamp(manifest: Record<string, unknown>): Record<string, unknown> {
  const copy = { ...manifest };
  delete copy.generated_at;
  return copy;
}

function captureBook(bookDir: string): BookSnapshot {
  const index = readJsonFile<IndexFile>(join(bookDir, "index.json"));
  const manifest = readJsonFile<Record<string, unknown>>(join(bookDir, "manifest.json"));
  const manifestRest = manifestWithoutTimestamp(manifest);

  const files = listFilesRecursive(bookDir);
  const treeEntries: string[] = [];
  for (const relativePath of files) {
    const fullPath = join(bookDir, relativePath);
    const hash = relativePath === "manifest.json"
      ? canonicalHash(manifestRest)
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
  locations.sort((left, right) => compareCodePoints(left.eid, right.eid)
    || compareCodePoints(canonicalJson(left.location), canonicalJson(right.location)));

  const chapterEventCount = chapterEvents.reduce((total, entry) => total + entry.events.length, 0);
  return {
    data_version: typeof index.data_version === "string" ? index.data_version : "",
    build_version: typeof manifest.build_version === "string" ? manifest.build_version : "",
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
      locations: canonicalHash(locations),
      texts: canonicalHash(texts),
      chapters: canonicalHash(chapterMeta),
      index: canonicalHash(index),
      manifest: canonicalHash(manifestRest),
    },
  };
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
    .sort(compareCodePoints);
  for (const slug of entries) {
    books[slug] = captureBook(join(dataRoot, slug));
  }

  const booksJson = sha256Hex(booksRaw);
  const overall = canonicalHash({
    books: Object.entries(books).map(([slug, snapshot]) => [slug, {
      data_version: snapshot.data_version,
      build_version: snapshot.build_version,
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
    const keys = Array.from(new Set([...Object.keys(left), ...Object.keys(right)])).sort(compareCodePoints);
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
  const slugs = Array.from(new Set([...Object.keys(leftBooks), ...Object.keys(rightBooks)])).sort(compareCodePoints);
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

interface CliOptions {
  out?: string;
  file?: string;
  positional: string[];
  help: boolean;
}

function parseOptions(args: string[]): CliOptions {
  const options: CliOptions = { positional: [], help: false };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] as string;
    if (arg === "-h" || arg === "--help") {
      options.help = true;
    } else if (arg === "--out" || arg === "--file" || arg === "-f") {
      const value = args[index + 1];
      if (value === undefined) throw new Error(`${arg} 缺少参数`);
      index += 1;
      if (arg === "--out") options.out = value;
      else options.file = value;
    } else if (arg.startsWith("--out=")) {
      options.out = arg.slice("--out=".length);
    } else if (arg.startsWith("--file=")) {
      options.file = arg.slice("--file=".length);
    } else if (arg.startsWith("-")) {
      throw new Error(`未知选项：${arg}`);
    } else {
      options.positional.push(arg);
    }
  }
  return options;
}

const USAGE = `用法：node src/engine/cli/baseline.ts <命令> [选项]

  capture   从当前产物生成基线文件（默认 baseline/artifacts.json）
  verify    对照基线校验当前产物
  snapshot  输出当前产物快照（--file 写文件，否则打印到标准输出）
  compare   比较两份快照文件：compare <左.json> <右.json>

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
  const options = parseOptions(argv.slice(1));
  if (options.help) {
    console.log(USAGE);
    return 0;
  }
  const outDir = outputDir(options.out);

  if (command === "capture") {
    const snapshot = captureSnapshot(outDir);
    const file = options.file ?? DEFAULT_BASELINE;
    writeSnapshot(file, snapshot);
    console.log(`[基线] 写入 ${displayPath(file)}：${summarize(snapshot)}`);
    return 0;
  }
  if (command === "verify") {
    const file = options.file ?? DEFAULT_BASELINE;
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
  if (command === "snapshot") {
    const snapshot = captureSnapshot(outDir);
    if (options.file) {
      writeSnapshot(options.file, snapshot);
      console.log(`[快照] 写入 ${displayPath(options.file)}：${summarize(snapshot)}`);
    } else {
      console.log(JSON.stringify(snapshot, null, 2));
    }
    return 0;
  }
  if (command === "compare") {
    const [leftPath, rightPath] = options.positional;
    if (!leftPath || !rightPath) throw new Error("compare 需要两份快照文件：compare <左.json> <右.json>");
    const diffs = compareSnapshots(readSnapshot(resolve(leftPath)), readSnapshot(resolve(rightPath)));
    if (diffs.length === 0) {
      console.log("[基线] 两份快照一致");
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
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
