#!/usr/bin/env node
// 给阅读器导出 CRLF 副本：源文件不动，副本名带 _CRLF 后缀且不入库
import { existsSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { extname, resolve } from "node:path";
import { parseArgs } from "node:util";

const USAGE = `用法：node scripts/export_crlf.mjs <源文件> [-o <输出文件>] [--force]

  -o, --out <路径>   输出路径，默认 <原名>_CRLF.txt
  --force            输出已存在时覆盖`;

const numberFormat = new Intl.NumberFormat("en-US");

function main(argv) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        out: { type: "string", short: "o" },
        force: { type: "boolean" },
        help: { type: "boolean", short: "h" },
      },
    });
  } catch (error) {
    console.error(`${error instanceof Error ? error.message : String(error)}\n${USAGE}`);
    return 2;
  }
  if (parsed.values.help) {
    console.log(USAGE);
    return 0;
  }
  const src = parsed.positionals[0];
  if (!src || parsed.positionals.length > 1) {
    console.error(USAGE);
    return 2;
  }
  if (!existsSync(src)) {
    console.error(`找不到 ${src}`);
    return 1;
  }
  const out = parsed.values.out ?? `${src.slice(0, src.length - extname(src).length)}_CRLF.txt`;
  const srcReal = realpathSync(src);
  let outReal = resolve(out);
  try {
    outReal = realpathSync(out);
  } catch {
    // 输出尚不存在
  }
  let sameFile = resolve(src) === resolve(out) || srcReal === outReal;
  if (!sameFile && existsSync(out)) {
    const srcStat = statSync(src);
    const outStat = statSync(out);
    sameFile = srcStat.dev === outStat.dev && srcStat.ino !== 0 && srcStat.ino === outStat.ino;
  }
  if (sameFile) {
    console.error("输出不能与原文件相同，源文件必须保持不动");
    return 1;
  }
  if (existsSync(out) && !parsed.values.force) {
    console.error(`${out} 已存在，加 --force 才覆盖`);
    return 1;
  }
  const raw = readFileSync(src);
  // 按 latin1 逐字节处理，避免非 UTF-8 内容被替换字符破坏
  const text = raw.toString("latin1").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const crlf = text.replace(/\n/g, "\r\n");
  const output = Buffer.from(crlf, "latin1");
  writeFileSync(out, output);
  console.log(`已写出 ${out}`);
  const lines = crlf.split("\r\n").length - 1;
  console.log(`行 ${numberFormat.format(lines)} / 字节 ${numberFormat.format(output.length)}（源 ${numberFormat.format(raw.length)}，始终 LF 未改）`);
  return 0;
}

process.exitCode = main(process.argv.slice(2));
