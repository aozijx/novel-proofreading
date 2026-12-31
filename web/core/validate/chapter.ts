// 章节校验：卷、章引用、正文段落与章节分片
import type { ChapterData, ChapterInfo, ChapterRef, Paragraph, TextPayload, VolumeRef } from "../../../contracts/index.ts";
import { parseEvents } from "./event.js";
import {
  asArray,
  asNumber,
  asObject,
  asString,
  fail,
} from "./shared.js";

// 卷、章引用与章元数据都以 id 和 title 开头，先统一取出再补各自字段
function parseIdTitle(value: unknown, path: string) {
  const obj = asObject(value, path);
  return {
    obj,
    id: asString(obj.id, `${path}.id`),
    title: asString(obj.title, `${path}.title`),
  };
}

function parseChapterRef(value: unknown, path: string): ChapterRef {
  const { obj, id, title } = parseIdTitle(value, path);
  return {
    id,
    title,
    file: asString(obj.file, `${path}.file`),
    text_file: asString(obj.text_file, `${path}.text_file`),
    event_count: asNumber(obj.event_count, `${path}.event_count`),
  };
}

export function parseVolume(value: unknown, path: string): VolumeRef {
  const { obj, id, title } = parseIdTitle(value, path);
  return {
    id,
    title,
    chapter_count: asNumber(obj.chapter_count, `${path}.chapter_count`),
    event_count: asNumber(obj.event_count, `${path}.event_count`),
    chapters: asArray(obj.chapters, `${path}.chapters`)
      .map((item, index) => parseChapterRef(item, `${path}.chapters[${index}]`)),
  };
}

function parseLineGap(value: unknown, path: string): [number, number] {
  const items = asArray(value, path);
  if (items.length !== 2) fail(path, "应为长度为 2 的 [位置, 偏移]");
  const at = asNumber(items[0], `${path}[0]`);
  const delta = asNumber(items[1], `${path}[1]`);
  if (!Number.isInteger(at) || !Number.isInteger(delta) || at < 0) fail(path, "位置与偏移应为整数，位置不能为负");
  return [at, delta];
}

function parseChapterInfo(value: unknown, path: string): ChapterInfo {
  const { obj, id, title } = parseIdTitle(value, path);
  return {
    id,
    title,
    volume_id: asString(obj.volume_id, `${path}.volume_id`),
    source_line: asNumber(obj.source_line, `${path}.source_line`),
    paragraph_count: asNumber(obj.paragraph_count, `${path}.paragraph_count`),
    line_gaps: asArray(obj.line_gaps, `${path}.line_gaps`)
      .map((item, index) => parseLineGap(item, `${path}.line_gaps[${index}]`)),
  };
}

function parseParagraphs(value: unknown, path: string): Paragraph[] {
  return asArray(value, path).map((item, index) => {
    const obj = asObject(item, `${path}[${index}]`);
    return {
      pid: asString(obj.pid, `${path}[${index}].pid`),
      text: asString(obj.text, `${path}[${index}].text`),
    };
  });
}

export function parseTextPayload(value: unknown, path = "texts 分片"): TextPayload {
  const obj = asObject(value, path);
  return {
    chapter_id: asString(obj.chapter_id, `${path}.chapter_id`),
    paragraphs: parseParagraphs(obj.paragraphs, `${path}.paragraphs`),
  };
}

// 卷分片只含章元数据与事件；正文段落固定从 texts/ 分片读取后合并
export function parseChapterData(value: unknown, path = "volumes 分片"): ChapterData {
  const obj = asObject(value, path);
  return {
    chapter: parseChapterInfo(obj.chapter, `${path}.chapter`),
    events: parseEvents(obj.events, `${path}.events`),
    text: null,
  };
}
