#!/usr/bin/env node
// 抓起点手机版免费章，按目录序号逐章落盘。
// 书的信息只写在 book.json 的 qidian 块里，不散落在命令行；落盘格式与既有批次逐字节一致。
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { compareCodePoints } from "../src/engine/text/unicode.ts";
import {
  expectPositionals,
  optionFlag,
  optionString,
  parseArgs,
  parseFloatOption,
  parseIntOption,
  UsageError,
} from "../src/engine/ops/args.ts";

const REPO = resolve(fileURLToPath(new URL("..", import.meta.url)));
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) "
  + "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.0 Mobile/15E148 Safari/604.1";
const CATALOG = "https://m.qidian.com/book/{book_id}/catalog/";
const CHAPTER = "https://m.qidian.com/chapter/{book_id}/{chapter_id}/";
const CONTEXT_RE = /<script id="vite-plugin-ssr_pageContext" type="application\/json">([\s\S]*?)<\/script>/;

const USAGE = `用法：node scripts/fetch_qidian.mjs <书名|目录名|slug|书号> [落盘目录] [选项]

  --all-books        抓所有配了 qidian 的书
  --all              连 VIP 章一起抓（正文截断，仅调试用）
  --limit N          每本只抓前 N 章，试跑用（默认 0＝不限）
  --delay 秒         每章间隔秒数，覆盖 book.json 配置
  --skip-existing    已存在的章文件跳过不重抓`;

const sleep = (ms) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms));

async function fetchText(url, retries = 3, pause = 1.0) {
  let last = null;
  for (let attempt = 0; attempt < retries; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: {
          "User-Agent": UA,
          "Accept-Language": "zh-CN,zh;q=0.9",
          Referer: "https://m.qidian.com/",
        },
        signal: AbortSignal.timeout(20_000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.text();
    } catch (error) {
      last = error;
      await sleep(pause * (attempt + 1) * 1000);
    }
  }
  throw new Error(`抓取失败：${url}（${last instanceof Error ? last.message : String(last)}）`);
}

export function pageData(html, depth = 3) {
  const matched = CONTEXT_RE.exec(html);
  if (!matched) throw new Error("页面里没有 pageContext，站点结构可能变了");
  let node = JSON.parse(matched[1]).pageContext;
  for (let step = 0; step < depth; step += 1) {
    node = node.pageProps || node;
    node = node.pageData || node;
  }
  return node;
}

