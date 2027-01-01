// check tables 命令入口：报告词表与三表自身校验结果
import { basename } from "node:path";
import { discoverBooks } from "../common/paths.ts";
import { quoteText } from "../common/display.ts";
import { countBySorted } from "../common/counts.ts";
import { checkBook, checkRegistry, loadTables } from "../ledger/tables.ts";
import { expectPositionals, parseArgs } from "../ops/args.ts";

const USAGE = "用法：node src/engine/cli/main.ts check tables";

export function main(argv: string[] = []): number {
  const parsed = parseArgs(argv, []);
  if (parsed.help) {
    console.log(USAGE);
    return 0;
  }
  expectPositionals(parsed, 0, 0, USAGE);
  const registryErrors = checkRegistry();
  if (registryErrors.length > 0) {
    console.log(`[失败] category_map.json：${registryErrors.length} 项`);
    for (const error of registryErrors.slice(0, 30)) console.log(`  - ${error}`);
    return 1;
  }
  let total = 0;
  for (const bookDir of discoverBooks()) {
    const errors = checkBook(bookDir);
    const name = basename(bookDir);
    if (errors.length > 0) {
      total += errors.length;
      console.log(`[失败] ${name}：${errors.length} 项`);
      for (const error of errors.slice(0, 30)) console.log(`  - ${error}`);
      continue;
    }
    const { chapters, events, decisions } = loadTables(bookDir);
    console.log(
      `[通过] ${name}：chapters=${chapters.length}，events=${events.length}，decisions=${decisions.length}，` +
        `by_status=${quoteText(countBySorted(decisions.map((row) => row.status)))}，` +
        `by_execution=${quoteText(countBySorted(decisions.map((row) => row.execution_status)))}`,
    );
  }
  return total > 0 ? 1 : 0;
}
