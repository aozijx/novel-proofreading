// 仓库自检：换行（CRLF）与编码（UTF-8、BOM）；与 engine/check/hygiene.py 对齐
// 规则：*.txt / *.csv / *.md / *.json / *.py / *.ps1 一律 LF；
//       *.txt / *.md / *.json / *.py 一律 UTF-8 无 BOM；*.csv 允许 UTF-8 但必须带 BOM
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { extname, join, relative } from "node:path";
import { getConfig } from "../shared/config.ts";
import { ROOT } from "../shared/paths.ts";
import { compareCodePoints } from "../text/unicode.ts";

const TEXT_EXT = new Set([".txt", ".csv", ".md", ".json", ".py", ".ps1"]);
const BOM_OK_EXT = new Set([".csv"]);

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
      } else if (entry.isFile()) {
        if (TEXT_EXT.has(extname(entry.name).toLowerCase())) files.push(join(dir, entry.name));
      }
    }
  };
  visit(root);
  return files.sort(compareCodePoints);
}

interface CliArgs {
  path: string;
  fixEol: boolean;
  quiet: boolean;
  help: boolean;
}

function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = { path: ROOT, fixEol: false, quiet: false, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const item = argv[index] as string;
    if (item === "--path") {
      const value = argv[index + 1];
      if (value === undefined) throw new Error("--path 缺少参数");
      args.path = value;
      index += 1;
    } else if (item.startsWith("--path=")) {
      args.path = item.slice("--path=".length);
    } else if (item === "--fix-eol") {
      args.fixEol = true;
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
    console.log("用法：node src/engine/cli/main.ts check hygiene [--path <目录>] [--fix-eol] [--quiet]");
    return 0;
  }
  const skip = skipDirs();
  const crlf: string[] = [];
  const bomBad: string[] = [];
  const bomMissing: string[] = [];
  const notUtf8: Array<[string, string]> = [];
  const fixed: string[] = [];
  let total = 0;
  for (const path of walk(args.path, skip)) {
    total += 1;
    let raw = readFileSync(path);
    const rel = relative(args.path, path);
    const ext = extname(path).toLowerCase();

    if (raw.includes("\r")) {
      crlf.push(rel);
      if (args.fixEol) {
        const text = raw.toString("latin1").replaceAll("\r\n", "\n").replaceAll("\r", "\n");
        const data = Buffer.from(text, "latin1");
        writeFileSync(path, data);
        raw = data;
        fixed.push(rel);
      }
    }

    const hasBom = raw.length >= 3 && raw[0] === 0xef && raw[1] === 0xbb && raw[2] === 0xbf;
    if (hasBom && !BOM_OK_EXT.has(ext)) bomBad.push(rel);
    if (BOM_OK_EXT.has(ext) && !hasBom) bomMissing.push(rel);

    const body = hasBom ? raw.subarray(3) : raw;
    const error = decodeError(body);
    if (error !== null) notUtf8.push([rel, error]);
  }

  let bad = 0;
  const fixedSet = new Set(fixed);
  bad += show("CRLF 换行", crlf.filter((row) => !fixedSet.has(row)), (row) => `${row}  ← 应为 LF`);
  bad += show("带 BOM（不该带）", bomBad, (row) => row);
  bad += show("缺 BOM（csv 应带）", bomMissing, (row) => row);
  bad += show("非 UTF-8", notUtf8, ([rel, detail]) => `${rel}  ${detail}`);

  if (fixed.length > 0) {
    console.log(`\n已把 ${fixed.length} 个文件的 CRLF 改成 LF，请用 git diff 复核：`);
    for (const row of fixed) console.log(`  ${row}`);
  }
  if (!args.quiet) {
    console.log(`\n扫描 ${total} 个文本文件：${bad === 0 ? "干净" : `${bad} 项待处理`}`);
  }
  return bad === 0 ? 0 : 1;
}
