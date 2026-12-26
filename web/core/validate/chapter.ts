// 章节校验：卷、章引用、正文段落与章节分片
import type {
  ChapterData,
  ChapterInfo,
  ChapterRef,
  Paragraph,
  TextPayload,
  VolumeRef,
} from "../../types.js";
import { parseEvents } from "./event.js";
import {
  asArray,
  asNumber,
  asObject,
  asOptionalNumber,
  asOptionalString,
  asString,
  fail,
} from "./shared.js";

function parseChapterRef(value: unknown, path: string): ChapterRef {
  const obj = asObject(value, path);
  const ref: ChapterRef = {
    id: asString(obj.id, `${path}.id`),
    title: asString(obj.title, `${path}.title`),
    file: asString(obj.file, `${path}.file`),
    event_count: asNumber(obj.event_count, `${path}.event_count`),
  };
  const textFile = asOptionalString(obj.text_file, `${path}.text_file`);
  if (textFile !== undefined) ref.text_file = textFile;
  return ref;
}

export function parseVolume(value: unknown, path: string): VolumeRef {
  const obj = asObject(value, path);
  const volume: VolumeRef = {
    id: asString(obj.id, `${path}.id`),
    title: asString(obj.title, `${path}.title`),
    chapters: asArray(obj.chapters, `${path}.chapters`)
      .map((item, index) => parseChapterRef(item, `${path}.chapters[${index}]`)),
  };
  const chapterCount = asOptionalNumber(obj.chapter_count, `${path}.chapter_count`);
  const eventCount = asOptionalNumber(obj.event_count, `${path}.event_count`);
  if (chapterCount !== undefined) volume.chapter_count = chapterCount;
  if (eventCount !== undefined) volume.event_count = eventCount;
  return volume;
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
  const obj = asObject(value, path);
  const chapter: ChapterInfo = {
    id: asString(obj.id, `${path}.id`),
    title: asString(obj.title, `${path}.title`),
    volume_id: asString(obj.volume_id, `${path}.volume_id`),
  };
  const sourceLine = asOptionalNumber(obj.source_line, `${path}.source_line`);
  const paragraphCount = asOptionalNumber(obj.paragraph_count, `${path}.paragraph_count`);
  if (sourceLine !== undefined) chapter.source_line = sourceLine;
  if (paragraphCount !== undefined) chapter.paragraph_count = paragraphCount;
  if (obj.line_gaps !== undefined && obj.line_gaps !== null) {
    chapter.line_gaps = asArray(obj.line_gaps, `${path}.line_gaps`)
      .map((item, index) => parseLineGap(item, `${path}.line_gaps[${index}]`));
  }
  return chapter;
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

export function parseChapterData(value: unknown, path = "volumes 分片"): ChapterData {
  const obj = asObject(value, path);
  const data: ChapterData = {
    chapter: parseChapterInfo(obj.chapter, `${path}.chapter`),
    events: obj.events === undefined || obj.events === null ? [] : parseEvents(obj.events, `${path}.events`),
    text: obj.text === undefined || obj.text === null ? null : parseTextPayload(obj.text, `${path}.text`),
  };
  if (obj.paragraphs !== undefined && obj.paragraphs !== null) {
    data.paragraphs = parseParagraphs(obj.paragraphs, `${path}.paragraphs`);
  }
  return data;
}
