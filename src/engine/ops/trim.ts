// 列出「修改前后」被词切断的条目，供人改，不替人改。
// 分词只当尺子，不当裁判：`得有`、`打得`、`什么般` 这类切法词典里也有，
// 真按它改写就会把「有种的」变成「有懂得」。所以这里只做一件事——
// 找出区间落在词中间、读起来断成半截的条目，连同整句一起打出来；
// 改哪几个字由人（或复核时的模型）看句子定，写完用 `--apply` 落盘。
// 分词用 jieba 词典，按需加载避免拖慢其他命令（实现见 text/segment.ts）。
// 写回只动定位字段（anchor_text / start_offset / end_offset / occurrence），
// 不改 before_text / after_text / reference_text / description 或正文，保护原始证据。
import { join } from "node:path";
import { loadBook, loadChapters } from "../build/inputs.ts";
import { readCsvFields, rowsAsRecords, writeCsv } from "../io/csv.ts";
import { CONFIG } from "../shared/config.ts";
import { quoteText } from "../shared/display.ts";
import {
  codePointArray,
  codePointLength,
  countCodePoints,
  indexOfCodePoints,
} from "../text/unicode.ts";
import { expectPositionals, optionFlag, optionString, parseArgs, parseIntOption } from "./args.ts";
import { grow } from "../text/segment.ts";
import { sentenceAt } from "./review.ts";

const USAGE = "用法：node src/engine/cli/main.ts trim <book> [--apply] [--limit N]";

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
  return String(row.tags ?? "").split(";").includes("阅读页改写");
}

// 去掉首尾相同部分，返回改动核（改前、改后）；任一侧为空说明是纯增删，不算替换核
export function coreDiff(before: string, after: string): [string, string] | null {
  const left = codePointArray(before);
  const right = codePointArray(after);
  let head = 0;
  while (head < Math.min(left.length, right.length) && left[head] === right[head]) head += 1;
  let tail = 0;
  while (
    tail < Math.min(left.length - head, right.length - head) &&
    left[left.length - 1 - tail] === right[right.length - 1 - tail]
  ) {
    tail += 1;
  }
  const beforeCore = left.slice(head, left.length - tail).join("");
  const afterCore = right.slice(head, right.length - tail).join("");
  return beforeCore && afterCore ? [beforeCore, afterCore] : null;
}

function findInRange(haystack: readonly string[], needle: readonly string[], from: number, to: number): number {
  const last = to - needle.length;
  for (let index = Math.max(0, from); index <= last; index += 1) {
    let matched = true;
    for (let offset = 0; offset < needle.length; offset += 1) {
      if (haystack[index + offset] !== needle[offset]) {
        matched = false;
        break;
      }
    }
    if (matched) return index;
  }
  return -1;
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
  let end = Number.parseInt(row.end_offset ?? "", 10);
  const originalEnd = end;
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start || end > chars.length) {
    return { status: "skip", reason: "事件区间无效，无法核对" };
  }
  const afterChars = codePointArray(pair[1]);
  const sliceChars = chars.slice(start, end);
  let at = indexOfCodePoints(sliceChars, afterChars);
  let spanStart = start;
  if (at < 0) {
    // 老记录的 span 只框了半个改动（「模」而改前改后是「摸做／模作」），
    // 在区间前后一个字内把改动核找回来，别再整条跳过
    const from = Math.max(0, start - afterChars.length);
    const to = Math.min(chars.length, end + afterChars.length);
    const position = findInRange(chars, afterChars, from, to);
    if (position < 0) return { status: "skip", reason: "正文与事件区间不一致，无法核对" };
    spanStart = position;
    end = position + afterChars.length;
    at = 0;
  }
  const coreStart = spanStart + at;
  const coreEnd = coreStart + afterChars.length;
  const snapped = grow(paragraphText, [spanStart, end], [coreStart, coreEnd]);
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

export function main(argv: string[] = []): number {
  const parsed = parseArgs(argv, [
    { name: "apply", flags: ["--apply"] },
    {
      name: "limit",
      flags: ["--limit"],
      takesValue: true,
      defaultValue: String(CONFIG.display.limit),
    },
  ]);
  if (parsed.help) {
    console.log(USAGE);
    return 0;
  }
  const [bookArg] = expectPositionals(parsed, 1, 1, USAGE) as [string];
  const limit = parseIntOption(optionString(parsed, "limit"), "--limit");
  const apply = optionFlag(parsed, "apply");

  const bookDir = bookArg;
  const book = loadBook(bookDir);
  const byId = loadChapters(bookDir, book).chapterById;

  const path = join(bookDir, book.sources.events_csv);
  const table = readCsvFields(path);
  const events = rowsAsRecords(table);
  const spansByPid = new Map<string, Array<{ index: number; span: [number, number] }>>();
  events.forEach((row, index) => {
    const pid = row.paragraph_id ?? "";
    const start = Number.parseInt(row.start_offset ?? "", 10);
    const end = Number.parseInt(row.end_offset ?? "", 10);
    if (!pid || !Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start) return;
    const list = spansByPid.get(pid) ?? [];
    list.push({ index, span: [start, end] });
    spansByPid.set(pid, list);
  });

  let changed = 0;
  let shown = 0;
  const skipped = new Map<string, number>();
  events.forEach((event, index) => {
    if (isProtectedTrimRow(event)) {
      const reason = "阅读页改写记录受保护（不改选区证据与撤销坐标）";
      skipped.set(reason, (skipped.get(reason) ?? 0) + 1);
      return;
    }
    const chapter = byId.get(event.chapter_id ?? "");
    if (chapter === undefined || !event.paragraph_id) return;
    const paragraph = chapter.paragraphs.find((item) => item.pid === event.paragraph_id);
    if (paragraph === undefined) return;
    const others = (spansByPid.get(event.paragraph_id) ?? [])
      .filter((item) => item.index !== index)
      .map((item) => item.span);
    const plan = planEventTrim(event, paragraph.text, others);
    if (plan.status === "skip") {
      skipped.set(plan.reason, (skipped.get(plan.reason) ?? 0) + 1);
      return;
    }
    if (plan.status === "none") return;
    const { candidate, sentence } = plan;
    if (shown < limit) {
      console.log(
        `  ${event.event_id ?? ""} ${quoteText(event.before_text ?? "")}→${quoteText(event.after_text ?? "")}`
        + `  原区间 [${candidate.originalStart},${candidate.originalEnd})`
        + ` ⇒ 候选（待人工判断） [${candidate.start},${candidate.end}) ${quoteText(candidate.word)}`
        + `  句：${quoteText(sentence)}`,
      );
      shown += 1;
    }
    if (apply) applyTrimCandidate(event, candidate);
    changed += 1;
  });

  for (const [reason, count] of skipped) {
    console.log(`[跳过] ${reason}：${count} 条`);
  }
  console.log(`[收敛改动核] ${bookArg}：${changed} 条区间切断了词，待定`);
  if (!apply) {
    console.log("（只报告，未写回；确认后加 --apply）");
    return 0;
  }
  if (changed > 0) {
    writeCsv(path, table.fields, events);
    console.log("已写回：仅更新 anchor_text / start_offset / end_offset / occurrence；before_text / after_text / reference_text / description 与正文未改动。");
    console.log(`start_offset / end_offset 参与事件 ID；请按现有流程运行 npm run engine -- event regen ${bookArg} 同步 ID（先干跑确认）。`);
  }
  return 0;
}
