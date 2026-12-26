// 列出「修改前后」被词切断的条目，供人改，不替人改。
// 分词只当尺子，不当裁判：`得有`、`打得`、`什么般` 这类切法词典里也有，
// 真按它改写就会把「有种的」变成「有懂得」。所以这里只做一件事——
// 找出区间落在词中间、读起来断成半截的条目，连同整句一起打出来；
// 改哪几个字由人（或复核时的模型）看句子定，写完用 `--apply` 落盘。
// 分词用 jieba（与既有实现同一套词典口径），按需加载避免拖慢其他命令。
// 只取 HMM 关闭时的词典切分：HMM 发现的未登录词在原实现里因词频为 0 也会被跳过。
import { join } from "node:path";
import { createRequire } from "node:module";
import { loadBook, loadChapters } from "../build/inputs.ts";
import { readCsvFields, writeCsv } from "../io/csv.ts";
import { getConfig } from "../shared/config.ts";
import { quoteText } from "../shared/display.ts";
import {
  codePointArray,
  codePointLength,
  countCodePoints,
  indexOfCodePoints,
} from "../text/unicode.ts";
import { expectPositionals, optionFlag, optionString, parseArgs, parseIntOption } from "./args.ts";
import type { CsvRow } from "./event.ts";

const USAGE = "用法：node src/engine/cli/main.ts trim <book> [--apply] [--limit N]";

interface JiebaInstance {
  cut(sentence: string, hmm?: boolean): string[];
  cutAll(sentence: string): string[];
}

let jiebaInstance: JiebaInstance | null = null;

function jieba(): JiebaInstance {
  if (jiebaInstance === null) {
    const require = createRequire(import.meta.url);
    const { Jieba } = require("@node-rs/jieba") as {
      Jieba: { withDict(dict: Uint8Array): JiebaInstance };
    };
    const { dict } = require("@node-rs/jieba/dict") as { dict: Uint8Array };
    jiebaInstance = Jieba.withDict(dict);
  }
  return jiebaInstance;
}

export interface TokenSpan {
  start: number;
  end: number;
  word: string;
  wordLike: boolean;
}

// 按 Unicode 码点记 token 边界，与正文偏移口径一致
export function tokens(text: string): TokenSpan[] {
  const engine = jieba();
  const words = engine.cut(text, true);
  // cutAll 只列词典里能拼出的词，用来还原原实现「词频为 0 的未登录词跳过」的判断
  const dictionary = new Set(engine.cutAll(text));
  const spans: TokenSpan[] = [];
  let cursor = 0;
  for (const word of words) {
    const length = codePointLength(word);
    spans.push({
      start: cursor,
      end: cursor + length,
      word,
      // 纯标点/字母词频为 0，HMM 发现的未登录词不在词典里，对齐时跳过
      wordLike: /[\u4e00-\u9fff]/u.test(word) && dictionary.has(word),
    });
    cursor += length;
  }
  return spans;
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

// 区间切断正文里的一个词时，把区间对齐到这个词。
// 「撤夜不」只框到「不」，词断在半截；对齐到「彻夜」读得通，也不拖进没动的字。
// 只在这一种情形动手，所以跑几遍结果都一样；不再按词表往两侧硬扩
// （那会让「地／得」两轮来回摆）。
export function snapToWord(
  text: string,
  span: [number, number],
  core: [number, number],
): [number, number] | null {
  const spans = tokens(text);
  const [start, end] = span;
  if (!spans.some((item) => (item.start < start && start < item.end) || (item.start < end && end < item.end))) {
    return null;
  }
  const [coreStart, coreEnd] = core;
  for (const item of spans) {
    if (item.start <= coreStart && coreEnd <= item.end) {
      if (
        (item.start === start && item.end === end) ||
        item.end - item.start > 6 ||
        !item.wordLike
      ) {
        return null;
      }
      return [item.start, item.end];
    }
  }
  return null;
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

function tableRows(table: ReturnType<typeof readCsvFields>): CsvRow[] {
  return table.rows.map((row) => {
    const result: CsvRow = {};
    for (const field of table.fields) result[field] = row.values[field] ?? "";
    return result;
  });
}

export function main(argv: string[] = []): number {
  const parsed = parseArgs(argv, [
    { name: "apply", flags: ["--apply"] },
    {
      name: "limit",
      flags: ["--limit"],
      takesValue: true,
      defaultValue: String(getConfig("display.limit")),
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
  const events = tableRows(table);
  let changed = 0;
  let shown = 0;
  for (const event of events) {
    const before = event.before_text ?? "";
    const after = event.after_text ?? "";
    if (!before || !after || event.action !== "replace") continue;
    const pair = coreDiff(before, after);
    if (pair === null || codePointLength(pair[0]) > 2 || codePointLength(pair[1]) > 2) continue;
    const chapter = byId.get(event.chapter_id ?? "");
    if (chapter === undefined || !event.paragraph_id) continue;
    const paragraph = chapter.paragraphs.find((item) => item.pid === event.paragraph_id);
    if (paragraph === undefined || !event.start_offset) continue;
    const text = paragraph.text;
    const chars = codePointArray(text);
    let start = Number.parseInt(event.start_offset, 10);
    let end = Number.parseInt(event.end_offset ?? "", 10);
    const afterChars = codePointArray(pair[1]);
    const sliceChars = chars.slice(start, end);
    let at = indexOfCodePoints(sliceChars, afterChars);
    if (at < 0) {
      // 老记录的 span 只框了半个改动（「模」而改前改后是「摸做／模作」），
      // 在区间前后一个字内把改动核找回来，别再整条跳过
      const from = Math.max(0, start - afterChars.length);
      const to = Math.min(chars.length, end + afterChars.length);
      const position = findInRange(chars, afterChars, from, to);
      if (position < 0) continue;
      start = position;
      end = position + afterChars.length;
      at = 0;
    }
    if (
      (before === "的" || before === "地" || before === "得") &&
      (after === "的" || after === "地" || after === "得")
    ) {
      // 成分助词本来就只标一个字，加了反而把没动的字涂上，别再报
      continue;
    }
    const coreStart = start + at;
    const coreEnd = coreStart + afterChars.length;
    const snapped = snapToWord(text, [start, end], [coreStart, coreEnd]);
    if (snapped === null) continue;
    const [newStart, newEnd] = snapped;
    const newAfter = chars.slice(newStart, newEnd).join("");
    // 改前只在改动核处换成 old，前后未动的字照抄正文，别整串 str.replace
    const newBefore =
      chars.slice(newStart, coreStart).join("") +
      pair[0] +
      chars.slice(coreEnd, newEnd).join("");
    if (newStart === start && newEnd === end && newBefore === before && newAfter === after) continue;
    if (shown < limit) {
      console.log(
        `  ${event.event_id ?? ""} ${quoteText(before)}→${quoteText(after)}  ⇒  建议 ${quoteText(newBefore)}→${quoteText(newAfter)}`,
      );
      shown += 1;
    }
    event.start_offset = String(newStart);
    event.end_offset = String(newEnd);
    event.anchor_text = newAfter;
    event.before_text = newBefore;
    event.after_text = newAfter;
    event.occurrence = String(countCodePoints(chars, afterChars, newStart) + 1);
    changed += 1;
  }

  console.log(`[收敛改动核] ${bookArg}：${changed} 条区间切断了词，待定`);
  if (!apply) {
    console.log("（只报告，未写回；确认后加 --apply）");
    return 0;
  }
  writeCsv(path, table.fields, events);
  return 0;
}
