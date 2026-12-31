// 铸事件 ID、加一条事件（含决策）、整表重铸。
// ID 规则（确定性，只有一条）：
//   event_id    = "ev_" + sha256(规范化 JSON{chapter_id, paragraph_id,
//                 start_offset, end_offset, before_text, after_text,
//                 subcategory, dup_index}) 的前 8 位十六进制
//   decision_id = "dec_" + event_id 的后 8 位
// `dup_index` 是「同一份 payload 在本表里第几次出现」（0 起），只用来区分同章两处
// 「同一段 → 断为两段」这类版式事件；不写进 CSV，重算时按文件行序现数。
// 所以：位置和改动不变 → ID 不变；描述改字 → ID 不变；只有增删同 payload 的兄弟行
// 才可能让后面那条的 dup_index 挪位。
import { basename, join } from "node:path";
import { readCsvFields, rowsAsRecords, writeCsv } from "../io/csv.ts";
import { sha256Hex } from "../io/hash.ts";
import { canonicalJson, readJsonFile } from "../io/json.ts";
import { discoverBooks, resolveBook, resolveInside } from "../common/paths.ts";
import { quoteText } from "../common/display.ts";
import { REVIEW_STATUSES } from "../../../shared/contracts/event.ts";
import { expectPositionals, optionFlag, optionString, parseArgs, UsageError } from "./args.ts";
import type { CsvRecord } from "../io/csv.ts";
import type { BookConfig } from "../../../shared/contracts/index.ts";

const IDENTITY_FIELDS = [
  "chapter_id", "paragraph_id", "start_offset", "end_offset",
  "before_text", "after_text", "subcategory",
] as const;

const USAGE = `用法：node src/engine/cli/main.ts event <子命令> [...参数]

子命令：
  id     算一条的 ID，不写文件
  add    追加一条事件和它的决策
  regen  按统一规则重铸整表 ID`;

function canonical(value: unknown): string {
  return canonicalJson(value);
}

function payloadOf(row: Record<string, unknown>, dupIndex = 0): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of IDENTITY_FIELDS) out[key] = String(row[key] ?? "");
  out.dup_index = dupIndex;
  return out;
}

// 按行序给整表铸 ID，同 payload 自动递增 dup_index
export function idsFor(rows: ReadonlyArray<Record<string, unknown>>): Array<[string, string]> {
  const seen = new Map<string, number>();
  const result: Array<[string, string]> = [];
  for (const row of rows) {
    const base = canonical(payloadOf(row, 0));
    const index = seen.get(base) ?? 0;
    seen.set(base, index + 1);
    const digest = sha256Hex(canonical(payloadOf(row, index))).slice(0, 8);
    result.push([`ev_${digest}`, `dec_${digest}`]);
  }
  return result;
}

function bookPaths(book: string): { eventsPath: string; reviewPath: string } {
  const bookDir = resolveBook(book);
  const meta = readJsonFile<BookConfig>(join(bookDir, "book.json"));
  return {
    eventsPath: resolveInside(bookDir, meta.sources.events_csv),
    reviewPath: resolveInside(bookDir, meta.sources.review_csv),
  };
}

// 解析 `开始:结束`，半开区间，偏移从段落首字算 0。
// 只收冒号：区间是半开的，`12-14` 容易被读成「12 到 14 都含」，与产物里
// `[start, end)` 的表达也不一致。
export function parseSpan(text: string): [number, number] {
  if (!text.includes(":")) {
    throw new UsageError(`区间写成 开始:结束（如 12:14，半开不含 end），收到 ${quoteText(text)}`);
  }
  const colon = text.indexOf(":");
  const startText = text.slice(0, colon);
  const endText = text.slice(colon + 1);
  if (!/^[+-]?\d+$/.test(startText.trim()) || !/^[+-]?\d+$/.test(endText.trim())) {
    throw new UsageError(`区间两端都应是整数，收到 ${quoteText(text)}`);
  }
  const start = Number.parseInt(startText.trim(), 10);
  const end = Number.parseInt(endText.trim(), 10);
  if (start < 0 || end <= start) {
    throw new UsageError(`区间需满足 0 <= start < end，收到 ${quoteText(text)}`);
  }
  return [start, end];
}

function cmdId(argv: string[]): number {
  const usage =
    "用法：node src/engine/cli/main.ts event id <book> [--chapter 章] [--pid 段] [--span 开始:结束] " +
    "[--before 改前] [--after 改后] [--subcategory 二级分类]";
  const parsed = parseArgs(argv, [
    { name: "chapter", flags: ["--chapter"], takesValue: true, defaultValue: "" },
    { name: "pid", flags: ["--pid"], takesValue: true, defaultValue: "" },
    { name: "span", flags: ["--span"], takesValue: true, defaultValue: "" },
    { name: "before", flags: ["--before"], takesValue: true, defaultValue: "" },
    { name: "after", flags: ["--after"], takesValue: true, defaultValue: "" },
    { name: "subcategory", flags: ["--subcategory"], takesValue: true, defaultValue: "" },
  ]);
  if (parsed.help) {
    console.log(usage);
    return 0;
  }
  expectPositionals(parsed, 1, 1, usage);
  const pid = optionString(parsed, "pid");
  const chapter = optionString(parsed, "chapter") || (pid.includes("-p") ? pid.slice(0, pid.lastIndexOf("-p")) : pid);
  const row: Record<string, unknown> = {
    chapter_id: chapter,
    paragraph_id: pid,
    before_text: optionString(parsed, "before"),
    after_text: optionString(parsed, "after"),
    subcategory: optionString(parsed, "subcategory"),
  };
  const span = optionString(parsed, "span");
  if (span) {
    const [start, end] = parseSpan(span);
    row.start_offset = start;
    row.end_offset = end;
  }
  const first = idsFor([row])[0] as [string, string];
  const [eid, did] = first;
  console.log(`${eid}\t${did}\t${canonical(payloadOf(row, 0))}`);
  return 0;
}

