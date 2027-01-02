// 审计流水：写事务开始前先记一条 begin（涉及文件的路径、字节数与摘要），结束再记 commit / rollback。
// 追加写 JSONL，不轮转、不跟普通日志混在一起；只记路径与摘要，正文内容与凭据不进流水。
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { ROOT } from "../common/paths.ts";
import { nowIsoUtcSeconds } from "../common/time.ts";
import { jsonText } from "../io/json.ts";

// 默认写在仓库根的 .audit，测试或备份场景用 PROOF_AUDIT_FILE 换位置
export function auditFile(): string {
  const override = process.env.PROOF_AUDIT_FILE;
  return override !== undefined && override !== "" ? resolve(override) : join(ROOT, ".audit", "audit.log");
}

export interface AuditFile {
  path: string;
  bytes: number;
  sha256: string;
}

export interface AuditMeta {
  id: string;
  book: string;
  slug: string;
  op: string;
}

export type AuditEntry =
  | (AuditMeta & {
    event: "begin";
    at: string;
    files: readonly AuditFile[];
    target: Readonly<Record<string, string>>;
  })
  | (AuditMeta & { event: "commit"; at: string })
  | (AuditMeta & { event: "rollback"; at: string; reason: string });

const MAX_VALUE_LENGTH = 120;

// 流水只收标识类字段：换行等控制字符换成空格、超长截断，避免正文片段被动抄进流水
function clip(value: string): string {
  let cleaned = "";
  for (const char of value) {
    const code = char.codePointAt(0) as number;
    cleaned += code < 0x20 || code === 0x7f ? " " : char;
  }
  cleaned = cleaned.trim();
  return cleaned.length <= MAX_VALUE_LENGTH ? cleaned : `${cleaned.slice(0, MAX_VALUE_LENGTH)}…`;
}

function clipTarget(target: Readonly<Record<string, string>>): Record<string, string> {
  return Object.fromEntries(Object.entries(target).map(([key, value]) => [clip(key), clip(value)]));
}

export function beginEntry(meta: AuditMeta, files: readonly AuditFile[], target: Readonly<Record<string, string>>): AuditEntry {
  return { ...meta, event: "begin", at: nowIsoUtcSeconds(), files, target: clipTarget(target) };
}

export function endEntry(meta: AuditMeta, outcome: "commit" | "rollback", reason = ""): AuditEntry {
  const at = nowIsoUtcSeconds();
  return outcome === "commit" ? { ...meta, event: "commit", at } : { ...meta, event: "rollback", at, reason: clip(reason) };
}

// 单条追加：一条一次 write，条目之间不会互相截断
export function appendAudit(entry: AuditEntry): void {
  const file = auditFile();
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, jsonText(entry), "utf8");
}
