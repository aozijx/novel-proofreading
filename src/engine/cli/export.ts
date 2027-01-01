// export 命令入口：按需导出某本书的待复核问题清单，不再随构建落盘
import { composeBook } from "../build/assemble.ts";
import { writeCsv } from "../io/csv.ts";
import { resolveBook } from "../common/paths.ts";
import { expectPositionals, optionString, parseArgs } from "../ops/args.ts";

const USAGE = "用法：node src/engine/cli/main.ts export <book> [-o/--out <CSV 文件>]";

const EXPORT_FIELDS = ["eid", "章节", "问题", "说明"] as const;

type ExportRecord = Readonly<Record<(typeof EXPORT_FIELDS)[number], string>>;

export function main(argv: string[] = []): number {
  const parsed = parseArgs(argv, [{ name: "out", flags: ["-o", "--out"], takesValue: true }]);
  if (parsed.help) {
    console.log(USAGE);
    return 0;
  }
  const [bookArg] = expectPositionals(parsed, 1, 1, USAGE) as [string];
  const out = optionString(parsed, "out");
  const model = composeBook(resolveBook(bookArg));
  const rows: readonly ExportRecord[] = model.issues;
  console.log(`[待复核] ${model.book.title}：${rows.length} 条`);
  if (out) {
    writeCsv(out, EXPORT_FIELDS, rows);
    console.log(`[导出] ${out}`);
  }
  return 0;
}
