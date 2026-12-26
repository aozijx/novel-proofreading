// 产物校验：book/manifest/索引/章节分片/事件定位/统计，各部分单独校验，validateBook 只做编排
import { readdirSync, statSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { findCover } from "../books/cover.ts";
import { buildFingerprint } from "../build/meta.ts";
import { sourcesOf } from "../books/reference.ts";
import { readCsvValues } from "../io/csv.ts";
import { isDirectory, isFile, readBytes } from "../io/fs.ts";
import { sha256Hex } from "../io/hash.ts";
import { canonicalHash, canonicalJson, readJsonFile } from "../io/json.ts";
import { getConfig } from "../shared/config.ts";
import { dataDirFor, discoverBooks, outputDir, resolveBook } from "../shared/paths.ts";
import { listText, quoteText, displayText } from "../shared/display.ts";
import { trimSpace } from "../text/textunits.ts";
import {
  codePointArray,
  codePointLength,
  codePointSlice,
  compareCodePoints,
  indexOfCodePoints,
  stripUnicodeSpace,
} from "../text/unicode.ts";
import { formatSchemaPath } from "./json-schema.ts";
import { formatSchemaIssues, validateBookConfig, validateEventObject } from "./schemas.ts";
import type {
  BookConfig,
  BookIndex,
  BookManifest,
  LocationPart,
  ReferenceSourceInfo,
  TextPayload,
  VolumePayload,
  WireEventLocation,
  WireProofEvent,
} from "../shared/contracts/index.ts";

const COVER_BUDGET = 24 * 1024;
const INDEX_WARN_GZIP_BYTES = 150 * 1024;
const INDEX_WARN_BYTES_PER_CHAPTER = 1024;

function validateBookSchema(book: unknown, errors: string[]): void {
  errors.push(...formatSchemaIssues("book.json", validateBookConfig(book)));
}

// 版本与源摘要：工具指纹、data_version 重算、index/manifest 对账、源文件未改
function validateManifest(
  bookDir: string,
  book: BookConfig,
  manifest: BookManifest,
  index: BookIndex,
  errors: string[],
): void {
  const currentFingerprint = buildFingerprint();
  if (manifest.build_version !== currentFingerprint) {
    errors.push(
      `构建工具已变：产物记的是 ${displayText(manifest.build_version)}，当前指纹是 ${currentFingerprint}，需要重建`,
    );
  }
  const expectedDataVersion = canonicalHash({
    schema_version: manifest.schema_version ?? null,
    build_version: manifest.build_version ?? null,
    build_flags: manifest.build_flags ?? {},
    book,
    sources: manifest.sources ?? {},
  }).slice(0, 20);
  if (manifest.data_version !== expectedDataVersion) {
    errors.push("manifest.json 的 data_version 与源摘要重算结果不一致（构建产物过期）");
  }
  if (index.data_version !== manifest.data_version) {
    errors.push("index.json 与 manifest.json 的 data_version 不一致");
  }
  if (canonicalJson(index.stats ?? null) !== canonicalJson(manifest.stats ?? null)) {
    errors.push("index.json 与 manifest.json 的 stats 不一致");
  }
  for (const source of Object.values(manifest.sources ?? {})) {
    const sourcePath = join(bookDir, source.path);
    if (!isFile(sourcePath)) {
      errors.push(`源文件不存在：${sourcePath}`);
      continue;
    }
    if (sha256Hex(readBytes(sourcePath)) !== source.sha256) {
      errors.push(`源文件摘要已变化：${basename(sourcePath)}`);
    }
  }
}

function validateCover(
  book: BookConfig,
  bookDir: string,
  dataDir: string,
  index: BookIndex,
  errors: string[],
): void {
  const indexedCover = index.book?.cover ?? null;
  const coverFile = findCover(book, bookDir);
  if (coverFile) {
    if (indexedCover !== "cover.webp") {
      errors.push("index.json 未正确索引书籍 WebP 封面");
    } else if (!isFile(join(dataDir, indexedCover))) {
      errors.push("缺少构建后的 cover.webp");
    } else {
      const coverPath = join(dataDir, indexedCover);
      const header = readBytes(coverPath).subarray(0, 12);
      const riff = header.subarray(0, 4).toString("latin1") === "RIFF";
      const webp = header.subarray(8, 12).toString("latin1") === "WEBP";
      if (!riff || !webp) errors.push("cover.webp 不是有效的 WebP 文件");
      const coverSize = statSync(coverPath).size;
      if (coverSize >= COVER_BUDGET) {
        errors.push(`${book.slug}: cover.webp ${Math.round(coverSize / 1024)} KB，超出 ${Math.round(COVER_BUDGET / 1024)} KB 预算`);
      }
    }
  } else if (indexedCover !== null) {
    errors.push("书目录里没有可用封面图，index.json 却索引了封面");
  }
}

function checkReference(
  event: WireProofEvent,
  name: string,
  referenceSources: Record<string, ReferenceSourceInfo>,
  errors: string[],
): void {
  const sourceId = (event as { reference_source_id?: string | null }).reference_source_id;
  if (sourceId !== null && sourceId !== undefined) {
    if (!Object.hasOwn(referenceSources, sourceId)) {
      errors.push(`${name}: 未配置的参照来源 ${sourceId}`);
    }
  }
}

// 区间落在段内、片段与改前/改后能对上；返回起点供后续校验，-1 表示无法继续
function checkSpan(
  event: WireProofEvent,
  name: string,
  paragraphs: Map<string, string>,
  pid: string,
  span: unknown,
  errors: string[],
): number {
  if (!Array.isArray(span) || span.length !== 2) {
    errors.push(`${name}: 已定位事件缺少二元 span`);
    return -1;
  }
  const start = span[0] as number;
  const end = span[1] as number;
  const text = paragraphs.get(pid) as string;
  if (!(0 <= start && start < end && end <= codePointLength(text))) {
    errors.push(`${name}: span 越界 ${listText(span)}`);
    return -1;
  }
  const fragment = codePointSlice(text, start, end);
  const change = event.change ?? { before: null, after: null, action: "replace" };
  // 改前/改后可能是整句，span 只框改动本身：允许片段落在句子内部
  const candidates = [change.after, change.before].filter(
    (value): value is string => typeof value === "string" && value.length > 0,
  );
  // 段首缩进（全角空格）不算差异：比较前统一去掉空白
  const fragmentC = trimSpace(fragment);
  const stripped = candidates.map((value) => trimSpace(value));
  // 只有一侧有文本时（纯删字 / 纯补入）片段本来就可能不含被删的字，跳过这条检查
  if (
    stripped.length === 2 &&
    !stripped.some((value) => fragmentC === value || value.includes(fragmentC) || fragmentC.includes(value))
  ) {
    errors.push(`${name}: span 文本 ${quoteText(fragment)} 与 before/after 均不一致`);
  }
  return start;
}

function checkParts(
  event: WireProofEvent,
  name: string,
  paragraphs: Map<string, string>,
  pid: string,
  span: unknown,
  order: Map<string, number>,
  errors: string[],
): void {
  const parts = event.location?.parts;
  if (parts === null || parts === undefined) return;
  if (!Array.isArray(parts) || parts.length < 2) {
    errors.push(`${name}: parts 至少两段，跨段才用它`);
    return;
  }
  const change = event.change ?? { before: null, after: null, action: "replace" };
  const segments = (change.after || change.before || "")
    .split("⏎")
    .map((segment) => stripUnicodeSpace(segment))
    .filter((segment) => segment !== "");
  if (parts.length !== segments.length) {
    errors.push(`${name}: parts ${parts.length} 段与 ⏎ 切出的 ${segments.length} 段对不上`);
  }
  let previous: number | null = null;
  for (const part of parts as LocationPart[]) {
    const partPid = part.pid;
    const partSpan = part.span;
    if (!paragraphs.has(partPid)) {
      errors.push(`${name}: parts 里的段落 ${partPid} 不在本章`);
      continue;
    }
    if (
      !Array.isArray(partSpan) ||
      partSpan.length !== 2 ||
      !(
        0 <= partSpan[0] &&
        partSpan[0] < partSpan[1] &&
        partSpan[1] <= codePointLength(paragraphs.get(partPid) as string)
      )
    ) {
      errors.push(`${name}: parts 区间越界 ${listText(partSpan)}`);
      continue;
    }
    const index = order.get(partPid) ?? -1;
    if (previous !== null && index <= previous) {
      errors.push(`${name}: parts 必须按正文顺序递增，${partPid} 位置不对`);
    }
    previous = index;
  }
  const first = parts[0] as LocationPart;
  const expectedSpan = Array.isArray(span) ? span : [];
  if (first.pid !== pid || canonicalJson(first.span) !== canonicalJson(expectedSpan)) {
    errors.push(`${name}: pid/span 应当与 parts[0] 相同`);
  }
}

// prefix/suffix/occurrence 与正文对账
function checkContext(
  event: WireProofEvent,
  name: string,
  text: string,
  start: number,
  end: number,
  fragment: string,
  errors: string[],
): void {
  const location = event.location ?? ({} as WireEventLocation);
  const rawLocation = location as unknown as Record<string, unknown>;
  const prefix = rawLocation.prefix;
  const suffix = rawLocation.suffix;
  if (prefix !== null && prefix !== undefined) {
    const prefixText = String(prefix);
    const from = Math.max(0, start - codePointLength(prefixText));
    if (codePointSlice(text, from, start) !== prefixText) {
      errors.push(`${name}: prefix 与正文不一致`);
    }
  }
  if (suffix !== null && suffix !== undefined) {
    const suffixText = String(suffix);
    if (codePointSlice(text, end, end + codePointLength(suffixText)) !== suffixText) {
      errors.push(`${name}: suffix 与正文不一致`);
    }
  }
  if (location.occurrence !== null && location.occurrence !== undefined && fragment) {
    let occurrence = 0;
    let cursor = 0;
    const textChars = codePointArray(text);
    const fragmentChars = codePointArray(fragment);
    while (true) {
      const found = indexOfCodePoints(textChars, fragmentChars, cursor);
      if (found < 0 || found > start) break;
      occurrence += 1;
      cursor = found + 1;
    }
    if (occurrence !== location.occurrence) {
      errors.push(`${name}: occurrence 应为 ${occurrence}，实际为 ${location.occurrence}`);
    }
  }
}

// 纯删字：只剩删除点。点越界、字还在、缺 text 都算错位
function checkDeletion(event: WireProofEvent, name: string, text: string, errors: string[]): void {
  const deletion = event.location?.deletion;
  if (deletion === null || deletion === undefined) return;
  const at = deletion.at;
  const deleted = deletion.text || "";
  if (typeof at !== "number" || !Number.isInteger(at) || at < 0 || at > codePointLength(text)) {
    errors.push(`${name}: deletion.at 越界：${displayText(at)}（段落 ${codePointLength(text)} 字）`);
  } else if (deleted && text.includes(deleted)) {
    errors.push(`${name}: deletion.text「${deleted}」仍出现在正文里，删字没落实`);
  } else if (!deleted) {
    errors.push(`${name}: deletion 缺少 text，退不回原文`);
  } else if (event.change?.after) {
    errors.push(`${name}: 有 deletion 但 after 非空，不是纯删字`);
  }
}

// 逐事件校验：schema、参照一致性、定位区间与统计计数
export class EventChecker {
  private readonly referenceSources: Record<string, ReferenceSourceInfo>;
  private readonly errors: string[];
  located = 0;
  unresolved = 0;
  chapterOnly = 0;
  revised = 0;

  constructor(referenceSources: Record<string, ReferenceSourceInfo>, errors: string[]) {
    this.referenceSources = referenceSources;
    this.errors = errors;
  }

  check(
    event: WireProofEvent,
    paragraphs: Map<string, string> | null,
    locationName: string,
    order?: Map<string, number>,
  ): void {
    for (const issue of validateEventObject(event)) {
      this.errors.push(`${locationName} ${formatSchemaPath(issue.path)}: ${issue.message}`);
    }
    checkReference(event, locationName, this.referenceSources, this.errors);
    const status = event.location?.status;
    if (status === "located") {
      this.located += 1;
    } else if (status === "unresolved") {
      this.unresolved += 1;
    } else if (status === "chapter_only") {
      this.chapterOnly += 1;
    } else if (status === "revised") {
      this.revised += 1;
    }
    const location = event.location;
    const pid = location?.pid;
    const span = location?.span;
    if ((pid === null || pid === undefined) && (span === null || span === undefined)) return;
    if (paragraphs === null || pid === null || pid === undefined || !paragraphs.has(pid)) {
      this.errors.push(`${locationName}: pid 无法解析：${displayText(pid)}`);
      return;
    }
    const start = checkSpan(event, locationName, paragraphs, pid, span, this.errors);
    if (start < 0) return;
    const text = paragraphs.get(pid) as string;
    const end = (span as [number, number])[1];
    checkParts(event, locationName, paragraphs, pid, span, order ?? new Map(), this.errors);
    checkContext(event, locationName, text, start, end, codePointSlice(text, start, end), this.errors);
    checkDeletion(event, locationName, text, this.errors);
  }
}

function globChapterFiles(dataDir: string, folder: string): string[] {
  const root = join(dataDir, folder);
  if (!isDirectory(root)) return [];
  const files: string[] = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const subdir = join(root, entry.name);
    for (const child of readdirSync(subdir, { withFileTypes: true })) {
      if (child.isFile() && /^ch.*\.json$/.test(child.name)) {
        files.push(resolve(join(subdir, child.name)));
      }
    }
  }
  return files;
}

