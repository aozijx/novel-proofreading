// 审阅页路由加载：书目与索引、章节定位、事件分片与正文按需加载；不碰状态与 DOM
import { isAbortError } from "../core/data-client.js";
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

export interface ReviewChapterLocation {
  volume: VolumeRef;
  chapter: ChapterRef;
}

// 章节定位：显式 chapterId 必须命中；未指定时优先带事件的第一章
export function locateReviewChapter(volumes: VolumeRef[], chapterId: string | null): ReviewChapterLocation | null {
  if (chapterId) {
    for (const volume of volumes) {
      const chapter = volume.chapters.find((item) => item.id === chapterId);
      if (chapter) return { volume, chapter };
    }
    return null;
  }
  const volume = volumes.find((item) => item.chapters.some((chapter) => chapter.event_count > 0)) || volumes[0];
  if (!volume) return null;
  const chapter = volume.chapters.find((item) => item.event_count > 0) || volume.chapters[0];
  return chapter ? { volume, chapter } : null;
}

export interface ReviewLoadOptions {
  request: (path: string) => Promise<unknown>;
  freshRequest: (path: string) => Promise<unknown>;
  existingBooks: BookEntry[];
  route: RouteInfo;
}

export interface ReviewRoutePayload {
  books: BookEntry[];
  book: BookEntry;
  index: IndexData;
  volumes: VolumeRef[];
  chapterData: ChapterData | null;
  textError: string | null;
  events: ProofEvent[];
  event: ProofEvent | null;
  scope: ReviewScope;
  currentVolumeId: string | null;
}

export async function loadReviewRoute({
  request,
  freshRequest,
  existingBooks,
  route,
}: ReviewLoadOptions): Promise<ReviewRoutePayload> {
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

  let chapterLocation: ReviewChapterLocation | null = null;
  let chapterData: ChapterData | null = null;
  let textError: string | null = null;
  let events: ProofEvent[] = [];
  if (route.unassigned) {
    events = index.unassigned_events;
  } else {
    chapterLocation = locateReviewChapter(volumes, route.chapterId);
    if (route.chapterId && !chapterLocation) throw new Error(`找不到章节：${route.chapterId}`);
    if (chapterLocation) {
      // 审阅页只取事件分片（volumes/），正文分片（texts/）按需再取
      chapterData = parseChapterData(await request(`${dataBase}${chapterLocation.chapter.file}?${cacheTag}`));
      events = chapterData.events;
      // 正文上下文按需取：选中的事件有定位（located）才去拿本段正文，没事件或全未定位就不取
      const candidate = route.eventId
        ? events.find((item) => item.eid === route.eventId)
        : events[0];
      if (candidate?.location.status === "located") {
        try {
          chapterData.text = parseTextPayload(await request(`${dataBase}${chapterLocation.chapter.text_file}?${cacheTag}`));
        } catch (error) {
          // 请求被新路由取消时继续向上抛，由控制器按请求闸门丢弃；真正的加载/解析失败记录原因供正文上下文提示
          if (isAbortError(error)) throw error;
          chapterData.text = null;
          textError = error instanceof Error ? error.message : String(error);
        }
      }
    }
  }

  const event = route.eventId
    ? events.find((candidate) => candidate.eid === route.eventId) || null
    : events[0] || null;
  if (route.eventId && !event) throw new Error(`当前章节中找不到事件：${route.eventId}`);

  return {
    books,
    book,
    index,
    volumes,
    chapterData,
    textError,
    events,
    event,
    scope: route.unassigned ? "unassigned" : "chapter",
    currentVolumeId: chapterLocation?.volume.id || null,
  };
}
