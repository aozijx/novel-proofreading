// 词边界收紧候选：找出改动区间落在词中间的条目并给出定位白名单，不读写文件
import { changeCore } from "../../../contracts/write.ts";
import { splitTags } from "../ledger/rows.ts";
import { grow } from "../text/segment.ts";
import { sentenceAt } from "../text/textunits.ts";
import {
  codePointArray,
  codePointLength,
  countCodePoints,
  indexOfCodePoints,
} from "../text/unicode.ts";

export interface TrimCandidate {
  start: number;
  end: number;
  word: string;
  occurrence: number;
  originalStart: number;
  originalEnd: number;
}

export type TrimPlan =
  | { status: "candidate"; candidate: TrimCandidate; sentence: string }
  | { status: "skip"; reason: string }
  | { status: "none" };

// 阅读页改写记录的选区证据与撤销坐标不能动
export function isProtectedTrimRow(row: Record<string, string>): boolean {
  return splitTags(row.tags).includes("阅读页改写");
}

// 去掉首尾相同部分，返回改动核（改前、改后）；任一侧为空说明是纯增删，不算替换核
export function coreDiff(before: string, after: string): [string, string] | null {
  const core = changeCore(before, after);
  return core.beforeCore && core.afterCore ? [core.beforeCore, core.afterCore] : null;
}

// 只报告候选词范围与句子；不修改 row
export function planEventTrim(
  row: Record<string, string>,
  paragraphText: string,
  otherSpans: ReadonlyArray<[number, number]>,
): TrimPlan {
  const before = row.before_text ?? "";
  const after = row.after_text ?? "";
  if (!before || !after || row.action !== "replace") return { status: "none" };
  const pair = coreDiff(before, after);
  if (pair === null || codePointLength(pair[0]) > 2 || codePointLength(pair[1]) > 2) return { status: "none" };
  if (
    (before === "的" || before === "地" || before === "得") &&
    (after === "的" || after === "地" || after === "得")
  ) {
    // 成分助词本来就只标一个字，加了反而把没动的字涂上，别再报
    return { status: "none" };
  }
  const chars = codePointArray(paragraphText);
  const start = Number.parseInt(row.start_offset ?? "", 10);
  const end = Number.parseInt(row.end_offset ?? "", 10);
  const originalEnd = end;
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start || end > chars.length) {
    return { status: "skip", reason: "事件区间无效，无法核对" };
  }
  const afterChars = codePointArray(pair[1]);
  const sliceChars = chars.slice(start, end);
  const at = indexOfCodePoints(sliceChars, afterChars);
  if (at < 0) return { status: "skip", reason: "正文与事件区间不一致，无法核对" };
  const coreStart = start + at;
  const coreEnd = coreStart + afterChars.length;
  const snapped = grow(paragraphText, [start, end], [coreStart, coreEnd]);
  if (snapped === null) return { status: "none" };
  const [newStart, newEnd] = snapped;
  const word = chars.slice(newStart, newEnd).join("");
  const wordChars = codePointArray(word);
  // 候选词在本段重复出现时，anchor 无法唯一定位，跳过交人工
  if (countCodePoints(chars, wordChars, chars.length) > 1) {
    return { status: "skip", reason: "候选词在本段重复出现，无法唯一核对" };
  }
  if (otherSpans.some(([otherStart, otherEnd]) => otherStart < newEnd && otherEnd > newStart)) {
    return { status: "skip", reason: "候选区间与既有事件重叠" };
  }
  const occurrence = countCodePoints(chars, wordChars, newStart) + 1;
  if (
    row.anchor_text === word
    && row.start_offset === String(newStart)
    && row.end_offset === String(newEnd)
    && row.occurrence === String(occurrence)
  ) {
    return { status: "none" };
  }
  return {
    status: "candidate",
    candidate: {
      start: newStart,
      end: newEnd,
      word,
      occurrence,
      originalStart: start,
      originalEnd,
    },
    sentence: sentenceAt(paragraphText, newStart),
  };
}

// 写回白名单：只更新定位字段，不碰 before_text / after_text / reference_text / description
export function applyTrimCandidate(row: Record<string, string>, candidate: TrimCandidate): void {
  row.anchor_text = candidate.word;
  row.start_offset = String(candidate.start);
  row.end_offset = String(candidate.end);
  row.occurrence = String(candidate.occurrence);
}
