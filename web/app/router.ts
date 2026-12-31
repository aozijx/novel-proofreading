// 路由解析与链接生成：统一入口下的阅读/审阅路由；旧格式 hash 不兼容，一律回落到根路由
import type { RouteInfo, ViewMode } from "../types.js";

function decodePart(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function eventIdAt(parts: string[], at: number): string | null {
  return parts[at] === "event" ? parts[at + 1] || null : null;
}

function isMode(value: string | undefined): value is ViewMode {
  return value === "read" || value === "review";
}

// 路由：(read|review)/book/<slug>[/chapter/<id>|/unassigned][/event/<eid>]
// 阅读与审阅是平级页面，首页占 #/；旧格式 hash 一律回落根路由
export function parseRoute(hash: string = window.location.hash): RouteInfo {
  const ROOT: RouteInfo = { kind: "root", slug: null, chapterId: null, unassigned: false, eventId: null, mode: "review" };
  const parts = hash.replace(/^#\/?/, "").split("/").filter(Boolean).map(decodePart);
  const mode = parts[0];
  if (!isMode(mode) || parts[1] !== "book" || !parts[2]) return ROOT;
  const slug = parts[2];
  // 尾部只接受 /event/<eid>：多出来的段按拼错的地址处理，回落首页，不猜
  const tailOk = parts.length === 4 || (parts.length === 6 && Boolean(eventIdAt(parts, 4)));
  if (parts[3] === "chapter" && parts[4] && (parts.length === 5 || (parts.length === 7 && Boolean(eventIdAt(parts, 5))))) {
    return { kind: "chapter", slug, chapterId: parts[4], unassigned: false, eventId: eventIdAt(parts, 5), mode };
  }
  if (parts[3] === "unassigned" && mode === "review" && tailOk) {
    return { kind: "unassigned", slug, chapterId: null, unassigned: true, eventId: eventIdAt(parts, 4), mode };
  }
  if (parts.length === 3) {
    return { kind: "book", slug, chapterId: null, unassigned: false, eventId: null, mode };
  }
  return ROOT;
}

export function bookHash(slug: string, mode: ViewMode): string {
  return `#/${mode}/book/${encodeURIComponent(slug)}`;
}

export function chapterHash(slug: string, chapterId: string, mode: ViewMode, eventId: string | null = null): string {
  const base = `#/${mode}/book/${encodeURIComponent(slug)}/chapter/${encodeURIComponent(chapterId)}`;
  return eventId ? `${base}/event/${encodeURIComponent(eventId)}` : base;
}

export function unassignedHash(slug: string, eventId: string | null = null): string {
  const base = `#/review/book/${encodeURIComponent(slug)}/unassigned`;
  return eventId ? `${base}/event/${encodeURIComponent(eventId)}` : base;
}
