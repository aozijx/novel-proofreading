// build 命令入口：解析参数并逐书调用构建编排
import { join } from "node:path";
import { readJsonFile } from "../io/json.ts";
import { CONFIG } from "../common/config.ts";
import { expectPositionals, optionFlag, optionString, parseArgs, UsageError } from "../ops/args.ts";
import { discoverBooks, displayPath, outputDir, resolveBook } from "../common/paths.ts";
import { buildBook } from "../build/assemble.ts";
import { pruneStaleBooks, writeBooksIndex } from "../build/catalog.ts";
import type { BookConfig } from "../../../contracts/index.ts";

const USAGE = "用法：node src/engine/cli/main.ts build [书目目录名或 slug] [-o/--out <目录>] [--only-with-events] [--changed | --chapter <章ID>[,<章ID>...]]";

export async function main(argv: string[] = []): Promise<number> {
  const parsed = parseArgs(argv, [
    { name: "out", flags: ["-o", "--out"], takesValue: true, defaultValue: CONFIG.paths.out },
    { name: "only-with-events", flags: ["--only-with-events"] },
    { name: "changed", flags: ["--changed"] },
    { name: "chapter", flags: ["--chapter"], takesValue: true },
  ]);
  if (parsed.help) {
    console.log(USAGE);
    return 0;
  }
  const [book] = expectPositionals(parsed, 0, 1, USAGE);
  console.log("== 数据构建 ==");
  const onlyWithEvents = optionFlag(parsed, "only-with-events");
  const changedFlag = optionFlag(parsed, "changed");
  const chapterArg = optionString(parsed, "chapter");
  if (changedFlag && chapterArg !== "") {
    throw new UsageError("--changed 与 --chapter 不能同时使用");
  }
  const changedChapters = chapterArg === ""
    ? undefined
    : chapterArg.split(",").map((item) => item.trim()).filter((item) => item.length > 0);
  if (changedChapters !== undefined) {
    if (changedChapters.length === 0) throw new UsageError("--chapter 需要章节 ID");
    if (book === undefined) throw new UsageError("--chapter 需要指定一本书目");
  }
  const targets = book ? [resolveBook(book)] : discoverBooks();
  const outDir = outputDir(optionString(parsed, "out"));
  const dataRoot = join(outDir, "data");
  let removedSlugs: string[] = [];
  if (book === undefined) {
    // 全量构建以仓库里的书为准，清掉已失效的书籍数据目录；单书构建不动其他书
    const allSlugs = new Set(
      discoverBooks().map((bookDir) => readJsonFile<BookConfig>(join(bookDir, "book.json")).slug),
    );
    removedSlugs = pruneStaleBooks(dataRoot, allSlugs);
  }
  for (const bookDir of targets) {
    await buildBook(bookDir, {
      onlyWithEvents,
      outDir,
      ...(changedChapters !== undefined ? { changedChapters } : {}),
      ...(changedFlag ? { incremental: true } : {}),
    });
  }
  writeBooksIndex(outDir);
  let detail = `构建 ${targets.length} 本`;
  if (removedSlugs.length > 0) {
    detail += `，清理失效目录 ${removedSlugs.length} 个（${removedSlugs.join("、")}）`;
  }
  console.log(`[完成] ${displayPath(dataRoot)}：${detail}`);
  return 0;
}
