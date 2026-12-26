// 构建版本：工具指纹，覆盖 src/engine 下全部 TS 源码与 JSON 数据（Schema、分类词表等配置）
// 按仓库相对路径排序后逐文件计入内容哈希；任一输入变化都会改变 build_version
import { readdirSync, readFileSync } from "node:fs";
import { extname, join, relative } from "node:path";
import { sha256Hex } from "../io/hash.ts";
import { toPosixPath } from "../io/fs.ts";
import { ROOT } from "../shared/paths.ts";
import { compareCodePoints } from "../text/unicode.ts";

const INPUT_EXTENSIONS = new Set([".ts", ".json"]);

function listInputs(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...listInputs(full));
    else if (entry.isFile() && INPUT_EXTENSIONS.has(extname(entry.name))) files.push(full);
  }
  return files;
}

export function buildFingerprint(): string {
  const inputs = listInputs(join(ROOT, "src", "engine")).toSorted((left, right) =>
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
