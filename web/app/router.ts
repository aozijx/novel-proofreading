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

// 路由：book/<slug>/chapter/<id>/(read|review)[/event/<eid>]、book/<slug>/(read|review)、unassigned/review
export function parseRoute(hash: string = window.location.hash): RouteInfo {
  const parts = hash.replace(/^#\/?/, "").split("/").filter(Boolean).map(decodePart);
  if (parts[0] !== "book" || !parts[1]) {
    return { kind: "root", slug: null, chapterId: null, unassigned: false, eventId: null, mode: "review" };
  }
  const slug = parts[1];
  if (parts[2] === "chapter" && parts[3]) {
    const chapterId = parts[3];
    const modePart = parts[4];
    if (isMode(modePart)) {
      return { kind: "chapter", slug, chapterId, unassigned: false, eventId: eventIdAt(parts, 5), mode: modePart };
    }
    return { kind: "root", slug: null, chapterId: null, unassigned: false, eventId: null, mode: "review" };
  }
  if (parts[2] === "unassigned" && parts[3] === "review") {
    return { kind: "unassigned", slug, chapterId: null, unassigned: true, eventId: eventIdAt(parts, 4), mode: "review" };
  }
  if (isMode(parts[2])) {
    return { kind: "book", slug, chapterId: null, unassigned: false, eventId: null, mode: parts[2] };
  }
  return { kind: "root", slug: null, chapterId: null, unassigned: false, eventId: null, mode: "review" };
}

export function bookHash(slug: string, mode: ViewMode): string {
  return `#/book/${encodeURIComponent(slug)}/${mode}`;
}

export function chapterHash(slug: string, chapterId: string, mode: ViewMode, eventId: string | null = null): string {
  const base = `#/book/${encodeURIComponent(slug)}/chapter/${encodeURIComponent(chapterId)}/${mode}`;
  return eventId ? `${base}/event/${encodeURIComponent(eventId)}` : base;
}

export function unassignedHash(slug: string, eventId: string | null = null): string {
  const base = `#/book/${encodeURIComponent(slug)}/unassigned/review`;
  return eventId ? `${base}/event/${encodeURIComponent(eventId)}` : base;
}
