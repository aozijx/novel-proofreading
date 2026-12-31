// 书目与索引校验：books.json、index.json、统计与参照来源
// 只接受当前产物协议（schema_version 落在最低与最高支持版本之间），旧产物需重建，过新的产物需更新前端
import {
  MAX_SUPPORTED_ARTIFACT_SCHEMA_VERSION,
  MIN_SUPPORTED_ARTIFACT_SCHEMA_VERSION,
} from "../../../contracts/catalog.ts";
import type {
  BookEntry,
  BookStats,
  Catalog,
  IndexBook,
  IndexData,
  ReferenceSourceInfo,
} from "../../../contracts/index.ts";
import { parseVolume } from "./chapter.js";
import { parseEvents } from "./event.js";
import {
  asArray,
  asBoolean,
  asNumber,
  asNumberRecord,
  asObject,
  asOptionalString,
  asString,
  fail,
} from "./shared.js";

// 书目入口与索引里的书籍信息共用同一组字段；索引不重复记 data_path / data_version
function parseBookMeta(obj: Record<string, unknown>, path: string): Omit<BookEntry, "data_path" | "data_version"> {
  const meta: Omit<BookEntry, "data_path" | "data_version"> = {
    slug: asString(obj.slug, `${path}.slug`),
    title: asString(obj.title, `${path}.title`),
    author: asString(obj.author, `${path}.author`),
    visibility: asString(obj.visibility, `${path}.visibility`),
    cover_text: asString(obj.cover_text, `${path}.cover_text`),
  };
  const cover = asOptionalString(obj.cover, `${path}.cover`);
  return cover === undefined ? meta : { ...meta, cover };
}

function parseBookEntry(value: unknown, path: string): BookEntry {
  const obj = asObject(value, path);
  return {
    ...parseBookMeta(obj, path),
    data_path: asString(obj.data_path, `${path}.data_path`),
    data_version: asString(obj.data_version, `${path}.data_version`),
  };
}

export function parseCatalog(value: unknown): Catalog {
  const obj = asObject(value, "books.json");
  const books = asArray(obj.books, "books.json.books").map((item, index) => parseBookEntry(item, `books.json.books[${index}]`));
  return { books };
}

function parseIndexBook(value: unknown, path: string): IndexBook {
  return parseBookMeta(asObject(value, path), path);
}

function parseStats(value: unknown, path: string): BookStats {
  const obj = asObject(value, path);
  return {
    events: asNumber(obj.events, `${path}.events`),
    chapters: asNumber(obj.chapters, `${path}.chapters`),
    volumes: asNumber(obj.volumes, `${path}.volumes`),
    located: asNumber(obj.located, `${path}.located`),
    unresolved: asNumber(obj.unresolved, `${path}.unresolved`),
    chapter_only: asNumber(obj.chapter_only, `${path}.chapter_only`),
    revised: asNumber(obj.revised, `${path}.revised`),
    unassigned: asNumber(obj.unassigned, `${path}.unassigned`),
    conflicts: asNumber(obj.conflicts, `${path}.conflicts`),
    needs_review: asNumber(obj.needs_review, `${path}.needs_review`),
    sensitive: asNumber(obj.sensitive, `${path}.sensitive`),
    by_review_status: asNumberRecord(obj.by_review_status, `${path}.by_review_status`),
    by_execution_status: asNumberRecord(obj.by_execution_status, `${path}.by_execution_status`),
  };
}

function parseReferenceSources(value: unknown, path: string): Record<string, ReferenceSourceInfo> {
  const obj = asObject(value, path);
  const result: Record<string, ReferenceSourceInfo> = {};
  for (const [key, item] of Object.entries(obj)) {
    const itemPath = `${path}.${key}`;
    const source = asObject(item, itemPath);
    const label = asString(source.label, `${itemPath}.label`);
    if (!label) fail(`${itemPath}.label`, "不能为空");
    result[key] = {
      source_id: asString(source.source_id, `${itemPath}.source_id`),
      label,
      official: asBoolean(source.official, `${itemPath}.official`),
    };
  }
  return result;
}

function parseVersion(value: string, path: string): [number, number, number] {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(value);
  if (!match) fail(path, "应为 主.次.补丁 形式的版本号");
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function compareVersions(left: [number, number, number], right: [number, number, number]): number {
  for (let index = 0; index < 3; index += 1) {
    const diff = (left[index] as number) - (right[index] as number);
    if (diff !== 0) return diff;
  }
  return 0;
}

function parseSchemaVersion(value: unknown, path: string): string {
  const version = asString(value, path);
  const actual = parseVersion(version, path);
  const minimum = parseVersion(MIN_SUPPORTED_ARTIFACT_SCHEMA_VERSION, "最低支持版本");
  if (compareVersions(actual, minimum) < 0) {
    fail(path, `产物协议版本 ${version} 低于最低支持版本 ${MIN_SUPPORTED_ARTIFACT_SCHEMA_VERSION}，请用当前引擎重建`);
  }
  const maximum = parseVersion(MAX_SUPPORTED_ARTIFACT_SCHEMA_VERSION, "最高支持版本");
  if (compareVersions(actual, maximum) > 0) {
    fail(path, `产物协议版本 ${version} 高于最高支持版本 ${MAX_SUPPORTED_ARTIFACT_SCHEMA_VERSION}，请更新前端或重新构建`);
  }
  return version;
}

export function parseIndex(value: unknown): IndexData {
  const obj = asObject(value, "index.json");
  return {
    schema_version: parseSchemaVersion(obj.schema_version, "index.json.schema_version"),
    content_version: asString(obj.content_version, "index.json.content_version"),
    data_version: asString(obj.data_version, "index.json.data_version"),
    book: parseIndexBook(obj.book, "index.json.book"),
    reference_sources: parseReferenceSources(obj.reference_sources, "index.json.reference_sources"),
    volumes: asArray(obj.volumes, "index.json.volumes")
      .map((item, index) => parseVolume(item, `index.json.volumes[${index}]`)),
    stats: parseStats(obj.stats, "index.json.stats"),
    unassigned_events: parseEvents(obj.unassigned_events, "index.json.unassigned_events"),
  };
}
