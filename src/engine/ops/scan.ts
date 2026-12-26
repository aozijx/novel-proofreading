// 扫描对照：把每条事件对到「珠海版四册出版扫描」的 OCR 文本上。
// 与 review 不同，这里的参照本没有可靠文字层：整页扫描 + OCR 会留 `林熙明/林申明`、
// `寝室/疫室` 这类形近错，页眉页脚还会混进正文。所以定位分两步：
// 1. 只保留汉字做指纹，用 5-gram 投票找出事件上下文大致落在哪一页；
// 2. 取该页前后 ±80 字的窗口，与本地上下文做 difflib 对齐，按 `equal` 块把
//    「改动位置」映射到扫描本上的那个字，再和 `before_text`/`after_text` 比对。
// 判定沿用事件表词表：
// - `matched`  扫描本此处与改后一致（出版本就是改后的写法）
// - `also_wrong` 扫描本此处与改前一致（出版本同错，说明是作者/原书用字）
// - `unavailable` 对不齐或改位落在 OCR 噪声段，不给结论
import { readdirSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { loadBook, loadChapters } from "../build/inputs.ts";
import { readCsvFields, readCsvValues, writeCsv } from "../io/csv.ts";
import { isDirectory, readText } from "../io/fs.ts";
import { guessSource } from "../books/reference.ts";
import { SequenceMatcher } from "../proofread/match.ts";
import { CONFIG } from "../shared/config.ts";
import { resolveBook } from "../shared/paths.ts";
import {
  codePointArray,
  codePointLength,
  codePointSlice,
  compareCodePoints,
  stripUnicodeSpace,
  splitLines,
} from "../text/unicode.ts";
import {
  expectPositionals,
  optionFlag,
  optionString,
  parseArgs,
  UsageError,
  parseFloatOption,
} from "./args.ts";
import type { CsvRow } from "./event.ts";

const USAGE =
  "用法：node src/engine/cli/main.ts scan <book> --path <OCR 目录或 .txt> [-o out.csv] " +
  "[--min-ratio 0.85] [--source-id 来源] [--apply] [--min-ratio-fill 0.95] [--only-missing]";

const HEADER = /HTTIME|BREED|SLICHT|NICHT|^[A-Z]{4,}[·\s]*\d{1,3}$/;
const PAGE = /^#page\s+(\d+)\s*$/;
const SCAN_FIELDS = [
  "event_id", "chapter_id", "before", "after", "ratio", "scan_char", "fuzzy", "verdict",
  "source", "where", "scan_sentence", "scan_ctx", "local_ctx",
] as const;

export function han(text: string): string {
  return text.replace(/[^\u4e00-\u9fa5]/gu, "");
}

export interface ScanCorpus {
  corpus: string;
  where: string[];
  raw: string;
  rawMap: number[];
}

// 返回 (纯汉字长串, 每字所在「册 页」, 原文, 每字在原文里的下标)
export function loadScan(paths: readonly string[]): ScanCorpus {
  const chars: string[] = [];
  const where: string[] = [];
  const raws: string[] = [];
  for (const path of paths) {
    const stem = basename(path, extname(path));
    const vol = stem.split("_")[0] ?? "";
    let page = 0;
    for (const line of splitLines(readText(path))) {
      const stripped = stripUnicodeSpace(line);
      const match = PAGE.exec(stripped);
      if (match) {
        page = Number.parseInt(match[1] as string, 10);
        continue;
      }
      if (!stripped || HEADER.test(stripped)) continue;
      raws.push(stripped);
      for (const ch of stripped) {
        if (ch >= "\u4e00" && ch <= "\u9fa5") {
          chars.push(ch);
          where.push(`${vol}/p${page}`);
        }
      }
    }
  }
  return { corpus: chars.join(""), where, raw: raws.join(""), rawMap: rawMapOf(raws) };
}

// 每个汉字字符在拼接原文里的下标（供回取带标点的原句）
export function rawMapOf(raws: readonly string[]): number[] {
  const out: number[] = [];
  let cursor = 0;
  for (const text of raws) {
    for (const ch of text) {
      if (ch >= "\u4e00" && ch <= "\u9fa5") out.push(cursor);
      cursor += 1;
    }
  }
  return out;
}

export function buildIndex(corpus: string, n = 5): Map<string, number[]> {
  const index = new Map<string, number[]>();
  for (let i = 0; i <= corpus.length - n; i += 1) {
    const gram = corpus.slice(i, i + n);
    const positions = index.get(gram);
    if (positions) positions.push(i);
    else index.set(gram, [i]);
  }
  return index;
}

// 5-gram 投票找候选中心，再用对齐率挑最优
export function locate(
  ctx: string,
  corpus: string,
  index: ReadonlyMap<string, number[]>,
  n = 5,
): [number, number] | null {
  const votes = new Map<number, number>();
  for (let i = 0; i <= ctx.length - n; i += 1) {
    const grams = index.get(ctx.slice(i, i + n));
    if (!grams) continue;
    for (const pos of grams.slice(0, 60)) {
      const key = pos - i;
      votes.set(key, (votes.get(key) ?? 0) + 1);
    }
  }
  if (votes.size === 0) return null;
  const ranked = [...votes.entries()].toSorted((left, right) => right[1] - left[1]).slice(0, 8);
  const best: Array<[number, number, number]> = [];
  for (const [start, hits] of ranked) {
    const from = Math.max(0, start);
    const seg = corpus.slice(from, from + ctx.length);
    const ratio = new SequenceMatcher(codePointArray(ctx), codePointArray(seg)).ratio();
    best.push([ratio, start, hits]);
  }
  const [ratio, start] = best.toSorted(
    (left, right) => right[0] - left[0] || right[1] - left[1] || right[2] - left[2],
  )[0] as [number, number, number];
  return [start, ratio];
}

// 逐字把 ctx 的 [change] 区间映射到 window 上。
// 改动常常横跨 equal 与 replace 两块（如「好象→好像」只有第二个字不同），
// 所以按字取，不按块取。
export function mappedChar(ctx: string, window: string, change: [number, number]): [string, number] {
  const ops = new SequenceMatcher(codePointArray(ctx), codePointArray(window)).getOpcodes();
  const out: string[] = [];
  const windowChars = codePointArray(window);
  let fuzzy = 0;
  for (let idx = change[0]; idx < change[1]; idx += 1) {
    let got: string | null = null;
    for (const op of ops) {
      if (!(op.i1 <= idx && idx < op.i2)) continue;
      if (op.tag === "equal") {
        got = windowChars[op.j1 + (idx - op.i1)] ?? null;
      } else if (op.tag === "replace") {
        if (op.j2 - op.j1 === op.i2 - op.i1) {
          got = windowChars[op.j1 + (idx - op.i1)] ?? null;
          fuzzy = Math.max(fuzzy, 1);
        } else {
          fuzzy = 2;
        }
      } else {
        fuzzy = 2;
      }
      break;
    }
    out.push(got ?? "");
  }
  return [out.join(""), fuzzy];
}

// 按汉字位置回取扫描原文里带标点的那一句
export function scanSentence(raw: string, rawMap: readonly number[], at: number, span: number): string {
  if (rawMap.length === 0) return "";
  const start = rawMap[Math.min(at, rawMap.length - 1)] as number;
  const end = rawMap[Math.min(at + Math.max(span, 1), rawMap.length - 1)] as number;
  const chars = codePointArray(raw);
  const lo = Math.max(0, start - 80);
  const hi = Math.min(chars.length, end + 80);
  const seg = chars.slice(lo, hi);
  const center = start - lo;
  const ends = ["。", "！", "？", "…"];
  let left = -1;
  for (const mark of ends) {
    for (let index = Math.min(center, seg.length) - 1; index >= 0; index -= 1) {
      if (seg[index] === mark) {
        left = Math.max(left, index);
        break;
      }
    }
  }
  let right = seg.length;
  for (const mark of ends) {
    for (let index = Math.max(0, center); index < seg.length; index += 1) {
      if (seg[index] === mark) {
        right = Math.min(right, index + 1);
        break;
      }
    }
  }
  return stripUnicodeSpace(seg.slice(left + 1, right).join(""));
}

function formatRatio(value: number): string {
  const rounded = Math.round(value * 1000) / 1000;
  return Number.isInteger(rounded) ? `${rounded}.0` : String(rounded);
}

function tableRows(table: ReturnType<typeof readCsvFields>): CsvRow[] {
  return table.rows.map((row) => {
    const result: CsvRow = {};
    for (const field of table.fields) result[field] = row.values[field] ?? "";
    return result;
  });
}

// 把高置信结论写回 events.csv 的 reference_* 四列，其余保持 none
export function fillEvents(
  path: string,
  rows: ReadonlyArray<Record<string, string>>,
  minRatio: number,
  onlyMissing = false,
): number {
  const table = readCsvFields(path);
  const events = tableRows(table);
  const byId = new Map(rows.map((row) => [row.event_id ?? "", row]));
  let count = 0;
  for (const row of events) {
    if (onlyMissing && row.reference_source) continue;
    const hit = byId.get(row.event_id ?? "");
    if (
      hit === undefined ||
      hit.verdict === "unavailable" ||
      Number(hit.ratio) < minRatio ||
      Number(hit.fuzzy) === 2
    ) {
      continue;
    }
    row.reference_source = hit.source ?? "";
    row.reference_status = hit.verdict ?? "";
    row.reference_text = hit.scan_sentence ?? "";
    row.reference_note = "";
    count += 1;
  }
  writeCsv(path, table.fields, events);
  return count;
}

export function main(argv: string[] = []): number {
  const parsed = parseArgs(argv, [
    { name: "path", flags: ["--path"], takesValue: true, defaultValue: "" },
    { name: "out", flags: ["-o", "--out"], takesValue: true, defaultValue: "" },
    {
      name: "min-ratio",
      flags: ["--min-ratio"],
      takesValue: true,
      defaultValue: String(CONFIG.scan.min_ratio),
    },
    { name: "source-id", flags: ["--source-id"], takesValue: true, defaultValue: "" },
    { name: "apply", flags: ["--apply"] },
    {
      name: "min-ratio-fill",
      flags: ["--min-ratio-fill"],
      takesValue: true,
      defaultValue: String(CONFIG.scan.min_ratio_fill),
    },
    { name: "only-missing", flags: ["--only-missing"] },
  ]);
  if (parsed.help) {
    console.log(USAGE);
    return 0;
  }
  const [bookArg] = expectPositionals(parsed, 1, 1, USAGE) as [string];
  const scanArg = optionString(parsed, "path");
  if (!scanArg) throw new UsageError(`${USAGE}\n缺少必填参数：--path`);
  const out = optionString(parsed, "out");
  const minRatio = parseFloatOption(optionString(parsed, "min-ratio"), "--min-ratio");
  const minRatioFill = parseFloatOption(optionString(parsed, "min-ratio-fill"), "--min-ratio-fill");
  const sourceIdArg = optionString(parsed, "source-id");
  const apply = optionFlag(parsed, "apply");
  const onlyMissing = optionFlag(parsed, "only-missing");

  const bookDir = resolveBook(bookArg);
  const book = loadBook(bookDir);
  const chapters = loadChapters(bookDir, book).chapters;
  const paragraphs = new Map<string, string>();
  for (const chapter of chapters) {
    for (const paragraph of chapter.paragraphs) paragraphs.set(paragraph.pid, paragraph.text);
  }

  const sourceId = sourceIdArg || guessSource(bookDir, scanArg);
  if (!sourceId) {
    throw new Error(
      `认不出参照来源：${scanArg}\n用 --source-id 指定，或在 config.reference.source_hints 里加别名`,
    );
  }
  const paths = isDirectory(scanArg)
    ? readdirSync(scanArg)
      .filter((name) => name.endsWith(".txt"))
      .toSorted(compareCodePoints)
      .map((name) => join(scanArg, name))
    : [scanArg];
  const { corpus, where, raw: scanRaw, rawMap } = loadScan(paths);
  const index = buildIndex(corpus);

  const events = readCsvValues(join(bookDir, book.sources.events_csv));
  const outRows: Array<Record<string, string>> = [];
  const stat = new Map<string, number>();
  const bump = (key: string): void => {
    stat.set(key, (stat.get(key) ?? 0) + 1);
  };
  for (const row of events) {
    const text = paragraphs.get(row.paragraph_id ?? "") ?? "";
    const startText = (row.start_offset ?? "").trim();
    const endText = (row.end_offset ?? "").trim();
    if (!startText || !endText) {
      bump("无落点");
      continue;
    }
    const start = Number.parseInt(startText, 10);
    const end = Number.parseInt(endText, 10);
    const lo = Math.max(0, start - 22);
    const hi = Math.min(codePointLength(text), end + 22);
    const raw = codePointSlice(text, lo, hi);
    const change: [number, number] = [
      han(codePointSlice(text, lo, start)).length,
      han(codePointSlice(text, lo, end)).length,
    ];
    const ctx = han(raw);
    const before = row.before_text ?? "";
    const after = row.after_text ?? "";
    if (!han(before) && !han(after)) {
      bump("纯标点");
      continue;
    }
    if (codePointLength(ctx) < 12) {
      bump("上下文太短");
      continue;
    }
    const found = locate(ctx, corpus, index);
    if (found === null) {
      bump("未命中");
      continue;
    }
    const [rawAt, ratio] = found;
    // 投票可能给出负起点（上下文比语料开头更长），窗口与位置都从 0 起算
    const at = Math.max(0, rawAt);
    const window = corpus.slice(at, at + ctx.length);
    const [char, fuzzy] = mappedChar(ctx, window, change);
    let verdict = "unavailable";
    if (ratio >= minRatio && char) {
      if (han(after) && char === han(after)) verdict = "matched";
      else if (han(before) && char === han(before)) verdict = "also_wrong";
    }
    bump(verdict);
    outRows.push({
      event_id: row.event_id ?? "",
      chapter_id: row.chapter_id ?? "",
      before,
      after,
      ratio: formatRatio(ratio),
      scan_char: char,
      fuzzy: String(fuzzy),
      verdict,
      source: sourceId,
      where: at < where.length ? (where[at] as string) : "",
      scan_sentence: scanSentence(scanRaw, rawMap, at, codePointLength(ctx)),
      scan_ctx: window.slice(0, 200),
      local_ctx: raw,
    });
  }

  const statLine = [...stat.entries()]
    .toSorted((left, right) => right[1] - left[1])
    .map(([key, value]) => `${key}=${value}`)
    .join(" ");
  console.log(`[扫描对照] ${book.title}：事件 ${events.length}，出结论 ${outRows.length}（${statLine}）`);
  if (apply) {
    const filled = fillEvents(
      join(bookDir, book.sources.events_csv),
      outRows,
      minRatioFill,
      onlyMissing,
    );
    console.log(`[回填] 写入 ${filled} 条（对齐率 ≥ ${minRatioFill}，来源 ${sourceId}）`);
  }
  if (out) {
    writeCsv(out, SCAN_FIELDS, outRows);
    console.log(`[写出] ${out}`);
  } else {
    for (const row of outRows.slice(0, 10)) {
      console.log(
        row.event_id,
        row.verdict,
        row.ratio,
        row.before,
        "→",
        row.after,
        "| 扫描本:",
        row.scan_char,
      );
    }
  }
  return 0;
}
