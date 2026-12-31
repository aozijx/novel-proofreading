// 按标注章取正文：只用事件自带的 chapter_id 和 paragraph_id 定位，不在全书里搜。
// 三级顺序固定为 章 → 段 → 区间：
//   1. chapter_id 决定读哪一章（章节表里的标题、行号一并给出），不匹配就停；
//   2. paragraph_id 必须在这一章里存在，指向别章直接报错，不跨章找；
//   3. span / anchor 只在这一段里核对，对不上就报「区间与锚不一致」。
import { loadBook, loadChapters, loadSourceFiles } from "../build/inputs.ts";
import { readCsvValues } from "../io/csv.ts";
import { indexRows } from "../ledger/row-index.ts";
import { eventIndexKeys } from "../ledger/rows.ts";
import { CONFIG } from "../common/config.ts";
import { quoteText } from "../common/display.ts";
import { resolveBook, resolveInside } from "../common/paths.ts";
import { codePointSlice } from "../text/unicode.ts";
import { expectPositionals, optionString, parseArgs, parseIntOption } from "./args.ts";
import type { BookConfig } from "../../../contracts/index.ts";
import type { ParsedChapter } from "../text/parse.ts";

const USAGE = "用法：node src/engine/cli/main.ts locate <book_dir> <event_id> [--context N]";

// 按章 ID 取解析后的章节；章 ID 与正文的对应由构建输入统一维护
function loadChapter(bookDir: string, chapterId: string): { chapter: ParsedChapter; book: BookConfig } {
  const book = loadBook(bookDir);
  const chapter = loadChapters(bookDir, book, loadSourceFiles(bookDir, book, ["main_text", "chapters_csv"])).chapterById.get(chapterId);
  if (chapter === undefined) throw new Error(`章节表里没有 ${chapterId}`);
  return { chapter, book };
}

function findEvent(bookDir: string, book: BookConfig, eventId: string): Record<string, string | null> {
  const rows = readCsvValues(resolveInside(bookDir, book.sources.events_csv));
  const event = indexRows(rows, eventIndexKeys).find(eventId);
  if (event === undefined) throw new Error(`events.csv 里没有 ${eventId}`);
  return event;
}

export function main(argv: string[] = []): number {
  const parsed = parseArgs(argv, [
    {
      name: "context",
      flags: ["--context"],
      takesValue: true,
      defaultValue: String(CONFIG.display.context),
    },
  ]);
  if (parsed.help) {
    console.log(USAGE);
    return 0;
  }
  const [bookArg, eventId] = expectPositionals(parsed, 2, 2, USAGE) as [string, string];
  const bookDir = resolveBook(bookArg);
  const context = parseIntOption(optionString(parsed, "context"), "--context");

  const book = loadBook(bookDir);
  const event = findEvent(bookDir, book, eventId);
  const { chapter } = loadChapter(bookDir, event.chapter_id ?? "");
  console.log(`章  ${chapter.chapter_no} · ${chapter.title}（源文件第 ${chapter.source_line} 行）`);

  const pid = event.paragraph_id ?? "";
  const paragraph = chapter.paragraphs.find((item) => item.pid === pid);
  if (paragraph === undefined) {
    if (!pid) {
      console.log("段  章级记录（补空行／分场符等版式改动，没有正文区间）");
      return 0;
    }
    console.error(`段  ${pid} 不在这一章里 —— 标注错了，不跨章检索`);
    return 1;
  }
  console.log(`段  ${pid}（源文件第 ${paragraph.source_line} 行）`);

  const text = paragraph.text;
  const startText = event.start_offset ?? "";
  if (!startText) {
    console.log("区间 未记录，只到段级");
    console.log(`正文 ${text}`);
    return 0;
  }
  const start = Number.parseInt(startText, 10);
  const end = Number.parseInt(event.end_offset ?? "", 10);
  const fragment = codePointSlice(text, start, end);
  const left = codePointSlice(text, Math.max(0, start - context), start);
  const right = codePointSlice(text, end, end + context);
  const anchor = event.anchor_text ?? "";
  console.log(`区间 [${start}, ${end}) 取到 ${quoteText(fragment)}`);
  console.log(`锚   ${quoteText(anchor)} ${fragment === anchor ? "一致" : "不一致 —— 需人工核对"}`);
  console.log(`上下文 …${left}【${fragment}】${right}…`);
  console.log(`改前 ${quoteText(event.before_text ?? "")} → 改后 ${quoteText(event.after_text ?? "")}`);
  return fragment === anchor ? 0 : 1;
}
