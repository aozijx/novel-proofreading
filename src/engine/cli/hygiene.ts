// check hygiene 命令入口：扫描正文文本并输出编码问题
import { CONFIG } from "../common/config.ts";
import { ROOT } from "../common/paths.ts";
import { expectPositionals, optionFlag, optionString, parseArgs } from "../ops/args.ts";
import { scanTextFiles } from "../validate/hygiene.ts";

const USAGE = "用法：node src/engine/cli/main.ts check hygiene [--path <目录>] [--quiet]";

interface CliArgs {
  path: string;
  quiet: boolean;
}

function show<T>(title: string, rows: T[], format: (row: T) => string): number {
  if (rows.length === 0) return 0;
  console.log(`\n${title}（${rows.length}）`);
  for (const row of rows) console.log(`  ${format(row)}`);
  return rows.length;
}

export function main(argv: string[] = []): number {
  const parsed = parseArgs(argv, [
    { name: "path", flags: ["--path"], takesValue: true, defaultValue: ROOT },
    { name: "quiet", flags: ["--quiet"] },
  ]);
  if (parsed.help) {
    console.log(USAGE);
    return 0;
  }
  expectPositionals(parsed, 0, 0, USAGE);
  const args: CliArgs = { path: optionString(parsed, "path", ROOT), quiet: optionFlag(parsed, "quiet") };
  const { total, bomBad, notUtf8 } = scanTextFiles(args.path, new Set(CONFIG.hygiene.skip_dirs));
  let bad = 0;
  bad += show("带 BOM（正文不应带）", bomBad, (row) => row);
  bad += show("非 UTF-8", notUtf8, ([rel, detail]) => `${rel}  ${detail}`);
  if (!args.quiet) {
    console.log(`\n扫描 ${total} 个正文文本文件：${bad === 0 ? "干净" : `${bad} 项待处理`}`);
  }
  return bad === 0 ? 0 : 1;
}