function cmdAdd(argv: string[]): number {
  const usage = "用法：node src/engine/cli/main.ts event add <book> --json '<事件各列 JSON>' [--status approved] [--apply]";
  const parsed = parseArgs(argv, [
    { name: "json", flags: ["--json"], takesValue: true, defaultValue: "" },
    { name: "status", flags: ["--status"], takesValue: true, defaultValue: "approved" },
    { name: "apply", flags: ["--apply"] },
  ]);
  if (parsed.help) {
    console.log(usage);
    return 0;
  }
  const [book] = expectPositionals(parsed, 1, 1, usage) as [string];
  const json = optionString(parsed, "json");
  if (!json) throw new UsageError(`${usage}\n缺少必填参数：--json`);
  const status = optionString(parsed, "status") || "approved";
  if (!(REVIEW_STATUSES as readonly string[]).includes(status)) {
    throw new UsageError(`--status 不合法：${status}（可用：${REVIEW_STATUSES.join(" / ")}）`);
  }
  let payload: unknown;
  try {
    payload = JSON.parse(json);
  } catch (error) {
    throw new UsageError(`--json 不是合法 JSON：${error instanceof Error ? error.message : String(error)}`);
  }
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    throw new UsageError("--json 需要 JSON 对象");
  }

  const { eventsPath, reviewPath } = bookPaths(book);
  const eventsTable = readCsvFields(eventsPath);
  const events = rowsAsRecords(eventsTable);
  const newRow: CsvRecord = Object.fromEntries(eventsTable.fields.map((field) => [field, ""]));
  for (const [key, value] of Object.entries(payload)) {
    if (value === null || value === undefined) newRow[key] = "";
    else if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      newRow[key] = String(value);
    } else {
      throw new UsageError(`--json 字段 ${key} 需为字符串、数字或布尔值`);
    }
  }
  newRow.event_id = "";
  events.push(newRow);
  const ids = idsFor(events);
  const [eid, did] = ids[ids.length - 1] as [string, string];
  newRow.event_id = eid;

  const decisionsTable = readCsvFields(reviewPath);
  const decisions = rowsAsRecords(decisionsTable);
  decisions.push({
    decision_id: did,
    event_id: eid,
    status,
    action_override: "",
    final_text: "",
    reviewer: "",
    decided_at: "",
    note: "",
    priority: "normal",
    execution_status: status === "approved" ? "applied" : "not_applied",
    applied_at: "",
  });
  if (optionFlag(parsed, "apply")) {
    writeCsv(eventsPath, eventsTable.fields, events);
    writeCsv(reviewPath, decisionsTable.fields, decisions);
    console.log(`已写入 ${eid} / ${did}`);
  } else {
    console.log(`干跑：会写入 ${eid} / ${did}（加 --apply 落盘）`);
  }
  return 0;
}

function cmdRegen(argv: string[]): number {
  const usage = "用法：node src/engine/cli/main.ts event regen [book] [--apply]";
  const parsed = parseArgs(argv, [{ name: "apply", flags: ["--apply"] }]);
  if (parsed.help) {
    console.log(usage);
    return 0;
  }
  const positionals = expectPositionals(parsed, 0, 1, usage);
  const books = positionals.length > 0
    ? [positionals[0] as string]
    : discoverBooks().map((path) => basename(path));
  let failed = false;
  for (const book of books) {
    const { eventsPath, reviewPath } = bookPaths(book);
    const eventsTable = readCsvFields(eventsPath);
    const events = rowsAsRecords(eventsTable);
    const decisionsTable = readCsvFields(reviewPath);
    const decisions = rowsAsRecords(decisionsTable);
    const ids = idsFor(events);
    const mapping = new Map<string, [string, string]>();
    let changed = 0;
    for (let index = 0; index < events.length; index += 1) {
      const row = events[index] as CsvRecord;
      const [eid, did] = ids[index] as [string, string];
      if (row.event_id !== eid) changed += 1;
      mapping.set(row.event_id ?? "", [eid, did]);
      row.event_id = eid;
    }
    for (const decision of decisions) {
      const mapped = mapping.get(decision.event_id ?? "");
      if (mapped === undefined) {
        throw new Error(`${book}: 决策 ${decision.event_id ?? ""} 找不到事件`);
      }
      [decision.event_id, decision.decision_id] = mapped;
    }
    const unique = new Set(events.map((row) => row.event_id)).size;
    const warning = unique === events.length ? "" : "  ← 有碰撞，先别写";
    console.log(`[${book}] ${events.length} 条，ID 变化 ${changed} 条，去重后 ${unique} 个${warning}`);
    if (unique !== events.length) {
      failed = true;
      continue;
    }
    if (optionFlag(parsed, "apply")) {
      writeCsv(eventsPath, eventsTable.fields, events);
      writeCsv(reviewPath, decisionsTable.fields, decisions);
      console.log(`[${book}] 已重写两表`);
    }
  }
  return failed ? 1 : 0;
}

export function main(argv: string[] = []): number {
  if (argv.length === 0) {
    console.log(USAGE);
    return 2;
  }
  const [command, ...rest] = argv as [string, ...string[]];
  if (command === "-h" || command === "--help") {
    console.log(USAGE);
    return 0;
  }
  if (command === "id") return cmdId(rest);
  if (command === "add") return cmdAdd(rest);
  if (command === "regen") return cmdRegen(rest);
  console.log(`未知子命令：${command}\n${USAGE}`);
  return 2;
}
