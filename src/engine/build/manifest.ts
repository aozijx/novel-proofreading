// 源摘要：三表 + 正文的 sha256 清单，决定内容版本与数据版本
import { resolveInside } from "../common/paths.ts";
import { SCHEMA_VERSION } from "../common/constants/index.ts";
import { isFile, readBytes } from "../io/fs.ts";
import { sha256Hex } from "../io/hash.ts";
import { canonicalHash } from "../io/json.ts";
import { compareCodePoints } from "../text/unicode.ts";
import { BUILD_VERSION } from "./meta.ts";
import type { BookConfig, SourceManifestEntry } from "../../../contracts/index.ts";

interface SourceManifestResult {
  sources: Record<string, SourceManifestEntry>;
  contentVersion: string;
  dataVersion: string;
}

export function sourceManifest(
  bookDir: string,
  book: BookConfig,
  onlyWithEvents = false,
): SourceManifestResult {
  const sources: Record<string, SourceManifestEntry> = {};
  const entries = Object.entries(book.sources).toSorted(([left], [right]) => compareCodePoints(left, right));
  for (const [logicalName, relativePath] of entries) {
    const path = resolveInside(bookDir, relativePath);
    if (!isFile(path)) continue;
    const payload = readBytes(path);
    sources[logicalName] = {
      path: relativePath,
      bytes: payload.length,
      sha256: sha256Hex(payload),
    };
  }
  // 内容版本只由「数据本身」决定：协议、构建开关、book.json 与三表正文，不含代码指纹
  const contentVersion = canonicalHash({
    schema_version: SCHEMA_VERSION,
    // 构建开关也进指纹：全量与瘦身版的章节分片内容不同，不能共用缓存版本号
    build_flags: { only_with_events: onlyWithEvents },
    book,
    sources,
  }).slice(0, 20);
  // 数据版本只用作分片缓存键：代码指纹变化时内容分片可能变，URL 必须跟着变
  const dataVersion = canonicalHash({
    content_version: contentVersion,
    build_version: BUILD_VERSION,
  }).slice(0, 20);
  return { sources, contentVersion, dataVersion };
}
