// 补丁：结构解析、基于当前构建的整段文本改动导入
import { existsSync } from "node:fs";
import { join } from "node:path";
import { loadBook } from "../build/inputs.ts";
import { readJsonFile } from "../io/json.ts";
import { OUT } from "../common/paths.ts";
import { codePointLength } from "../text/unicode.ts";
import { WriteError } from "./errors.ts";
import { parseTextChange } from "./input.ts";
import { writeText, deleteEvent } from "../ops/text.ts";
import type { WriteTextOptions, DeleteEventResult } from "../ops/text.ts";
import type { BookIndex } from "../../../contracts/index.ts";
import { PATCH_VERSION } from "../../../contracts/write.ts";
import type { DeleteEventPatch, TextPatch, TextPatchBase, WriteResult, PatchEntry } from "../../../contracts/write.ts";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireString(value: unknown, name: string): string {
  if (typeof value !== "string" || value === "") throw new WriteError("invalid", `补丁缺少字段：${name}`);
  return value;
}

function parseBase(value: unknown): TextPatchBase {
  if (!isRecord(value)) throw new WriteError("invalid", "补丁缺少 base");
  // base 版本按内容版本判定：只随 schema/book.json/三表正文变化，不受代码指纹影响
  return {
    book: requireString(value.book, "base.book"),
    chapter_id: requireString(value.chapter_id, "base.chapter_id"),
    paragraph_id: requireString(value.paragraph_id, "base.paragraph_id"),
    paragraph_text: typeof value.paragraph_text === "string" ? value.paragraph_text : requireString(value.paragraph_text, "base.paragraph_text"),
    content_version: requireString(value.content_version, "base.content_version"),
  };
}

// 文本改动补丁只接受整段提交：before=原段、after=当前段、区间覆盖整段
export function parseTextPatch(value: unknown): TextPatch {
  if (!isRecord(value)) throw new WriteError("invalid", "补丁格式错误");
  if (value.version !== PATCH_VERSION) throw new WriteError("invalid", `不支持的补丁版本：仅支持 ${PATCH_VERSION}`);
  if (value.kind !== "text") throw new WriteError("invalid", "补丁类型不是文本改动");
  const base = parseBase(value.base);
  const change = parseTextChange(value.change);
  if (base.chapter_id !== change.chapter_id || base.paragraph_id !== change.paragraph_id) {
    throw new WriteError("invalid", "补丁的段落与 base 不一致");
  }
  if (base.paragraph_text !== change.paragraph_text) {
    throw new WriteError("invalid", "补丁的 base 原文与 change 不一致");
  }
  if (change.start !== 0 || change.end !== codePointLength(change.paragraph_text) || change.before !== change.paragraph_text) {
    throw new WriteError("invalid", "补丁必须按整段提交（before=原段、after=当前段）");
  }
  return {
    version: PATCH_VERSION,
    kind: "text",
    id: requireString(value.id, "id"),
    base,
    change,
    created_at: requireString(value.created_at, "created_at"),
  };
}

// 删除记录补丁：只需要书、内容版本与事件 ID；章节与段落只用于展示
export function parseDeleteEventPatch(value: unknown): DeleteEventPatch {
  if (!isRecord(value)) throw new WriteError("invalid", "补丁格式错误");
  if (value.version !== PATCH_VERSION) throw new WriteError("invalid", `不支持的补丁版本：仅支持 ${PATCH_VERSION}`);
  if (value.kind !== "delete-event") throw new WriteError("invalid", "补丁类型不是删除记录");
  return {
    version: PATCH_VERSION,
    kind: "delete-event",
    id: requireString(value.id, "id"),
    book: requireString(value.book, "book"),
    content_version: requireString(value.content_version, "content_version"),
    event_id: requireString(value.event_id, "event_id"),
    chapter_id: typeof value.chapter_id === "string" ? value.chapter_id : "",
    paragraph_id: typeof value.paragraph_id === "string" ? value.paragraph_id : "",
    before: typeof value.before === "string" ? value.before : "",
    after: typeof value.after === "string" ? value.after : "",
    created_at: requireString(value.created_at, "created_at"),
  };
}