// 按索引遍历章节：volumes/ 取事件与章元数据，texts/ 取正文段落
function loadChapters(
  index: BookIndex,
  dataDir: string,
  checker: EventChecker,
  errors: string[],
): { events: WireProofEvent[]; chapterIds: Set<string> } {
  const events: WireProofEvent[] = [];
  const chapterIds = new Set<string>();
  const expectedFiles = new Set<string>();
  const expectedTextFiles = new Set<string>();
  for (const volumeRef of index.volumes ?? []) {
    const volumeChapterIds = new Set<string>();
    for (const chapterRef of volumeRef.chapters ?? []) {
      const chapterId = chapterRef.id;
      if (chapterIds.has(chapterId)) {
        errors.push(`章节重复归属：${chapterId}`);
      }
      chapterIds.add(chapterId);
      volumeChapterIds.add(chapterId);
      if (!chapterRef.file || !chapterRef.text_file) {
        errors.push(`index.json 章节 ${chapterId} 的引用缺少 file 或 text_file`);
        continue;
      }
      if ("paragraph_count" in chapterRef) {
        errors.push(`index.json 章节 ${chapterId} 不应带 paragraph_count`);
      }
      const chapterPath = join(dataDir, chapterRef.file);
      const textPath = join(dataDir, chapterRef.text_file);
      expectedFiles.add(resolve(chapterPath));
      expectedTextFiles.add(resolve(textPath));
      const chapter = readJsonFile<VolumePayload>(chapterPath);
      const text = readJsonFile<TextPayload>(textPath);
      if ("paragraphs" in chapter) {
        errors.push(`${chapterPath}: 事件分片里混进了 paragraphs（正文应只在 texts/ 分片）`);
      }
      if ((chapter.events ?? []).length !== chapterRef.event_count) {
        errors.push(
          `index.json 章节 ${chapterId} 事件数 ${chapterRef.event_count} 与分片 ${(chapter.events ?? []).length} 不符`,
        );
      }
      if (chapter.chapter.id !== chapterId || chapter.chapter.volume_id !== volumeRef.id) {
        errors.push(`${chapterPath}: 章节或卷 ID 不一致`);
      }
      if (text.chapter_id !== chapterId) {
        errors.push(`${textPath}: chapter_id 与章目录不一致`);
      }
      const paragraphsList = text.paragraphs ?? [];
      if ((chapter.events ?? []).length > 0 && paragraphsList.length === 0) {
        errors.push(`${chapterPath}: 有事件却没有正文段落`);
      }
      const paragraphs = new Map<string, string>();
      for (const paragraph of paragraphsList) paragraphs.set(paragraph.pid, paragraph.text);
      if (paragraphs.size !== paragraphsList.length) {
        errors.push(`${textPath}: pid 重复`);
      }
      const order = new Map<string, number>();
      for (let position = 0; position < paragraphsList.length; position += 1) {
        order.set((paragraphsList[position] as { pid: string }).pid, position);
      }
      for (const event of chapter.events ?? []) {
        events.push(event);
        checker.check(event, paragraphs, `${chapterPath} ${event.eid ?? "None"}`, order);
      }
    }
    if (volumeRef.chapter_count !== volumeChapterIds.size) {
      errors.push(`index.json 卷 ${volumeRef.id}: chapter_count 与章节数不一致`);
    }
  }
  const actualFiles = new Set(globChapterFiles(dataDir, "volumes"));
  for (const path of [...actualFiles].filter((item) => !expectedFiles.has(item)).sort(compareCodePoints)) {
    errors.push(`失效或未被索引的章节产物：${path}`);
  }
  const actualTexts = new Set(globChapterFiles(dataDir, "texts"));
  for (const path of [...actualTexts].filter((item) => !expectedTextFiles.has(item)).sort(compareCodePoints)) {
    errors.push(`失效或未被索引的正文分片：${path}`);
  }
  return { events, chapterIds };
}

