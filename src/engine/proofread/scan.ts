// 扫描对照算法：把事件上下文映射到 OCR 扫描文本并判定改前/改后是否与扫描本一致
// 纯文本映射，不读写文件、不解析命令行。
import { SequenceMatcher } from "./match.ts";
import { incrementCount } from "../common/counts.ts";
import { sentenceBounds } from "../text/textunits.ts";
import {
  codePointArray,
  codePointLength,
  codePointSlice,
  stripUnicodeSpace,
  splitLines,
} from "../text/unicode.ts";

const HEADER = /HTTIME|BREED|SLICHT|NICHT|^[A-Z]{4,}[·\s]*\d{1,3}$/;
const PAGE = /^#page\s+(\d+)\s*$/;

function isHan(char: string): boolean {
  return char >= "\u4e00" && char <= "\u9fa5";
}

export function han(text: string): string {
  return text.replace(/[^\u4e00-\u9fa5]/gu, "");
}

export interface ScanCorpus {
  corpus: string;
  where: string[];
  raw: string;
  rawMap: number[];
}

export interface ScanInput {
  stem: string;
  text: string;
}

// 返回 (纯汉字长串, 每字所在「册 页」, 原文, 每字在原文里的下标)
export function scanCorpus(inputs: readonly ScanInput[]): ScanCorpus {
  const chars: string[] = [];
  const where: string[] = [];
  const raws: string[] = [];
  for (const input of inputs) {
    const vol = input.stem.split("_")[0] ?? "";
    let page = 0;
    for (const line of splitLines(input.text)) {
      const stripped = stripUnicodeSpace(line);
      const match = PAGE.exec(stripped);
      if (match) {
        page = Number.parseInt(match[1] as string, 10);
        continue;
      }
      if (!stripped || HEADER.test(stripped)) continue;
      raws.push(stripped);
      for (const ch of stripped) {
        if (isHan(ch)) {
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
      if (isHan(ch)) out.push(cursor);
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
      incrementCount(votes, key);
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
function mappedChar(ctx: string, window: string, change: [number, number]): [string, number] {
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
  const [left, right] = sentenceBounds(seg, start - lo);
  return stripUnicodeSpace(seg.slice(left, right).join(""));
}

function formatRatio(value: number): string {
  const rounded = Math.round(value * 1000) / 1000;
  return Number.isInteger(rounded) ? `${rounded}.0` : String(rounded);
}

export interface ScanEvaluationInput {
  text: string;
  startText: string;
  endText: string;
  before: string;
  after: string;
}

export interface ScanMatch {
  verdict: string;
  ratio: string;
  scanChar: string;
  fuzzy: string;
  where: string;
  sentence: string;
  window: string;
  local: string;
}

export type ScanEvaluation =
  | { status: "skip"; reason: string }
  | { status: "ok"; match: ScanMatch };

// 单条事件对照：上下文定位、改位映射与改前/改后判定
export function evaluateScanEvent(
  input: ScanEvaluationInput,
  scan: ScanCorpus,
  index: ReadonlyMap<string, number[]>,
  minRatio: number,
): ScanEvaluation {
  const startText = input.startText.trim();
  const endText = input.endText.trim();
  if (!startText || !endText) return { status: "skip", reason: "无落点" };
  const start = Number.parseInt(startText, 10);
  const end = Number.parseInt(endText, 10);
  const text = input.text;
  const lo = Math.max(0, start - 22);
  const hi = Math.min(codePointLength(text), end + 22);
  const raw = codePointSlice(text, lo, hi);
  const change: [number, number] = [
    han(codePointSlice(text, lo, start)).length,
    han(codePointSlice(text, lo, end)).length,
  ];
  const ctx = han(raw);
  const before = input.before;
  const after = input.after;
  if (!han(before) && !han(after)) return { status: "skip", reason: "纯标点" };
  if (codePointLength(ctx) < 12) return { status: "skip", reason: "上下文太短" };
  const found = locate(ctx, scan.corpus, index);
  if (found === null) return { status: "skip", reason: "未命中" };
  const [rawAt, ratio] = found;
  // 投票可能给出负起点（上下文比语料开头更长），窗口与位置都从 0 起算
  const at = Math.max(0, rawAt);
  const window = scan.corpus.slice(at, at + ctx.length);
  const [char, fuzzy] = mappedChar(ctx, window, change);
  let verdict = "unavailable";
  if (ratio >= minRatio && char) {
    if (han(after) && char === han(after)) verdict = "matched";
    else if (han(before) && char === han(before)) verdict = "also_wrong";
  }
  return {
    status: "ok",
    match: {
      verdict,
      ratio: formatRatio(ratio),
      scanChar: char,
      fuzzy: String(fuzzy),
      where: at < scan.where.length ? (scan.where[at] as string) : "",
      sentence: scanSentence(scan.raw, scan.rawMap, at, codePointLength(ctx)),
      window: window.slice(0, 200),
      local: raw,
    },
  };
}
