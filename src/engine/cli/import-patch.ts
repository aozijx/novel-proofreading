// import-patch 命令入口：导入补丁文件（默认干跑，--write 落盘）
import { readFileSync } from "node:fs";
import { importPatchEntry, currentContentVersion, parsePatchFile } from "../write/patch.ts";
import { CONFIG } from "../common/config.ts";
import { outputDir, resolveBook } from "../common/paths.ts";
import { expectPositionals, optionFlag, optionString, parseArgs } from "../ops/args.ts";
import type { PatchEntry } from "../../../contracts/write.ts";

const USAGE = "用法：node src/engine/cli/main.ts import-patch <补丁文件> [--write] [-o/--out <目录>]";

export async function main(argv: string[] = []): Promise<number> {
  const parsed = parseArgs(argv, [
    { name: "write", flags: ["--write"] },
    { name: "out", flags: ["-o", "--out"], takesValue: true, defaultValue: CONFIG.paths.out },
  ]);
  if (parsed.help) {
    console.log(USAGE);
    return 0;
  }
  const [file] = expectPositionals(parsed, 1, 1, USAGE);
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file as string, "utf8"));
  } catch (error) {
    console.log(`[失败] 读取补丁文件失败：${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
  let patches: PatchEntry[];
  try {
    patches = parsePatchFile(raw);
  } catch (error) {
    console.log(`[失败] ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
  const write = optionFlag(parsed, "write");
  const outDir = outputDir(optionString(parsed, "out"));
  // 同一批补丁来自同一内容版本：第一条落盘后 content_version 会变，后续补丁仍按批次起始版本校验
  const versions = new Map<string, string>();
  let failed = false;
  for (const patch of patches) {
    try {
      const bookDir = resolveBook(patch.kind === "delete-event" ? patch.book : patch.base.book);
      let baseVersion = versions.get(bookDir);
      if (baseVersion === undefined) {
        const version = currentContentVersion(outDir, patch.kind === "delete-event" ? patch.book : patch.base.book);
        if (version !== null) {
          versions.set(bookDir, version);
          baseVersion = version;
        }
      }
      const result = await importPatchEntry(bookDir, patch, {
        write,
        outDir,
        ...(baseVersion !== undefined ? { baseContentVersion: baseVersion } : {}),
      });
      if ("restoredText" in result) {
        console.log(
          write
            ? `[已删除] ${patch.id}：event=${result.eventId}，${result.restoredText ? "正文已改回原文" : "正文未改动"}，dataVersion=${result.dataVersion}`
            : `[干跑] ${patch.id}：删除校验通过（${result.restorePlanned ? "正文会改回原文" : "只删记录"}）；加 --write 落盘`,
        );
        continue;
      }
      console.log(
        write
          ? `[已导入] ${patch.id}：event=${result.eventId}，dataVersion=${result.dataVersion}`
          : `[干跑] ${patch.id}：结构、正文与版本校验通过；加 --write 落盘`,
      );
    } catch (error) {
      failed = true;
      console.log(`[失败] ${patch.id}：${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return failed ? 1 : 0;
}
