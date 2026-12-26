// 正文编码自检：只检查正文文本（*.txt）是否为合法 UTF-8 且不带 BOM
// 换行交给 .gitattributes / .editorconfig，CSV 的 BOM 由 CSV 读写层保证，其他文件格式交给编辑器/Prettier
import { readdirSync, readFileSync } from "node:fs";
import { extname, join, relative } from "node:path";
import { getConfig } from "../shared/config.ts";
import { ROOT } from "../shared/paths.ts";
import { compareCodePoints } from "../text/unicode.ts";

const TEXT_EXT = ".txt";

function skipDirs(): Set<string> {
  const configured = getConfig("hygiene.skip_dirs") as string[] | null;
  return new Set(configured ?? []);
}

function walk(root: string, skip: Set<string>): string[] {
  const files: string[] = [];
  const visit = (dir: string): void => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (skip.has(entry.name)) continue;
        visit(join(dir, entry.name));
      } else if (entry.isFile() && extname(entry.name).toLowerCase() === TEXT_EXT) {
        files.push(join(dir, entry.name));
      }
    }
  };
  visit(root);
  return files.toSorted(compareCodePoints);
}

interface CliArgs {
  path: string;
  quiet: boolean;
  help: boolean;
}

function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = { path: ROOT, quiet: false, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const item = argv[index] as string;
    if (item === "--path") {
      const value = argv[index + 1];
      if (value === undefined) throw new Error("--path 缺少参数");
      args.path = value;
      index += 1;
    } else if (item.startsWith("--path=")) {
      args.path = item.slice("--path=".length);
    } else if (item === "--quiet") {
      args.quiet = true;
    } else if (item === "-h" || item === "--help") {
      args.help = true;
    } else {
      throw new Error(`未知参数：${item}`);
    }
  }
  return args;
}

// 返回第一个非法 UTF-8 字节的下标；全部合法返回 null
function findInvalidUtf8(body: Buffer): number | null {
  let index = 0;
  const length = body.length;
  while (index < length) {
    const byte = body[index] as number;
    if (byte < 0x80) {
      index += 1;
      continue;
    }
    let need: number;
    let code: number;
    if (byte >= 0xc2 && byte <= 0xdf) {
      need = 1;
      code = byte & 0x1f;
    } else if (byte >= 0xe0 && byte <= 0xef) {
      need = 2;
      code = byte & 0x0f;
    } else if (byte >= 0xf0 && byte <= 0xf4) {
      need = 3;
      code = byte & 0x07;
    } else {
      return index;
    }
    if (index + need >= length) return index;
    for (let offset = 1; offset <= need; offset += 1) {
      const continuation = body[index + offset] as number;
      if ((continuation & 0xc0) !== 0x80) return index + offset;
      code = (code << 6) | (continuation & 0x3f);
    }
    const minimum = need === 1 ? 0x80 : need === 2 ? 0x800 : 0x10000;
    if (code < minimum || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return index;
    index += need + 1;
  }
  return null;
}

function decodeError(body: Buffer): string | null {
  const position = findInvalidUtf8(body);
  if (position === null) return null;
  const byte = body[position] as number;
  return `'utf-8' codec can't decode byte 0x${byte.toString(16).padStart(2, "0")} in position ${position}: invalid start byte`;
}

function show<T>(title: string, rows: T[], format: (row: T) => string): number {
  if (rows.length === 0) return 0;
  console.log(`\n${title}（${rows.length}）`);
  for (const row of rows) console.log(`  ${format(row)}`);
  return rows.length;
}

export function main(argv: string[] = []): number {
  const args = parseArgs(argv);
  if (args.help) {
    console.log("用法：node src/engine/cli/main.ts check hygiene [--path <目录>] [--quiet]");
    return 0;
  }
  const skip = skipDirs();
  const bomBad: string[] = [];
  const notUtf8: Array<[string, string]> = [];
  let total = 0;
  for (const path of walk(args.path, skip)) {
    total += 1;
    const raw = readFileSync(path);
    const rel = relative(args.path, path);
    const hasBom = raw.length >= 3 && raw[0] === 0xef && raw[1] === 0xbb && raw[2] === 0xbf;
    if (hasBom) bomBad.push(rel);
    const error = decodeError(hasBom ? raw.subarray(3) : raw);
    if (error !== null) notUtf8.push([rel, error]);
  }

  let bad = 0;
  bad += show("带 BOM（正文不应带）", bomBad, (row) => row);
  bad += show("非 UTF-8", notUtf8, ([rel, detail]) => `${rel}  ${detail}`);
  if (!args.quiet) {
    console.log(`\n扫描 ${total} 个正文文本文件：${bad === 0 ? "干净" : `${bad} 项待处理`}`);
  }
  return bad === 0 ? 0 : 1;
}
