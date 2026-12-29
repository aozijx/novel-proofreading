// 工作区路由加载：书目、索引、章节事件与正文分片按需取数，阅读/审阅共用同一份缓存与请求
import { isAbortError } from "../core/data-client.js";
import { locateChapter } from "../core/book-model.js";
import { parseCatalog, parseChapterData, parseIndex, parseTextPayload } from "../core/validate.js";
import type {
  BookEntry,
  ChapterData,
  ChapterRef,
  IndexData,
  ProofEvent,
  ReviewScope,
  RouteInfo,
  VolumeRef,
} from "../types.js";

export interface WorkspaceLoadOptions {
  request: (path: string) => Promise<unknown>;
  freshRequest: (path: string) => Promise<unknown>;
  existingBooks: BookEntry[];
  route: RouteInfo;
}

export interface WorkspacePayload {
  book: BookEntry;
  books: BookEntry[];
  index: IndexData;
  volumes: VolumeRef[];
  chapterRef: ChapterRef | null;
  chapterData: ChapterData | null;
  events: ProofEvent[];
  event: ProofEvent | null;
  scope: ReviewScope;
  currentVolumeId: string | null;
  textError: string | null;
}

function selectEvent(events: ProofEvent[], eventId: string | null, mode: RouteInfo["mode"], unassigned: boolean): ProofEvent | null {
  if (eventId) {
    const found = events.find((candidate) => candidate.eid === eventId) || null;
    if (!found) {
      throw new Error(unassigned ? `未分章事件中找不到校对事件：${eventId}` : `当前章节中找不到校对事件：${eventId}`);
    }
    return found;
  }
  return mode === "review" ? events[0] || null : null;
}

export async function loadWorkspaceRoute({
  request,
  freshRequest,
  existingBooks,
  route,
}: WorkspaceLoadOptions): Promise<WorkspacePayload> {
  let books = existingBooks;
  if (books.length === 0) {
    books = parseCatalog(await freshRequest("data/books.json")).books;
  }
  if (books.length === 0) throw new Error("books.json 中没有可展示的书籍。");

  const slug = route.slug || books[0]?.slug;
  if (!slug) throw new Error("books.json 中没有可展示的书籍。");
  const book = books.find((candidate) => candidate.slug === slug);
  if (!book) throw new Error(`找不到书目：${slug}`);

  const index = parseIndex(await request(`${book.data_path}?v=${encodeURIComponent(book.data_version)}`));
  const dataBase = book.data_path.replace(/index\.json$/, "");
  const cacheTag = `v=${encodeURIComponent(index.data_version)}`;
  const volumes = index.volumes;

  if (route.unassigned) {
    const events = index.unassigned_events;
    const event = selectEvent(events, route.eventId, "review", true);
    return {
      books,
      book,
      index,
      volumes,
      chapterRef: null,
      chapterData: null,
      events,
      event,
      scope: "unassigned",
      currentVolumeId: null,
      textError: null,
    };
  }

  const location = locateChapter(volumes, route.chapterId, route.mode === "review");
  if (route.chapterId && !location) throw new Error(`找不到章节：${route.chapterId}`);
  if (!location) throw new Error("本书没有可展示的章节。");
  const { volume, chapter } = location;
  const eventsPath = `${dataBase}${chapter.file}?${cacheTag}`;
  const textPath = `${dataBase}${chapter.text_file}?${cacheTag}`;

  let chapterData: ChapterData;
  let textError: string | null = null;
  if (route.mode === "read") {
    // 阅读需要正文：事件分片与正文分片并行请求，合并为同一章节数据
    const [eventsPayload, textPayload] = await Promise.all([
      request(eventsPath).then((value) => parseChapterData(value)),
      request(textPath).then((value) => parseTextPayload(value)),
    ]);
    chapterData = { chapter: eventsPayload.chapter, events: eventsPayload.events, text: textPayload };
  } else {
    // 审阅只取事件分片；选中事件有正文定位时才按需取正文，失败记入 textError 供正文上下文提示
    chapterData = parseChapterData(await request(eventsPath));
    const candidate = route.eventId
      ? chapterData.events.find((item) => item.eid === route.eventId)
      : chapterData.events[0];
    if (candidate?.location.status === "located") {
      try {
        chapterData.text = parseTextPayload(await request(textPath));
      } catch (error) {
        if (isAbortError(error)) throw error;
        chapterData.text = null;
        textError = error instanceof Error ? error.message : String(error);
      }
    }
  }

  const events = chapterData.events;
  const event = selectEvent(events, route.eventId, route.mode, false);

  return {
    books,
    book,
    index,
    volumes,
    chapterRef: chapter,
    chapterData,
    events,
    event,
    scope: "chapter",
    currentVolumeId: volume.id,
    textError,
  };
}