// unassigned 事件也要过校验；eid 唯一、冲突引用存在
function validateEventGraph(
  events: WireProofEvent[],
  index: BookIndex,
  checker: EventChecker,
  errors: string[],
): void {
  for (const event of index.unassigned_events ?? []) {
    events.push(event);
    checker.check(event, null, `index.json ${event.eid ?? "None"}`);
  }
  const eids = events.map((event) => event.eid);
  if (eids.length !== new Set(eids).size) {
    errors.push("事件 eid 存在重复");
  }
  const knownEids = new Set(eids);
  for (const event of events) {
    const conflict = event.conflict;
    if (conflict) {
      for (const relatedEid of conflict.related_event_ids ?? []) {
        if (!knownEids.has(relatedEid)) {
          errors.push(`${event.eid}: 冲突引用了不存在的事件 ${relatedEid}`);
        }
      }
    }
  }
}

function validateStats(
  index: BookIndex,
  events: WireProofEvent[],
  chapterIds: Set<string>,
  checker: EventChecker,
  errors: string[],
): Record<string, number> {
  const expected: Record<string, number> = {
    events: events.length,
    chapters: chapterIds.size,
    volumes: (index.volumes ?? []).length,
    located: checker.located,
    unresolved: checker.unresolved,
    chapter_only: checker.chapterOnly,
    revised: checker.revised,
    unassigned: (index.unassigned_events ?? []).filter(
      (event) => event.location?.status === "unassigned",
    ).length,
    conflicts: events.filter((event) => Boolean(event.conflict)).length,
    sensitive: events.filter((event) => event.compliance !== null && event.compliance !== undefined).length,
  };
  for (const [key, value] of Object.entries(expected)) {
    const actual = index.stats
      ? (index.stats as unknown as Record<string, unknown>)[key]
      : undefined;
    if (actual !== value) {
      errors.push(`index.json stats.${key} 应为 ${value}，实际为 ${displayText(actual)}`);
    }
  }
  const sortedCounts = (keys: string[]): Record<string, number> => {
    const counts = new Map<string, number>();
    for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
    const result: Record<string, number> = {};
    for (const key of [...counts.keys()].sort(compareCodePoints)) {
      result[key] = counts.get(key) as number;
    }
    return result;
  };
  const distributions: Array<[string, Record<string, number>]> = [
    ["by_review_status", sortedCounts(events.map((event) => event.review.status))],
    ["by_execution_status", sortedCounts(events.map((event) => event.execution.status))],
  ];
  for (const [key, value] of distributions) {
    const actual = index.stats
      ? (index.stats as unknown as Record<string, unknown>)[key]
      : undefined;
    if (canonicalJson(actual ?? null) !== canonicalJson(value)) {
      errors.push(`index.json stats.${key} 与事件分布不一致`);
    }
  }
  return expected;
}

