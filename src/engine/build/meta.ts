// 构建版本：数据构建入口可达模块的指纹（从 build/assemble.ts 沿相对导入遍历，含 contracts；再计入 src/engine 下全部 JSON 与 contracts/category_map.json）
// 只覆盖参与数据构建的代码与配置：修改 CLI 入口、交互命令或校验工具不会改变 build_version
// 按仓库相对路径排序后逐文件计入内容哈希；任一输入变化都会改变 build_version
import { readdirSync, readFileSync } from "node:fs";
import { dirname, extname, join, relative, resolve } from "node:path";
import { sha256Hex } from "../io/hash.ts";
import { toPosixPath } from "../io/fs.ts";
import { ROOT } from "../common/paths.ts";
import { compareCodePoints } from "../text/unicode.ts";

const ENGINE_ROOT = join(ROOT, "src", "engine");
const BUILD_ENTRY = join(ENGINE_ROOT, "build", "assemble.ts");
const CONTRACTS_VOCABULARY = join(ROOT, "contracts", "category_map.json");
const IMPORT_SPECIFIER = /(?:from\s+|import\s+)["'](\.\.?\/[^"']+\.ts)["']/g;

function collectModules(entry: string, contents?: Map<string, Buffer>): Set<string> {
  const modules = new Set<string>();
  const pending = [entry];
  while (pending.length > 0) {
    const file = pending.pop() as string;
    if (modules.has(file)) continue;
    modules.add(file);
    const bytes = readFileSync(file);
    contents?.set(file, bytes);
    for (const match of bytes.toString("utf8").matchAll(IMPORT_SPECIFIER)) {
      pending.push(resolve(dirname(file), match[1] as string));
    }
  }
  return modules;
}

function listJson(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...listJson(full));
    else if (entry.isFile() && extname(entry.name) === ".json") files.push(full);
  }
  return files;
}

export function fingerprintInputs(contents?: Map<string, Buffer>): string[] {
  return [...new Set([...collectModules(BUILD_ENTRY, contents), ...listJson(ENGINE_ROOT), CONTRACTS_VOCABULARY])].toSorted((left, right) =>
    compareCodePoints(toPosixPath(relative(ROOT, left)), toPosixPath(relative(ROOT, right))),
  );
}

// 进程内代码与配置不变，指纹算一次就够；每次校验重走去目录 / 读文件在慢盘上是秒级开销
let cachedFingerprint: string | null = null;

export function buildFingerprint(): string {
  if (cachedFingerprint !== null) return cachedFingerprint;
  // 模块遍历时已读过源码，算哈希直接复用，不再把可达模块重读一遍
  const contents = new Map<string, Buffer>();
  const inputs = fingerprintInputs(contents);
  const chunks: Buffer[] = [];
  for (const path of inputs) {
    chunks.push(Buffer.from(toPosixPath(relative(ROOT, path)), "utf8"));
    chunks.push(Buffer.from([0]));
    chunks.push(contents.get(path) ?? readFileSync(path));
    chunks.push(Buffer.from([0]));
  }
  cachedFingerprint = sha256Hex(Buffer.concat(chunks)).slice(0, 8);
  return cachedFingerprint;
}

export const BUILD_VERSION = buildFingerprint();
