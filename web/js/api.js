// 数据访问层：路由解析与 JSON 分片读取（带缓存与 data_version 版本号）
import { state } from "./state.js";

function decodePart(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function parseRoute() {
  const parts = window.location.hash.replace(/^#\/?/, "").split("/").filter(Boolean).map(decodePart);
  if (parts[0] !== "book" || !parts[1]) return {};
  const eventAt = parts.indexOf("event");
  return {
    slug: parts[1],
    chapterId: parts[2] === "chapter" ? parts[3] : null,
    unassigned: parts[2] === "unassigned",
    eventId: eventAt > 0 ? parts[eventAt + 1] || null : null,
  };
}

export async function fetchJSON(path) {
  if (!state.cache.has(path)) {
    const request = fetch(path)
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
      })
      .catch((error) => {
        state.cache.delete(path);
        throw new Error(`无法读取 ${path}：${error.message}`);
      });
    state.cache.set(path, request);
  }
  return state.cache.get(path);
}


/**
 * 跳过 HTTP 与内存缓存取一次 JSON：只用于书目入口这类「小、必须新鲜」的请求。
 * 构建更新后要靠它拿到新的 data_version。
 */
export async function fetchJSONFresh(path) {
  const response = await fetch(path, { cache: "no-store" });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}
