// 源摘要：三表 + 正文的 sha256 清单，决定 data_version
import { resolveInside } from "../shared/paths.ts";
import { SCHEMA_VERSION } from "../shared/constants/index.ts";
import { isFile, readBytes } from "../io/fs.ts";
import { sha256Hex } from "../io/hash.ts";
import { canonicalHash } from "../io/json.ts";
import { compareCodePoints } from "../text/unicode.ts";
import { BUILD_VERSION } from "./meta.ts";
import type { BookConfig, SourceManifestEntry } from "../../../shared/contracts/index.ts";

interface SourceManifestResult {
  sources: Record<string, SourceManifestEntry>;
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
  const dataVersion = canonicalHash({
    schema_version: SCHEMA_VERSION,
    build_version: BUILD_VERSION,
    // 构建开关也进指纹：全量与瘦身版的章节分片内容不同，不能共用缓存版本号
    build_flags: { only_with_events: onlyWithEvents },
    book,
    sources,
  }).slice(0, 20);
  return { sources, dataVersion };
}
