// 事件 ID 规则（确定性，只有一条）：
//   event_id    = "ev_" + sha256(规范化 JSON{chapter_id, paragraph_id,
//                 start_offset, end_offset, before_text, after_text,
//                 subcategory, dup_index}) 的前 8 位十六进制
//   decision_id = "dec_" + event_id 的后 8 位
// `dup_index` 是「同一份 payload 在本表里第几次出现」（0 起），只用来区分同章两处
// 「同一段 → 断为两段」这类版式事件；不写进 CSV，重算时按文件行序现数。
// 所以：位置和改动不变 → ID 不变；描述改字 → ID 不变；只有增删同 payload 的兄弟行
// 才可能让后面那条的 dup_index 挪位。
import { sha256Hex } from "../io/hash.ts";
import { canonicalJson } from "../io/json.ts";

const IDENTITY_FIELDS = [
  "chapter_id", "paragraph_id", "start_offset", "end_offset",
  "before_text", "after_text", "subcategory",
] as const;

export function identityPayloadOf(row: Record<string, unknown>, dupIndex = 0): Record<string, unknown> {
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
    const base = canonicalJson(identityPayloadOf(row, 0));
    const index = seen.get(base) ?? 0;
    seen.set(base, index + 1);
    const digest = sha256Hex(canonicalJson(identityPayloadOf(row, index))).slice(0, 8);
    result.push([`ev_${digest}`, `dec_${digest}`]);
  }
  return result;
}
