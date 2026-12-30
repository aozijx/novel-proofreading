#!/usr/bin/env node
// 把 GBK/GB18030 的 txt 转成 UTF-8 副本，并在转换后核对字数
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { extname, resolve } from "node:path";
import { parseArgs } from "node:util";

const USAGE = `用法：node scripts/gbk_to_utf8.mjs <源文件> [-o <输出文件>] [--force] [--encoding gb18030|gbk|big5]

  -o, --out <路径>   输出路径，默认 <原名>_utf8.txt
  --force            输出已存在时覆盖
  --encoding 编码    非 UTF-8 时显式指定原编码（gb18030 / gbk / big5）；不指定则拒绝自动猜`;

const numberFormat = new Intl.NumberFormat("en-US");

function hanCount(text) {
  let count = 0;
  for (const char of text) {
    const code = char.codePointAt(0);
    if (code >= 0x4e00 && code <= 0x9fff) count += 1;
  }
  return count;
}

const ENCODINGS = new Set(["gb18030", "gbk", "big5"]);

function decode(raw, requested) {
  const hasBom = raw.length >= 3 && raw[0] === 0xef && raw[1] === 0xbb && raw[2] === 0xbf;
  if (requested !== undefined) {
    if (!ENCODINGS.has(requested)) {
      throw new Error(`--encoding 只支持 ${[...ENCODINGS].join(" / ")}，收到：${requested}`);
    }
    return { text: new TextDecoder(requested, { fatal: true }).decode(raw), encoding: requested };
  }
  const attempts = hasBom ? [["utf-8-sig", "utf-8"]] : [["utf-8", "utf-8"]];
  for (const [label, encoding] of attempts) {
    try {
      return { text: new TextDecoder(encoding, { fatal: true }).decode(raw), encoding: label };
    } catch {
      // 继续尝试下一种编码
    }
  }
  throw new Error("不是有效的 UTF-8；请用 --encoding 显式指定 gb18030 / gbk / big5（不会自动猜 Big5，避免静默乱码）");
}

function main(argv) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        out: { type: "string", short: "o" },
        force: { type: "boolean" },
        encoding: { type: "string" },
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
  const out = parsed.values.out ?? `${src.slice(0, src.length - extname(src).length)}_utf8.txt`;
  if (resolve(out) === resolve(src)) {
    console.error("输出不能与原文件同名，请换个路径");
    return 1;
  }
  if (existsSync(out) && !parsed.values.force) {
    console.error(`${out} 已存在，加 --force 才覆盖`);
    return 1;
  }
  if (!existsSync(src)) {
    console.error(`找不到 ${src}`);
    return 1;
  }

  const raw = readFileSync(src);
  let decoded;
  try {
    decoded = decode(raw, parsed.values.encoding);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
  const { text: srcText, encoding } = decoded;
  const text = srcText.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  writeFileSync(out, text, "utf8");

  // 读回写出的文件核对：行尾归一后字数、行数应完全一致
  const written = readFileSync(out, "utf8");
  const countOf = (value) => [hanCount(value), Array.from(value).length, value.split("\n").length - 1];
  const before = countOf(text);
  const after = countOf(written);
  const ok = before.every((value, index) => value === after[index]);
  console.log(`源编码 ${encoding} → UTF-8，写出 ${out}`);
  console.log(`汉字 ${numberFormat.format(before[0])} / 字符 ${numberFormat.format(before[1])} / 行 ${numberFormat.format(before[2])}`);
  console.log(`转后 汉字 ${numberFormat.format(after[0])} / 字符 ${numberFormat.format(after[1])} / 行 ${numberFormat.format(after[2])}`);
  if (!ok) {
    console.error("字数对不上，转换有问题，勿入库");
    return 1;
  }
  console.log("读回三项一致；编码是否正确需人工抽查，入库前记得跑 npm run check");
  return 0;
}

process.exitCode = main(process.argv.slice(2));