function validateNeedsReview(
  dataDir: string,
  index: BookIndex,
  expected: Record<string, number>,
  errors: string[],
): void {
  const path = join(dataDir, "needs_review.csv");
  if (!isFile(path)) {
    errors.push("缺少 needs_review.csv");
    return;
  }
  const rows = readCsvValues(path);
  if (index.stats?.needs_review !== rows.length) {
    errors.push("index.json stats.needs_review 与 CSV 行数不一致");
  }
  expected.needs_review = rows.length;
}

export interface BookValidationResult {
  errors: string[];
  warnings: string[];
  expected: Record<string, number>;
  metrics: {
    index_bytes: number;
    index_gzip_bytes: number;
    chapters: number;
    bytes_per_chapter: number;
  };
}

export function validateBook(bookDir: string, dataDir?: string): BookValidationResult {
  const resolvedDataDir = dataDir ?? dataDirFor(bookDir);
  const errors: string[] = [];
  const warnings: string[] = [];
  const book = readJsonFile<unknown>(join(bookDir, "book.json"));
  validateBookSchema(book, errors);
  const indexPath = join(resolvedDataDir, "index.json");
  let manifest: BookManifest;
  let index: BookIndex;
  try {
    manifest = readJsonFile<BookManifest>(join(resolvedDataDir, "manifest.json"));
    index = readJsonFile<BookIndex>(indexPath);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      errors: [`${basename(bookDir)}: 无法读取构建产物：${message}`],
      warnings,
      expected: {},
      metrics: { index_bytes: 0, index_gzip_bytes: 0, chapters: 0, bytes_per_chapter: 0 },
    };
  }

  validateManifest(bookDir, book as BookConfig, manifest, index, errors);
  validateCover(book as BookConfig, bookDir, resolvedDataDir, index, errors);
  const referenceSources = sourcesOf(book as BookConfig);
  const checker = new EventChecker(referenceSources, errors);
  const { events, chapterIds } = loadChapters(index, resolvedDataDir, checker, errors);
  validateEventGraph(events, index, checker, errors);
  const expected = validateStats(index, events, chapterIds, checker, errors);
  validateNeedsReview(resolvedDataDir, index, expected, errors);

  // index.json 体积只做统计告警：随章节数增长，不能再用固定字节数一票否决
  const indexBytes = statSync(indexPath).size;
  const indexGzipBytes = gzipSync(readBytes(indexPath), { level: 9 }).length;
  const chapters = (index.volumes ?? []).reduce((sum, volume) => sum + (volume.chapters ?? []).length, 0);
  const bytesPerChapter = chapters > 0 ? Math.round(indexBytes / chapters) : 0;
  if (indexGzipBytes > INDEX_WARN_GZIP_BYTES) {
    warnings.push(
      `index.json gzip ${Math.round(indexGzipBytes / 1024)} KB，超过 ${Math.round(INDEX_WARN_GZIP_BYTES / 1024)} KB 告警线`,
    );
  }
  if (bytesPerChapter > INDEX_WARN_BYTES_PER_CHAPTER) {
    warnings.push(`index.json 每章约 ${bytesPerChapter} B，超过 ${INDEX_WARN_BYTES_PER_CHAPTER} B 告警线`);
  }
  return {
    errors,
    warnings,
    expected,
    metrics: {
      index_bytes: indexBytes,
      index_gzip_bytes: indexGzipBytes,
      chapters,
      bytes_per_chapter: bytesPerChapter,
    },
  };
}

