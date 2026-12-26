// 构建版本：工具指纹，构建代码或 schema 一改，产物版本就变
// 输入为 TS 引擎源码、schema、类别映射与封面转码脚本，按仓库相对路径排序后逐文件计入内容哈希
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { sha256Hex } from "../io/hash.ts";
import { toPosixPath } from "../io/fs.ts";
import { ENGINE, ROOT, SCHEMA_DIR } from "../shared/paths.ts";
import { compareCodePoints } from "../text/unicode.ts";

function listFiles(dir: string, extension?: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...listFiles(full, extension));
    else if (entry.isFile() && (extension === undefined || entry.name.endsWith(extension))) files.push(full);
  }
  return files;
}

export function buildFingerprint(): string {
  const inputs = [
    join(ENGINE, "category_map.json"),
    ...listFiles(SCHEMA_DIR, ".json"),
    ...listFiles(join(ROOT, "src", "engine"), ".ts"),
    join(ROOT, "scripts", "cover_webp.py"),
  ].sort((left, right) =>
    compareCodePoints(toPosixPath(relative(ROOT, left)), toPosixPath(relative(ROOT, right))),
  );
  const chunks: Buffer[] = [];
  for (const path of inputs) {
    chunks.push(Buffer.from(toPosixPath(relative(ROOT, path)), "utf8"));
    chunks.push(Buffer.from([0]));
    chunks.push(readFileSync(path));
    chunks.push(Buffer.from([0]));
  }
  return sha256Hex(Buffer.concat(chunks)).slice(0, 8);
}

export const BUILD_VERSION = buildFingerprint();
