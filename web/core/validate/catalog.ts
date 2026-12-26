// 书目与索引校验：books.json、index.json、统计与参照来源
import type {
  BookEntry,
  BookStats,
  Catalog,
  IndexBook,
  IndexData,
  ReferenceSource,
} from "../../types.js";
import { parseVolume } from "./chapter.js";
import { parseEvents } from "./event.js";
import {
  asArray,
  asNumber,
  asNumberRecord,
  asObject,
  asOptionalBoolean,
  asOptionalNumber,
  asOptionalString,
  asString,
} from "./shared.js";

function parseBookEntry(value: unknown, path: string): BookEntry {
  const obj = asObject(value, path);
  const entry: BookEntry = {
    slug: asString(obj.slug, `${path}.slug`),
    title: asString(obj.title, `${path}.title`),
    author: asString(obj.author, `${path}.author`),
    visibility: asString(obj.visibility, `${path}.visibility`),
    data_path: asString(obj.data_path, `${path}.data_path`),
    data_version: asString(obj.data_version, `${path}.data_version`),
  };
  const cover = asOptionalString(obj.cover, `${path}.cover`);
  const coverText = asOptionalString(obj.cover_text, `${path}.cover_text`);
  if (cover !== undefined) entry.cover = cover;
  if (coverText !== undefined) entry.cover_text = coverText;
  return entry;
}

export function parseCatalog(value: unknown): Catalog {
  const obj = asObject(value, "books.json");
  const books = asArray(obj.books, "books.json.books").map((item, index) => parseBookEntry(item, `books.json.books[${index}]`));
  return { books };
}

function parseIndexBook(value: unknown, path: string): IndexBook {
  const obj = asObject(value, path);
  const book: IndexBook = {
    slug: asString(obj.slug, `${path}.slug`),
    title: asString(obj.title, `${path}.title`),
    author: asString(obj.author, `${path}.author`),
    visibility: asString(obj.visibility, `${path}.visibility`),
  };
  const cover = asOptionalString(obj.cover, `${path}.cover`);
  const coverText = asOptionalString(obj.cover_text, `${path}.cover_text`);
  if (cover !== undefined) book.cover = cover;
  if (coverText !== undefined) book.cover_text = coverText;
  return book;
}

function parseStats(value: unknown, path: string): BookStats {
  const obj = asObject(value, path);
  const stats: BookStats = {
    events: asNumber(obj.events, `${path}.events`),
    chapters: asNumber(obj.chapters, `${path}.chapters`),
    needs_review: asNumber(obj.needs_review, `${path}.needs_review`),
    sensitive: asNumber(obj.sensitive, `${path}.sensitive`),
    unresolved: asNumber(obj.unresolved, `${path}.unresolved`),
  };
  const volumes = asOptionalNumber(obj.volumes, `${path}.volumes`);
  const located = asOptionalNumber(obj.located, `${path}.located`);
  const chapterOnly = asOptionalNumber(obj.chapter_only, `${path}.chapter_only`);
  const revised = asOptionalNumber(obj.revised, `${path}.revised`);
  const unassigned = asOptionalNumber(obj.unassigned, `${path}.unassigned`);
  const conflicts = asOptionalNumber(obj.conflicts, `${path}.conflicts`);
  if (volumes !== undefined) stats.volumes = volumes;
  if (located !== undefined) stats.located = located;
  if (chapterOnly !== undefined) stats.chapter_only = chapterOnly;
  if (revised !== undefined) stats.revised = revised;
  if (unassigned !== undefined) stats.unassigned = unassigned;
  if (conflicts !== undefined) stats.conflicts = conflicts;
  if (obj.by_review_status !== undefined && obj.by_review_status !== null) {
    stats.by_review_status = asNumberRecord(obj.by_review_status, `${path}.by_review_status`);
  }
  if (obj.by_execution_status !== undefined && obj.by_execution_status !== null) {
    stats.by_execution_status = asNumberRecord(obj.by_execution_status, `${path}.by_execution_status`);
  }
  return stats;
}

function parseReferenceSources(value: unknown, path: string): Record<string, ReferenceSource> {
  if (value === undefined || value === null) return {};
  const obj = asObject(value, path);
  const result: Record<string, ReferenceSource> = {};
  for (const [key, item] of Object.entries(obj)) {
    const source = asObject(item, `${path}.${key}`);
    const parsed: ReferenceSource = {};
    const sourceId = asOptionalString(source.source_id, `${path}.${key}.source_id`);
    const label = asOptionalString(source.label, `${path}.${key}.label`);
    const official = asOptionalBoolean(source.official, `${path}.${key}.official`);
    if (sourceId !== undefined) parsed.source_id = sourceId;
    if (label !== undefined) parsed.label = label;
    if (official !== undefined) parsed.official = official;
    result[key] = parsed;
  }
  return result;
}

export function parseIndex(value: unknown): IndexData {
  const obj = asObject(value, "index.json");
  const index: IndexData = {
    data_version: asString(obj.data_version, "index.json.data_version"),
    volumes: asArray(obj.volumes, "index.json.volumes")
      .map((item, index) => parseVolume(item, `index.json.volumes[${index}]`)),
    unassigned_events: obj.unassigned_events === undefined || obj.unassigned_events === null
      ? []
      : parseEvents(obj.unassigned_events, "index.json.unassigned_events"),
    reference_sources: parseReferenceSources(obj.reference_sources, "index.json.reference_sources"),
    stats: parseStats(obj.stats, "index.json.stats"),
  };
  if (obj.book !== undefined && obj.book !== null) {
    index.book = parseIndexBook(obj.book, "index.json.book");
  }
  return index;
}