interface ProductsOptions {
  book?: string;
  out: string;
  help: boolean;
}

function parseOptions(argv: string[]): ProductsOptions {
  const options: ProductsOptions = { out: getConfig("paths.out") as string, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const item = argv[index] as string;
    if (item === "-h" || item === "--help") {
      options.help = true;
    } else if (item === "-o" || item === "--out") {
      const value = argv[index + 1];
      if (value === undefined) throw new Error(`${item} 缺少参数`);
      options.out = value;
      index += 1;
    } else if (item.startsWith("--out=")) {
      options.out = item.slice("--out=".length);
    } else if (item.startsWith("-")) {
      throw new Error(`未知选项：${item}`);
    } else if (options.book === undefined) {
      options.book = item;
    } else {
      throw new Error(`多余的参数：${item}`);
    }
  }
  return options;
}

export function main(argv: string[] = []): number {
  const options = parseOptions(argv);
  if (options.help) {
    console.log("用法：node src/engine/cli/main.ts check products [书目目录名或 slug] [-o/--out <目录>]");
    return 0;
  }
  const books = options.book ? [resolveBook(options.book)] : discoverBooks();
  const dataRoot = join(outputDir(options.out), "data");
  let failed = false;
  for (const bookDir of books) {
    const slug = readJsonFile<{ slug: string }>(join(bookDir, "book.json")).slug;
    const { errors, warnings, expected, metrics } = validateBook(bookDir, join(dataRoot, slug));
    const name = basename(bookDir);
    if (errors.length > 0) {
      failed = true;
      console.log(`[失败] ${name}：${errors.length} 项`);
      for (const error of errors.slice(0, 100)) console.log(`  ${error}`);
      if (errors.length > 100) console.log(`  ……另有 ${errors.length - 100} 项`);
    } else {
      console.log(
        `[通过] ${name}：` + Object.entries(expected).map(([key, value]) => `${key}=${value}`).join("，"),
      );
    }
    console.log(
      `[统计] ${name}：index.json ${Math.round(metrics.index_bytes / 1024)} KB（gzip ${Math.round(metrics.index_gzip_bytes / 1024)} KB），${metrics.chapters} 章，约 ${metrics.bytes_per_chapter} B/章`,
    );
    for (const warning of warnings) console.log(`[告警] ${name}：${warning}`);
  }
  return failed ? 1 : 0;
}
