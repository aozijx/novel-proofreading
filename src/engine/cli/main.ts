#!/usr/bin/env node
// Node 引擎统一入口：构建、校验、单页导出与面向人的校对操作
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import * as assemble from "../build/assemble.ts";
import * as singlePage from "../build/singlePage.ts";
import * as tables from "../ledger/tables.ts";
import * as products from "../validate/products.ts";
import * as hygiene from "../validate/hygiene.ts";
import * as locate from "../ops/locate.ts";
import * as review from "../ops/review.ts";
import * as scan from "../ops/scan.ts";
import * as trim from "../ops/trim.ts";
import * as event from "../ops/event.ts";
import { UsageError } from "../ops/args.ts";

const COMMANDS = {
  build: "构建：三表 + 正文 → <out>/data 分片",
  check: "校验：pre / post / all，或单跑 tables / products / hygiene",
  page: "导出单页：把 web/ 打成自包含 HTML",
  locate: "按事件自带的章/段/区间取正文，核对锚点",
  review: "句级复核：整句摊开，与参照本对应句并排",
  scan: "扫描对照：对 OCR 文本回填 reference_status",
  trim: "收敛核对：列出被词切断的改动区间",
  event: "铸事件 ID / 加一条事件 / 整表重铸",
} as const satisfies Record<string, string>;

const USAGE = `用法：node src/engine/cli/main.ts <命令> [...参数]

  build    构建：三表 + 正文 → <out>/data 分片
  check    校验：pre / post / all，或单跑 tables / products / hygiene
  page     导出单页：把 web/ 打成自包含 HTML
  locate   按事件自带的章/段/区间取正文，核对锚点
  review   句级复核：整句摊开，与参照本对应句并排
  scan     扫描对照：对 OCR 文本回填 reference_status
  trim     收敛核对：列出被词切断的改动区间
  event    铸事件 ID / 加一条事件 / 整表重铸`;

const CHECK_USAGE = "用法：node src/engine/cli/main.ts check <pre|post|all|tables|products|hygiene> [--out <目录>]";

function splitOut(rest: string[]): string | null {
  let out: string | null = null;
  let index = 0;
  while (index < rest.length) {
    const item = rest[index] as string;
    if (item === "--out") {
      if (index + 1 >= rest.length) throw new Error("--out 缺少目录");
      out = rest[index + 1] as string;
      index += 2;
    } else if (item.startsWith("--out=")) {
      out = item.slice("--out=".length);
      index += 1;
    } else {
      index += 1;
    }
  }
  return out;
}

function runCheck(stage: string, rest: string[]): number {
  if (stage === "tables") return tables.main(rest);
  if (stage === "products") return products.main(rest);
  if (stage === "hygiene") return hygiene.main(rest);
  if (stage === "pre" || stage === "post" || stage === "all") {
    const steps: Array<[string, number]> = [];
    const out = splitOut(rest);
    const outArgs = out !== null ? ["--out", out] : [];
    if (stage !== "post") {
      console.log("== 构建前：三表自身 ==");
      steps.push(["tables", tables.main([])]);
      console.log("== 构建前：正文编码 ==");
      steps.push(["hygiene", hygiene.main([])]);
    }
    if (stage !== "pre") {
      console.log("== 构建后：产物校验 ==");
      steps.push(["products", products.main(outArgs)]);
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
  if (!(name in COMMANDS)) {
    console.log(`未知命令：${name}\n可用：${Object.keys(COMMANDS).join("、")}`);
    return 2;
  }
  if (name === "check") {
    if (rest.length === 0 || rest[0] === "-h" || rest[0] === "--help") {
      console.log(CHECK_USAGE);
      return rest.length === 0 ? 2 : 0;
    }
    return runCheck(rest[0] as string, rest.slice(1));
  }
  if (name === "build") return await assemble.main(rest);
  if (name === "page") return singlePage.main(rest);
  if (name === "locate") return locate.main(rest);
  if (name === "review") return review.main(rest);
  if (name === "scan") return scan.main(rest);
  if (name === "trim") return trim.main(rest);
  return event.main(rest);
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
