// scan 命令入口：读取 OCR 扫描文本，调用扫描对照算法并输出/回填 events.csv
import { readdirSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { loadBook, loadBookChapters } from "../ledger/inputs.ts";
import { rowsAsRecords, writeCsv } from "../io/csv.ts";
import { isDirectory, readText } from "../io/fs.ts";
import { guessSource } from "../books/reference.ts";
import { CONFIG } from "../common/config.ts";
import { incrementCount } from "../common/counts.ts";
import { resolveBook } from "../common/paths.ts";
import { compareCodePoints } from "../text/unicode.ts";
import { storage } from "../storage/store.ts";
import type { LedgerSession } from "../storage/types.ts";
import {
  expectPositionals,
  optionFlag,
  optionString,
  parseArgs,
  UsageError,
  parseFloatOption,
} from "../ops/args.ts";
import { buildIndex, evaluateScanEvent, scanCorpus } from "../proofread/scan.ts";

const USAGE =
  "用法：node src/engine/cli/main.ts scan <book> --path <OCR 目录或 .txt> [-o out.csv] " +
  "[--min-ratio 0.85] [--source-id 来源] [--apply] [--min-ratio-fill 0.95] [--only-missing]";

const SCAN_FIELDS = [
  "event_id", "chapter_id", "before", "after", "ratio", "scan_char", "fuzzy", "verdict",
  "source", "where", "scan_sentence", "scan_ctx", "local_ctx",
] as const;

// 回填对齐结果：整表在会话里改好后替换，写盘与提交由调用方决定
function fillEvents(
  session: LedgerSession,
  rows: ReadonlyArray<Record<string, string>>,
  minRatio: number,
  onlyMissing = false,
): number {
  const table = session.readTable("events");
  const events = rowsAsRecords(table);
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
  session.replaceTable("events", table.fields, events);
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
  const chapters = loadBookChapters(bookDir, book).chapters;
  const paragraphs = new Map<string, string>();
  for (const chapter of chapters) {
    for (const paragraph of chapter.paragraphs) paragraphs.set(paragraph.pid, paragraph.text);
  }

  const sourceId = sourceIdArg || guessSource(book, scanArg);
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
  const scan = scanCorpus(paths.map((path) => ({
    stem: basename(path, extname(path)),
    text: readText(path),
  })));
  const index = buildIndex(scan.corpus);

  const session = storage().session(bookDir, book);
  const events = rowsAsRecords(session.readTable("events"));
  const outRows: Array<Record<string, string>> = [];
  const stat = new Map<string, number>();
  const bump = (key: string): void => {
    incrementCount(stat, key);
  };
  for (const row of events) {
    const before = row.before_text ?? "";
    const after = row.after_text ?? "";
    const result = evaluateScanEvent(
      {
        text: paragraphs.get(row.paragraph_id ?? "") ?? "",
        startText: row.start_offset ?? "",
        endText: row.end_offset ?? "",
        before,
        after,
      },
      scan,
      index,
      minRatio,
    );
    if (result.status === "skip") {
      bump(result.reason);
      continue;
    }
    const match = result.match;
    bump(match.verdict);
    outRows.push({
      event_id: row.event_id ?? "",
      chapter_id: row.chapter_id ?? "",
      before,
      after,
      ratio: match.ratio,
      scan_char: match.scanChar,
      fuzzy: match.fuzzy,
      verdict: match.verdict,
      source: sourceId,
      where: match.where,
      scan_sentence: match.sentence,
      scan_ctx: match.window,
      local_ctx: match.local,
    });
  }

  const statLine = [...stat.entries()]
    .toSorted((left, right) => right[1] - left[1])
    .map(([key, value]) => `${key}=${value}`)
    .join(" ");
  console.log(`[扫描对照] ${book.title}：事件 ${events.length}，出结论 ${outRows.length}（${statLine}）`);
  if (apply) {
    const filled = fillEvents(session, outRows, minRatioFill, onlyMissing);
    session.commit();
    console.log(`[回填] 写入 ${filled} 条（对齐率 ≥ ${minRatioFill}，来源 ${sourceId}）`);
  } else {
    session.rollback();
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
