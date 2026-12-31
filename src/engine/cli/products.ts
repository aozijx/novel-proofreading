// check products 命令入口：解析参数并逐书输出产物校验结果
import { basename, join } from "node:path";
import { readJsonFile } from "../io/json.ts";
import { CONFIG } from "../common/config.ts";
import { expectPositionals, optionString, parseArgs } from "../ops/args.ts";
import { discoverBooks, outputDir, resolveBook } from "../common/paths.ts";
import { validateBook } from "../validate/products.ts";

const USAGE = "用法：node src/engine/cli/main.ts check products [书目目录名或 slug] [-o/--out <目录>]";

export async function main(argv: string[] = []): Promise<number> {
  const parsed = parseArgs(argv, [
    { name: "out", flags: ["-o", "--out"], takesValue: true, defaultValue: CONFIG.paths.out },
  ]);
  if (parsed.help) {
    console.log(USAGE);
    return 0;
  }
  const [book] = expectPositionals(parsed, 0, 1, USAGE);
  const books = book ? [resolveBook(book)] : discoverBooks();
  const dataRoot = join(outputDir(optionString(parsed, "out")), "data");
  let failed = false;
  for (const bookDir of books) {
    const slug = readJsonFile<{ slug: string }>(join(bookDir, "book.json")).slug;
    const { errors, warnings, expected, metrics } = await validateBook(bookDir, join(dataRoot, slug));
    const name = basename(bookDir);
    if (errors.length > 0) {
      failed = true;
      console.log(`[失败] ${name}：${errors.length} 项`);
      for (const error of errors.slice(0, 100)) console.log(`  ${error}`);
      if (errors.length > 100) console.log(`  ……另有 ${errors.length - 100} 项`);
    } else {
      console.log(
        `[通过] ${name}：` + Object.entries(expected).map(([key, value]) => `${key}=${value}`).join("，"),
      );
    }
    console.log(
      `[统计] ${name}：index.json ${Math.round(metrics.index_bytes / 1024)} KB（gzip ${Math.round(metrics.index_gzip_bytes / 1024)} KB），${metrics.chapters} 章，约 ${metrics.bytes_per_chapter} B/章`,
    );
    for (const warning of warnings) console.log(`[告警] ${name}：${warning}`);
  }
  return failed ? 1 : 0;
}
