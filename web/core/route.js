// 路由解析：读/写 hash 的通用规则
export function decodePart(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function parseRoute(hash = window.location.hash) {
  const parts = hash.replace(/^#\/?/, "").split("/").filter(Boolean).map(decodePart);
  if (parts[0] !== "book" || !parts[1]) return {};
  const eventAt = parts.indexOf("event");
  return {
    slug: parts[1],
    chapterId: parts[2] === "chapter" ? parts[3] : null,
    unassigned: parts[2] === "unassigned",
    eventId: eventAt > 0 ? parts[eventAt + 1] || null : null,
  };
}

export function makeChapterHash(slug, chapterId, eventId = null) {
  const base = `#/book/${encodeURIComponent(slug)}/chapter/${encodeURIComponent(chapterId)}`;
  return eventId ? `${base}/event/${encodeURIComponent(eventId)}` : base;
}
