import { readFileSync } from "node:fs";
import { parseMainText } from "../text/parse.ts";
import { chapterHash } from "../io/json.ts";
import type { loadBook, loadChapters } from "../build/inputs.ts";
// 阅读页改写的文本处理与正文结构校验
import { codePointArray } from "../text/unicode.ts";
import type { ChangeCore } from "../../../shared/contracts/edit.ts";
import type { ParsedChapter, ParsedVolume } from "../text/parse.ts";
import { EditError } from "./errors.ts";

export function trimAscii(value: string): string {
  return value.replace(/^[\t\n\r ]+|[\t\n\r ]+$/g, "");
}

export function normalizeSentence(value: string): string {
  const trimmed = trimAscii(value).replace(/\s*\n\s*/g, " ");
  if (!trimmed) return "";
  return /[。！？）」]$/.test(trimmed) ? trimmed : `${trimmed}。`;
}

function truncateCore(value: string): string {
  const chars = codePointArray(value);
  return chars.length > 30 ? `${chars.slice(0, 30).join("")}…` : value;
}

export function defaultDescription(core: ChangeCore): string {
  if (core.beforeCore && core.afterCore) {
    return `「${truncateCore(core.beforeCore)}」→「${truncateCore(core.afterCore)}」。`;
  }
  if (core.beforeCore) return `删去「${truncateCore(core.beforeCore)}」。`;
  return `补入「${truncateCore(core.afterCore)}」。`;
}

export function nowIsoUtcSeconds(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}

const SENTENCE_ENDS = new Set(["。", "！", "？", "…"]);

// 纯删字：正文里已没有可定位的字，取删除点起、到句末标点或 40 码点为止的窗口作 anchor
export function deletionWindow(chars: readonly string[], point: number): string | null {
  if (point < 0 || point >= chars.length) return null;
  const max = 40;
  let end = point;
  while (end < chars.length && end - point < max) {
    end += 1;
    if (SENTENCE_ENDS.has(chars[end - 1] as string)) break;
  }
  return chars.slice(point, end).join("");
}

// 只替换目标行内容，保留行尾、BOM 与其余字节
export function replaceLine(text: string, lineNumber: number, expected: string, replacement: string): string {
  let start = 0;
  for (let line = 1; line < lineNumber; line += 1) {
    const newline = text.indexOf("\n", start);
    if (newline < 0) throw new EditError("state", `正文行号越界：${lineNumber}`);
    start = newline + 1;
  }
  let end = text.indexOf("\n", start);
  if (end < 0) end = text.length;
  let contentEnd = end;
  if (end < text.length && contentEnd > start && text[contentEnd - 1] === "\r") contentEnd -= 1;
  if (text.slice(start, contentEnd) !== expected) {
    throw new EditError("state", "正文行内容与解析结果不一致，已取消");
  }
  return text.slice(0, start) + replacement + text.slice(contentEnd);
}

// 改写后重新解析：卷、章、标题、段落数与段落文本（目标段除外）都必须原样
export function validateStructure(
  original: { volumes: ParsedVolume[]; chapters: ParsedChapter[] },
  updated: { volumes: ParsedVolume[]; chapters: ParsedChapter[] },
  chapterIndex: number,
  paragraphIndex: number,
  replacement: string,
): void {
  const fail = (): never => {
    throw new EditError("invalid", "改写会改变卷章或段落结构，已取消");
  };
  if (original.volumes.length !== updated.volumes.length) fail();
  for (let index = 0; index < original.volumes.length; index += 1) {
    const before = original.volumes[index] as ParsedVolume;
    const after = updated.volumes[index] as ParsedVolume;
    if (before.title !== after.title || before.chapters.length !== after.chapters.length) fail();
  }
  if (original.chapters.length !== updated.chapters.length) fail();
  for (let index = 0; index < original.chapters.length; index += 1) {
    const before = original.chapters[index] as ParsedChapter;
    const after = updated.chapters[index] as ParsedChapter;
    if (before.title !== after.title || before.volume_id !== after.volume_id) fail();
    if (before.paragraphs.length !== after.paragraphs.length) fail();
    for (let paragraph = 0; paragraph < before.paragraphs.length; paragraph += 1) {
      const expected = index === chapterIndex && paragraph === paragraphIndex
        ? replacement
        : (before.paragraphs[paragraph] as { text: string }).text;
      if ((after.paragraphs[paragraph] as { text: string }).text !== expected) fail();
    }
  }
}


// 正文准备与结构校验共用，应用和撤销使用相同的章节哈希规则。
export function prepareSourceChange(
  book: ReturnType<typeof loadBook>,
  chapters: ReturnType<typeof loadChapters>["chapters"],
  chapterId: string,
  paragraphIndex: number,
  rawPath: string,
  replacement: string,
): { text: string; hash: string } {
  const chapterIndex = chapters.findIndex((chapter) => chapter.id === chapterId);
  const chapter = chapters[chapterIndex];
  const paragraph = chapter?.paragraphs[paragraphIndex];
  if (!chapter || !paragraph) throw new EditError("state", "章节索引与正文不一致");
  const raw = readFileSync(rawPath, "utf8");
  const bom = raw.charCodeAt(0) === 0xfeff;
  const text = bom ? raw.slice(1) : raw;
  const updated = replaceLine(text, paragraph.source_line, paragraph.text, replacement);
  const originalParsed = parseMainText(book, text);
  const updatedParsed = parseMainText(book, updated);
  validateStructure(originalParsed, updatedParsed, chapterIndex, paragraphIndex, replacement);
  const updatedChapter = updatedParsed.chapters[chapterIndex];
  if (!updatedChapter) throw new EditError("state", "改写后的章节不存在");
  return { text: (bom ? "\uFEFF" : "") + updated, hash: chapterHash(updatedChapter) };
}