export function parsePatchEntry(value: unknown): PatchEntry {
  if (!isRecord(value)) throw new WriteError("invalid", "补丁格式错误");
  if (value.kind === "text") return parseTextPatch(value);
  if (value.kind === "delete-event") return parseDeleteEventPatch(value);
  throw new WriteError("invalid", "不支持的补丁类型：仅支持 text 与 delete-event");
}

// 导出文件：单条补丁或 { version: 2, patches: [...] }
export function parsePatchFile(value: unknown): PatchEntry[] {
  if (isRecord(value) && Array.isArray(value.patches)) {
    if (value.version !== PATCH_VERSION) {
      throw new WriteError("invalid", `不支持的补丁文件版本：仅支持 ${PATCH_VERSION}`);
    }
    return value.patches.map((item) => parsePatchEntry(item));
  }
  return [parsePatchEntry(value)];
}

export interface ImportPatchOptions extends WriteTextOptions {
  // 批量导入时以批次开始时的内容版本为准；单条导入不传，按当前构建校验
  baseContentVersion?: string;
}

// 读当前构建的 content_version；缺少构建数据时返回 null，由 importPatchEntry 报 state
export function currentContentVersion(outDir: string, slug: string): string | null {
  const indexPath = join(outDir, "data", slug, "index.json");
  if (!existsSync(indexPath)) return null;
  return readJsonFile<BookIndex>(indexPath).content_version;
}

// 导入一条补丁：先核对 base.content_version，再交给 writeText / deleteEvent 做正文精确比对与结构校验
export async function importPatchEntry(
  bookDir: string,
  input: unknown,
  options: ImportPatchOptions = {},
): Promise<WriteResult | DeleteEventResult> {
  const patch = parsePatchEntry(input);
  if (patch.kind === "delete-event") return importDeleteEventPatch(bookDir, patch, options);
  const book = loadBook(bookDir);
  if (patch.base.book !== book.slug) throw new WriteError("invalid", "补丁与书籍不匹配");
  const outDir = options.outDir ?? OUT;
  const dataDir = join(outDir, "data", book.slug);
  const indexPath = join(dataDir, "index.json");
  if (!existsSync(indexPath)) throw new WriteError("state", "缺少构建数据，请先执行 npm run build:data");
  const currentIndex = readJsonFile<BookIndex>(indexPath);
  const expectedVersion = options.baseContentVersion ?? currentIndex.content_version;
  if (patch.base.content_version !== expectedVersion) {
    throw new WriteError("stale", "补丁基于旧构建，请重新基于最新正文再编辑");
  }
  return writeText(bookDir, patch.change, options);
}

// 删除记录补丁按当前构建校验内容版本，再走与服务器同一套删除逻辑（已落地的改动先改回正文）
async function importDeleteEventPatch(
  bookDir: string,
  patch: DeleteEventPatch,
  options: ImportPatchOptions,
): Promise<DeleteEventResult> {
  const book = loadBook(bookDir);
  if (patch.book !== book.slug) throw new WriteError("invalid", "补丁与书籍不匹配");
  const outDir = options.outDir ?? OUT;
  const indexPath = join(outDir, "data", book.slug, "index.json");
  if (!existsSync(indexPath)) throw new WriteError("state", "缺少构建数据，请先执行 npm run build:data");
  const currentIndex = readJsonFile<BookIndex>(indexPath);
  const expectedVersion = options.baseContentVersion ?? currentIndex.content_version;
  if (patch.content_version !== expectedVersion) {
    throw new WriteError("stale", "补丁基于旧构建，请重新基于最新正文再编辑导出");
  }
  return deleteEvent(bookDir, { eventId: patch.event_id }, options);
}
