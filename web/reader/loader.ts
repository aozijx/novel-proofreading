// 阅读页路由加载：只负责取数、解析与章节定位，不碰状态与 DOM；提交与渲染交给控制器
import { parseCatalog, parseChapterData, parseIndex, parseTextPayload } from "../core/validate.js";
import type {
  BookEntry,
  ChapterData,
  ChapterRef,
  IndexData,
  ProofEvent,
  RouteInfo,
  VolumeRef,
} from "../types.js";

export interface ReaderLoadOptions {
  request: (path: string, fresh?: boolean) => Promise<unknown>;
  existingBooks: BookEntry[];
  currentBook: BookEntry | null;
  route: RouteInfo;
}

export interface ReaderRoutePayload {
  books: BookEntry[];
  book: BookEntry;
  index: IndexData;
  volumes: VolumeRef[];
  chapterData: ChapterData;
  chapterReference: ChapterRef;
  event: ProofEvent | null;
}

export async function loadReaderRoute({
  request,
  existingBooks,
  currentBook,
  route,
}: ReaderLoadOptions): Promise<ReaderRoutePayload> {
  let books = existingBooks;
  if (books.length === 0) {
    books = parseCatalog(await request("../data/books.json", true)).books;
  }
  if (books.length === 0) throw new Error("books.json 中没有可阅读的书籍。");

  const slug = route.slug || currentBook?.slug || books[0]?.slug;
  if (!slug) throw new Error("books.json 中没有可阅读的书籍。");
  const book = books.find((candidate) => candidate.slug === slug);
  if (!book) throw new Error(`找不到书目：${slug}`);

  const indexPath = `../${book.data_path}?v=${encodeURIComponent(book.data_version)}`;
  const index = parseIndex(await request(indexPath));
  const volumes = index.volumes;
  const chapters = volumes.flatMap((volume) => volume.chapters);
  if (chapters.length === 0) throw new Error("本书没有可阅读的章节。");
  const chapterReference = route.chapterId
    ? chapters.find((chapter) => chapter.id === route.chapterId)
    : chapters[0];
  if (!chapterReference) throw new Error(`找不到章节：${route.chapterId}`);

  const dataBase = book.data_path.replace(/index\.json$/, "");
  const version = encodeURIComponent(index.data_version);
  // 方案 B：事件分片（volumes/）与正文分片（texts/）各自按需取；阅读页两样都要，并行发两个请求。
  // text_file 由章节引用给出；缺省时退回 events 分片自带的 paragraphs（兼容旧产物）
  const eventsPath = `../${dataBase}${chapterReference.file}?v=${version}`;
  const textPath = chapterReference.text_file
    ? `../${dataBase}${chapterReference.text_file}?v=${version}`
    : null;
  const [eventsPayload, textPayload] = await Promise.all([
    request(eventsPath).then((value) => parseChapterData(value)),
    textPath ? request(textPath).then((value) => parseTextPayload(value)) : Promise.resolve(null),
  ]);
  const paragraphs = textPayload ? textPayload.paragraphs : (eventsPayload.paragraphs ?? []);
  const chapterData: ChapterData = {
    chapter: eventsPayload.chapter,
    paragraphs,
    events: eventsPayload.events,
    text: textPayload,
  };
  const events = chapterData.events;
  const event = route.eventId ? events.find((candidate) => candidate.eid === route.eventId) || null : null;
  if (route.eventId && !event) throw new Error(`当前章节中找不到校对事件：${route.eventId}`);

  return { books, book, index, volumes, chapterData, chapterReference, event };
}