export function cleanName(name) {
  return name.replace(/[\\/:*?"<>|\s]+/g, "_").replace(/^_+|_+$/g, "") || "无题";
}

// 把 <p>　　xxx<p>　　yyy 拆成段：去标签、去首尾空白，再统一补两个全角空格。
// 起点个别段落段首多一个半角空格，属落盘噪声，一概抹平；文字、标点一字不动。
export function paragraphs(content) {
  return content
    .split("<p>")
    .map((piece) => piece.replace(/<[^>]+>/g, "").trim())
    .filter((piece) => piece !== "")
    .map((piece) => `\u3000\u3000${piece}`);
}

export function bookIdOf(value) {
  const matched = /(\d{6,})/.exec(String(value));
  if (!matched) throw new Error(`认不出起点书号：${value}（写书号或书籍链接都行）`);
  return Number.parseInt(matched[1], 10);
}

export function formatTimestamp(date = new Date()) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} `
    + `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function loadBooks() {
  const books = [];
  const names = readdirSync(REPO, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .toSorted(compareCodePoints);
  for (const name of names) {
    const directory = join(REPO, name);
    const configPath = join(directory, "book.json");
    if (!existsSync(configPath)) continue;
    const config = JSON.parse(readFileSync(configPath, "utf8"));
    if (config.qidian) books.push({ directory, config });
  }
  return books;
}

function resolveBook(name) {
  const books = loadBooks();
  for (const { directory, config } of books) {
    if ([basename(directory), config.title, config.slug].includes(name)) {
      const qidian = config.qidian;
      if (qidian.note) throw new Error(`${config.title}：${qidian.note}`);
      return { directory, config, qidian };
    }
  }
  const known = books.map(({ directory, config }) => config.title || basename(directory)).join("、");
  throw new Error(`没有这本书的 qidian 配置：${name}（已配置：${known || "无"}）`);
}

async function crawl(bookId, out, { freeOnly, limit, delay, skipExisting }) {
  mkdirSync(out, { recursive: true });

  const catalog = pageData(await fetchText(CATALOG.replace("{book_id}", String(bookId))));
  const bookName = catalog.bookName || "";
  const rows = [];
  let chapters = [];
  let order = 0;
  for (const volume of catalog.vs ?? []) {
    for (const chapter of volume.cs ?? []) {
      order += 1;
      rows.push({
        序号: order,
        卷: volume.vN ?? "",
        章名: chapter.cN ?? "",
        章id: chapter.id ?? "",
        免费: chapter.sS ?? 0,
        字数: chapter.cnt ?? 0,
        发布: chapter.uT ?? "",
      });
      if (!freeOnly || chapter.sS === 1) {
        chapters.push({ order, name: chapter.cN ?? "", chapter });
      }
    }
  }

  if (limit) chapters = chapters.slice(0, limit);

  let ok = 0;
  const failed = [];
  for (let index = 0; index < chapters.length; index += 1) {
    const { order: chapterOrder, name, chapter } = chapters[index];
    const target = join(out, `${String(chapterOrder).padStart(3, "0")}_${cleanName(name)}.txt`);
    if (skipExisting && existsSync(target)) {
      ok += 1;
      continue;
    }
    let data;
    try {
      data = pageData(await fetchText(
        CHAPTER.replace("{book_id}", String(bookId)).replace("{chapter_id}", String(chapter.id)),
      ));
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      failed.push({ 序号: chapterOrder, 章名: name, 原因: reason });
      console.error(`[失败] ${String(chapterOrder).padStart(3, "0")} ${name}`);
      continue;
    }
    const body = paragraphs((data.chapterInfo ?? {}).content ?? "");
    if (body.length === 0) {
      failed.push({ 序号: chapterOrder, 章名: name, 原因: "正文为空或需订阅" });
      console.error(`[空]   ${String(chapterOrder).padStart(3, "0")} ${name}`);
      continue;
    }
    writeFileSync(target, `${name}\n\n${body.join("\n")}\n`, "utf8");
    ok += 1;
    console.log(`[${index + 1}/${chapters.length}] ${basename(target)}`);
    await sleep(delay * 1000);
  }

  if (limit) {
    // 试跑别覆盖正式索引：只抓前几章时直接不写 index.csv / manifest.json
    console.log(`试跑模式（--limit ${limit}）：不写 index.csv 与 manifest.json`);
    return;
  }

  const fields = ["序号", "卷", "章名", "章id", "免费", "字数", "发布"];
  const csv = "序号,卷,章名,章id,免费,字数,发布\n"
    + rows.map((row) => fields.map((key) => String(row[key]).replaceAll(",", "，")).join(",")).join("\n")
    + (rows.length > 0 ? "\n" : "");
  writeFileSync(join(out, "index.csv"), `\uFEFF${csv}`, "utf8");

  const summary = {
    书号: bookId,
    书名: bookName,
    目录章数: rows.length,
    标免费: rows.filter((row) => String(row["免费"]) === "1").length,
    成功: ok,
    失败: failed,
    抓取时间: formatTimestamp(),
  };
  writeFileSync(join(out, "manifest.json"), `${JSON.stringify(summary, null, 2)}\n`, "utf8");
  console.log(`完成：${ok} 章成功，${failed.length} 章失败，目录 ${rows.length} 条 → ${out}`);
}

async function main(argv = process.argv.slice(2)) {
  const parsed = parseArgs(argv, [
    { name: "all-books", flags: ["--all-books"] },
    { name: "all", flags: ["--all"] },
    { name: "limit", flags: ["--limit"], takesValue: true, defaultValue: "0" },
    { name: "delay", flags: ["--delay"], takesValue: true },
    { name: "skip-existing", flags: ["--skip-existing"] },
  ]);
  if (parsed.help) {
    console.log(USAGE);
    return 0;
  }
  const positionals = expectPositionals(parsed, 0, 2, USAGE);
  const book = positionals[0] ?? "";
  const outDir = positionals[1] ?? "";
  const allBooks = optionFlag(parsed, "all-books");
  const all = optionFlag(parsed, "all");
  const limit = parseIntOption(optionString(parsed, "limit", "0"), "--limit");
  if (limit < 0) throw new UsageError(`${USAGE}\n--limit 需要非负整数`);
  const delayText = optionString(parsed, "delay");
  const delayOverride = delayText === "" ? null : parseFloatOption(delayText, "--delay");
  if (delayOverride !== null && delayOverride < 0) throw new UsageError(`${USAGE}\n--delay 需要非负数字`);
  const skipExisting = optionFlag(parsed, "skip-existing");

  if (allBooks) {
    const books = loadBooks();
    if (books.length === 0) throw new Error("没有任何 book.json 配了 qidian");
    for (const { directory, config } of books) {
      const qidian = config.qidian;
      if (qidian.note) {
        console.log(`跳过 ${config.title}：${qidian.note}`);
        continue;
      }
      const delay = delayOverride ?? qidian.delay ?? 1.2;
      const out = join(directory, qidian.source_dir ?? "reference/qidian");
      console.log(`== ${config.title} → ${out}`);
      await crawl(bookIdOf(qidian.book_id), out, {
        freeOnly: !all && (qidian.free_only ?? true),
        limit,
        delay,
        skipExisting,
      });
    }
    return 0;
  }

  if (!book) throw new UsageError(`${USAGE}\n给个书名（如 穷鬼的上下两千年）、书号，或 --all-books`);

  if (/^\d+$/.test(book) || book.includes("qidian.com") || book.includes("/")) {
    if (!outDir) throw new UsageError(`${USAGE}\n直接给书号或链接时，还要给落盘目录`);
    await crawl(bookIdOf(book), resolve(outDir), {
      freeOnly: !all,
      limit,
      delay: delayOverride ?? 1.2,
      skipExisting,
    });
    return 0;
  }

  const { directory, config, qidian } = resolveBook(book);
  const delay = delayOverride ?? qidian.delay ?? 1.2;
  await crawl(bookIdOf(qidian.book_id), join(directory, qidian.source_dir ?? "reference/qidian"), {
    freeOnly: !all && (qidian.free_only ?? true),
    limit,
    delay,
    skipExisting,
  });
  return 0;
}

const entry = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : "";
if (import.meta.url === entry) {
  main()
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error) => {
      if (error instanceof UsageError) {
        console.error(error.message);
        process.exitCode = error.code;
      } else {
        console.error(error instanceof Error ? error.message : String(error));
        process.exitCode = 1;
      }
    });
}
