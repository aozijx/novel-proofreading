// 应用状态：书籍、章节、事件选择与目录展开由应用统一持有；分片缓存与请求闸门在阅读/审阅间共享
import { createDataClient } from "../core/data-client.js";
import { createRequestGate } from "../core/request-gate.js";
import { isEventSensitiveHidden } from "../core/event-model.js";
import type {
  BookEntry,
  ChapterData,
  ChapterRef,
  IndexData,
  ProofEvent,
  ReviewScope,
  ViewMode,
  VolumeRef,
} from "../types.js";

export interface AppState {
  books: BookEntry[];
  book: BookEntry | null;
  index: IndexData | null;
  volumes: VolumeRef[];
  chapterRef: ChapterRef | null;
  chapterData: ChapterData | null;
  events: ProofEvent[];
  event: ProofEvent | null;
  scope: ReviewScope;
  currentVolumeId: string | null;
  textError: string | null;
  mode: ViewMode;
  cache: Map<string, Promise<unknown>>;
  revealed: Set<string>;
  pendingSensitive: string | null;
  expandedVolumes: Set<string>;
}

export const state: AppState = {
  books: [],
  book: null,
  index: null,
  volumes: [],
  chapterRef: null,
  chapterData: null,
  events: [],
  event: null,
  scope: "chapter",
  currentVolumeId: null,
  textError: null,
  mode: "review",
  cache: new Map(),
  revealed: new Set(),
  pendingSensitive: null,
  expandedVolumes: new Set(),
};

const client = createDataClient(state.cache);

export function fetchJSON(path: string, signal?: AbortSignal): Promise<unknown> {
  return signal ? client.get(path, { signal }) : client.get(path);
}

export function fetchJSONFresh(path: string, signal?: AbortSignal): Promise<unknown> {
  return signal ? client.fresh(path, { signal }) : client.fresh(path);
}

const requests = createRequestGate();

export function beginRequest(): number {
  return requests.begin();
}

export function isCurrentRequest(token: number): boolean {
  return requests.isCurrent(token);
}

export function requestSignal(token: number): AbortSignal | null {
  return requests.signal(token);
}

export interface RouteData {
  mode: ViewMode;
  book: BookEntry;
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

// 一次路由提交：切换书目时重置目录展开，再把当前卷加入展开集合
export function applyRouteData(data: RouteData): void {
  if (state.book?.slug !== data.book.slug) state.expandedVolumes.clear();
  Object.assign(state, data);
  if (data.currentVolumeId) state.expandedVolumes.add(data.currentVolumeId);
}

export function setCatalog(books: BookEntry[]): void {
  state.books = books;
}

export function clearCache(): void {
  state.cache.clear();
}

export function clearSelection(): void {
  state.events = [];
  state.event = null;
}

export function setPendingSensitive(eid: string | null): void {
  state.pendingSensitive = eid;
}

export function revealSensitive(eid: string): void {
  state.revealed.add(eid);
}

export function hideSensitive(eid: string): void {
  state.revealed.delete(eid);
}

export function setExpandedVolume(volumeId: string, open: boolean): void {
  if (open) state.expandedVolumes.add(volumeId);
  else state.expandedVolumes.delete(volumeId);
}

export function isSensitiveHidden(event: ProofEvent): boolean {
  return isEventSensitiveHidden(event, state.revealed);
}
