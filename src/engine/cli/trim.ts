// trim 命令入口：逐条生成词边界收紧候选，按需只写回定位白名单
import { loadBook, loadBookChapters } from "../ledger/inputs.ts";
import { rowsAsRecords } from "../io/csv.ts";
import { CONFIG } from "../common/config.ts";
import { incrementCount } from "../common/counts.ts";
import { quoteText } from "../common/display.ts";
import { resolveBook } from "../common/paths.ts";
import { storage } from "../storage/store.ts";
import { expectPositionals, optionFlag, optionString, parseArgs, parseIntOption } from "../ops/args.ts";
import { applyTrimCandidate, isProtectedTrimRow, planEventTrim } from "../proofread/trim.ts";

const USAGE = "用法：node src/engine/cli/main.ts trim <book> [--apply] [--limit N]";

export function main(argv: string[] = [], root?: string): number {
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

  const bookDir = resolveBook(bookArg, root);
  const book = loadBook(bookDir);
  const byId = loadBookChapters(bookDir, book).chapterById;

  const session = storage().session(bookDir, book);
  const table = session.readTable("events");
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
      incrementCount(skipped, reason);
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
      incrementCount(skipped, plan.reason);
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
    session.rollback();
    console.log("（只报告，未写回；确认后加 --apply）");
    return 0;
  }
  if (changed === 0) {
    session.rollback();
    return 0;
  }
  if (changed > 0) {
    session.replaceTable("events", table.fields, events);
    session.commit();
    console.log("已写回：仅更新 anchor_text / start_offset / end_offset / occurrence；before_text / after_text / reference_text / description 与正文未改动。");
    console.log(`start_offset / end_offset 参与事件 ID；请按现有流程运行 npm run engine -- event regen ${bookArg} 同步 ID（先干跑确认）。`);
  }
  return 0;
}
