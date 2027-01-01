// 源摘要：三表 + 正文的 sha256 清单，决定内容版本与数据版本
import { SCHEMA_VERSION } from "../common/constants/index.ts";
import { sha256Hex } from "../io/hash.ts";
import { canonicalHash } from "../io/json.ts";
import { compareCodePoints } from "../text/unicode.ts";
import type { SourceFiles } from "../ledger/inputs.ts";
import { BUILD_VERSION } from "./meta.ts";
import type { BookConfig, SourceManifestEntry } from "../../../contracts/index.ts";
import type { SourceDigest } from "../storage/types.ts";

interface SourceManifestResult {
  sources: Record<string, SourceManifestEntry>;
  contentVersion: string;
  dataVersion: string;
}

// 源摘要 = 存储层给的台账摘要 + 正文等文件源字节摘要
export function sourceManifestFromFiles(
  book: BookConfig,
  files: SourceFiles,
  ledgerDigests: Readonly<Record<string, SourceDigest>>,
  onlyWithEvents = false,
): SourceManifestResult {
  const sources: Record<string, SourceManifestEntry> = {};
  const entries = Object.entries(book.sources).toSorted(([left], [right]) => compareCodePoints(left, right));
  for (const [logicalName, relativePath] of entries) {
    const ledgerEntry = ledgerDigests[logicalName];
    if (ledgerEntry !== undefined) {
      sources[logicalName] = ledgerEntry;
      continue;
    }
    const payload = files.get(logicalName);
    if (!payload) continue;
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
