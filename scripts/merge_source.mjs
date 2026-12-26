#!/usr/bin/env node
// 把某一来源目录下的逐章 txt 按 index.csv 的「序号」顺序合并成一份全文
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { parseCsv } from "../src/engine/io/csv.ts";
import { compareCodePoints } from "../src/engine/text/unicode.ts";

const USAGE = `用法：node scripts/merge_source.mjs <来源目录> [-o <输出文件>] [--all]

  -o, --out <路径>   输出路径，默认 <来源目录>/merged.txt
  --all              目录带「免费」列时也合非免费章`;

const numberFormat = new Intl.NumberFormat("en-US");

function chapterFilesIn(dir) {
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".txt") && !entry.name.startsWith("_"))
    .map((entry) => join(dir, entry.name))
    .toSorted(compareCodePoints);
}

function listChapterFiles(src) {
  let files = chapterFilesIn(src);
  if (files.length === 0) {
    // 章文件收在子目录里（如 章原文/）时向下找一层
    for (const entry of readdirSync(src, { withFileTypes: true }).toSorted((left, right) => compareCodePoints(left.name, right.name))) {
      if (!entry.isDirectory()) continue;
      files.push(...chapterFilesIn(join(src, entry.name)));
    }
    files = files.toSorted(compareCodePoints);
  }
  return files;
}

function chapterFile(seq, files) {
  const prefix = `${String(seq).padStart(3, "0")}_`;
  return files.find((path) => basename(path).startsWith(prefix)) ?? null;
}

function readChapter(path) {
  const text = readFileSync(path, "utf8").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  return text.replace(/^\n+/, "").replace(/\n+$/, "");
}

function build(src, keepAll) {
  const files = listChapterFiles(src);
  const catalog = join(src, "index.csv");
  const parts = [];
  const missing = [];

  if (!existsSync(catalog)) {
    for (const path of files) parts.push(readChapter(path));
    console.error(`未找到 index.csv，按文件名顺序合并 ${parts.length} 章`);
  } else {
    const records = parseCsv(readFileSync(catalog, "utf8")).filter((record) => record.length > 0);
    const header = records[0] ?? [];
    const column = (name) => header.indexOf(name);
    const freeIndex = column("免费");
    const seqIndex = column("序号");
    const nameIndex = column("章名");
    for (const row of records.slice(1)) {
      if (freeIndex >= 0 && !keepAll && (row[freeIndex] ?? "").trim() !== "1") continue;
      const rawSeq = seqIndex >= 0 ? (row[seqIndex] ?? "").trim() : "";
      if (!/^[+-]?\d+$/.test(rawSeq)) continue;
      const seq = Number.parseInt(rawSeq, 10);
      const path = chapterFile(seq, files);
      if (!path) {
        missing.push(`${seq}\t${nameIndex >= 0 ? row[nameIndex] ?? "" : ""}`);
        continue;
      }
      parts.push(readChapter(path));
    }
    if (missing.length > 0) {
      console.error("警告：以下目录条目没有对应章文件，已跳过");
      for (const line of missing) console.error(`  ${line}`);
    }
  }

  // 与抓取落盘一致：文件以两个空行起头，章间空两行，末尾一个换行
  return `\n\n${parts.join("\n\n\n")}\n`;
}

function main(argv) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        out: { type: "string", short: "o" },
        all: { type: "boolean" },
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
  const sourceArg = parsed.positionals[0];
  if (!sourceArg || parsed.positionals.length > 1) {
    console.error(USAGE);
    return 2;
  }
  const src = resolve(sourceArg);
  if (!existsSync(src) || !statSync(src).isDirectory()) {
    console.error(`不是目录：${sourceArg}`);
    return 1;
  }
  const out = parsed.values.out ?? join(src, "merged.txt");
  const text = build(src, Boolean(parsed.values.all));
  writeFileSync(out, text, "utf8");
  let han = 0;
  for (const char of text) {
    const code = char.codePointAt(0);
    if (code >= 0x4e00 && code <= 0x9fff) han += 1;
  }
  console.log(`已写出 ${out}：${numberFormat.format(Array.from(text).length)} 字符、${numberFormat.format(han)} 汉字`);
  return 0;
}

process.exitCode = main(process.argv.slice(2));
