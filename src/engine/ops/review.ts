// 句级复核：把每条事件所在的整句摊出来，跟来源原句并排比。
// 词级看不出的问题（「骑兵顺着」比「名兵顺着」通顺）只有放到整句里才现形，
// 所以复核单位取「句」：本地正文的一句 + 来源对应的一句 + 这条事件改了什么。
// 判定以台账的 reference_status 为准：那是人对照来源写下的结论，
// 这里只把它翻成一句话，不再用字符串替换拼「改前句」去猜。
import { readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { loadBook, loadChapters, loadSourceFiles } from "../build/inputs.ts";
import { appendCsv, readCsvValues } from "../io/csv.ts";
import { isDirectory, isFile, readText } from "../io/fs.ts";
import { resolveBook, resolveInside } from "../common/paths.ts";
import { dictText } from "../common/display.ts";
import { codePointArray, compareCodePoints, stripUnicodeSpace } from "../text/unicode.ts";
import { expectPositionals, optionString, parseArgs } from "./args.ts";

const USAGE = "用法：node src/engine/cli/main.ts review <book> [-o/--out <复核表 CSV>]";
const SENT_END = ["。", "！", "？", "…"] as const;
const REVIEW_FIELDS = ["book", "event_id", "chapter", "sentence", "before", "after", "verdict"] as const;

const VERDICT_BY_STATUS: Readonly<Record<string, string>> = {
  matched: "与来源一致",
  also_wrong: "来源同误（本条是有意订正）",
  unavailable: "来源无对照",
  none: "来源无对照",
};

function norm(text: string): string {
  return text.replace(/[\s\u3000]/gu, "");
}

export function sentenceAt(text: string, at: number): string {
  const chars = codePointArray(text);
  let left = -1;
  for (const mark of SENT_END) {
    for (let index = Math.min(at, chars.length) - 1; index >= 0; index -= 1) {
      if (chars[index] === mark) {
        left = Math.max(left, index);
        break;
      }
    }
  }
  let right = chars.length;
  for (const mark of SENT_END) {
    for (let index = Math.max(0, at); index < chars.length; index += 1) {
      if (chars[index] === mark) {
        right = Math.min(right, index + 1);
        break;
      }
    }
  }
  return chars.slice(left + 1, right).join("");
}

// 来源原句：起点正文不入库（见 reference/qidian/README.md），按三级取。
// ① 逐章 txt（现场抓过就有）→ ② 合成出来的 merged.txt → ③ 两者都没有就提示先抓，
// 不静默当成「来源无对照」——那会把「没抓」误判成「起点没这句」。
function loadReference(bookDir: string): string {
  const dir = join(bookDir, "reference", "qidian");
  const parts: string[] = [];
  if (isDirectory(dir)) {
    const names = readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith(".txt"))
      .map((entry) => entry.name)
      .toSorted(compareCodePoints);
    for (const name of names) parts.push(readText(join(dir, name)));
  }
  const merged = join(dir, "merged.txt");
  if (parts.length === 0 && isFile(merged)) parts.push(readText(merged));
  if (parts.length === 0 && isFile(join(dir, "index.csv"))) {
    const name = basename(bookDir);
    throw new Error(
      `${name}：起点原文不在仓库里。先跑\n` +
        `  node scripts/fetch_qidian.mjs ${name}\n` +
        "再复核（或把 -o 指到已有对照表）。",
    );
  }
  return norm(parts.join("\n"));
}

// 台账口径优先：reference_status 是人对照来源写下的结论，有口径就照它判
function verdictOf(status: string, sentence: string, reference: string): string {
  const mapped = VERDICT_BY_STATUS[status];
  if (mapped) return mapped;
  if (sentence && reference.includes(sentence)) return "与来源一致";
  return "来源无对照";
}

export function main(argv: string[] = []): number {
  const parsed = parseArgs(argv, [{ name: "out", flags: ["-o", "--out"], takesValue: true }]);
  if (parsed.help) {
    console.log(USAGE);
    return 0;
  }
  const [bookArg] = expectPositionals(parsed, 1, 1, USAGE) as [string];
  const out = optionString(parsed, "out");

  const bookDir = resolveBook(bookArg);
  const book = loadBook(bookDir);
  const chapters = new Map(
    loadChapters(bookDir, book, loadSourceFiles(bookDir, book, ["main_text", "chapters_csv"])).chapters.map((chapter) => [chapter.id, chapter]),
  );
  const reference = loadReference(bookDir);
  const events = readCsvValues(resolveInside(bookDir, book.sources.events_csv));

  const rows: Array<Record<string, string>> = [];
  const counts = new Map<string, number>();
  for (const event of events) {
    const chapter = chapters.get(event.chapter_id ?? "");
    const startText = event.start_offset ?? "";
    if (chapter === undefined || !startText) continue;
    const paragraph = chapter.paragraphs.find((item) => item.pid === (event.paragraph_id ?? ""));
    if (paragraph === undefined) continue;
    const sentence = sentenceAt(paragraph.text, Number.parseInt(startText, 10));
    const verdict = verdictOf(event.reference_status ?? "", norm(sentence), reference);
    counts.set(verdict, (counts.get(verdict) ?? 0) + 1);
    rows.push({
      book: bookArg,
      event_id: event.event_id ?? "",
      chapter: chapter.title,
      sentence: stripUnicodeSpace(sentence),
      before: event.before_text ?? "",
      after: event.after_text ?? "",
      verdict,
    });
  }

  console.log(`[句级复核] ${bookArg}：${rows.length} 条 ${dictText([...counts.entries()])}`);
  if (out) {
    appendCsv(out, REVIEW_FIELDS, rows);
    console.log(`写入 ${out}`);
  }
  return 0;
}
