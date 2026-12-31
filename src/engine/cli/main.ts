#!/usr/bin/env node
// 引擎统一入口：构建、校验与面向人的校对操作
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { expectPositionals, optionString, parseArgs, UsageError } from "../ops/args.ts";

const COMMANDS = {
  build: "构建：三表 + 正文 → <out>/data 分片",
  check: "校验：pre / post / all，或单跑 tables / products / hygiene",
  locate: "按事件自带的章/段/区间取正文，核对锚点",
  review: "句级复核：整句摊开，与参照本对应句并排",
  scan: "扫描对照：对 OCR 文本回填 reference_status",
  trim: "收敛核对：列出被词切断的改动区间",
  event: "铸事件 ID / 加一条事件 / 整表重铸",
  "import-patch": "导入补丁：<文件> [--write]",
} as const satisfies Record<string, string>;

const USAGE = `用法：node src/engine/cli/main.ts <命令> [...参数]

  build    构建：三表 + 正文 → <out>/data 分片
  check    校验：pre / post / all，或单跑 tables / products / hygiene
  locate   按事件自带的章/段/区间取正文，核对锚点
  review   句级复核：整句摊开，与参照本对应句并排
  scan     扫描对照：对 OCR 文本回填 reference_status
  trim     收敛核对：列出被词切断的改动区间
  event    铸事件 ID / 加一条事件 / 整表重铸
  import-patch  导入补丁：<文件> [--write]`;

const CHECK_USAGE = "用法：node src/engine/cli/main.ts check <pre|post|all|tables|products|hygiene> [--out <目录>]";

async function runCheck(stage: string, rest: string[]): Promise<number> {
  // 子命令按需加载：只跑表格检查或定位某条事件时，不必把构建、Ajv、Sharp 都载入内存
  if (stage === "tables") return (await import("../ledger/tables.ts")).main(rest);
  if (stage === "products") return await (await import("./products.ts")).main(rest);
  if (stage === "hygiene") return (await import("../validate/hygiene.ts")).main(rest);
  if (stage === "pre" || stage === "post" || stage === "all") {
    const parsed = parseArgs(rest, [{ name: "out", flags: ["-o", "--out"], takesValue: true }]);
    if (parsed.help) {
      console.log(CHECK_USAGE);
      return 0;
    }
    expectPositionals(parsed, 0, 0, CHECK_USAGE);
    const out = optionString(parsed, "out");
    const outArgs = out ? ["--out", out] : [];
    const steps: Array<[string, number]> = [];
    if (stage !== "post") {
      const tables = await import("../ledger/tables.ts");
      const hygiene = await import("../validate/hygiene.ts");
      console.log("== 构建前：三表自身 ==");
      steps.push(["tables", tables.main([])]);
      console.log("== 构建前：正文编码 ==");
      steps.push(["hygiene", hygiene.main([])]);
    }
    if (stage !== "pre") {
      const products = await import("./products.ts");
      console.log("== 构建后：产物校验 ==");
      steps.push(["products", await products.main(outArgs)]);
    }
    const failed = steps.filter(([, code]) => code !== 0).map(([name]) => name);
    if (failed.length > 0) {
      console.log(`[失败] ${failed.join("、")}`);
      return 1;
    }
    console.log("[通过] 全部检查");
    return 0;
  }
  console.log(`未知的检查阶段：${stage}（可用 tables / products / hygiene / pre / post / all）`);
  return 2;
}

export async function main(argv: string[] = process.argv.slice(2)): Promise<number> {
  if (argv.length === 0 || argv[0] === "-h" || argv[0] === "--help") {
    console.log(argv.length === 0 ? `${USAGE}\n` : `${USAGE}`);
    return argv.length === 0 ? 2 : 0;
  }
  const name = argv[0] as string;
  const rest = argv.slice(1);
  if (!Object.hasOwn(COMMANDS, name)) {
    console.log(`未知命令：${name}\n可用：${Object.keys(COMMANDS).join("、")}`);
    return 2;
  }
  if (name === "check") {
    if (rest.length === 0 || rest[0] === "-h" || rest[0] === "--help") {
      console.log(CHECK_USAGE);
      return rest.length === 0 ? 2 : 0;
    }
    return await runCheck(rest[0] as string, rest.slice(1));
  }
  if (name === "build") return await (await import("./build.ts")).main(rest);
  if (name === "import-patch") return await (await import("./import-patch.ts")).main(rest);
  if (name === "locate") return (await import("../ops/locate.ts")).main(rest);
  if (name === "review") return (await import("../ops/review.ts")).main(rest);
  if (name === "scan") return (await import("../ops/scan.ts")).main(rest);
  if (name === "trim") return (await import("../ops/trim.ts")).main(rest);
  return (await import("../ops/event.ts")).main(rest);
}

const entry = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : "";
if (import.meta.url === entry) {
  main(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error: unknown) => {
      if (error instanceof UsageError) {
        console.error(error.message);
        process.exitCode = error.code;
      } else {
        console.error(error instanceof Error ? error.message : String(error));
        process.exitCode = 1;
      }
    });
}
