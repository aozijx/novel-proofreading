#!/usr/bin/env node
// Node 引擎统一入口：构建与校验（page 单页导出、ops 交互命令仍由 Python 入口提供）
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import * as assemble from "../build/assemble.ts";
import * as tables from "../ledger/tables.ts";
import * as products from "../validate/products.ts";
import * as invariants from "../validate/invariants.ts";
import * as hygiene from "../validate/hygiene.ts";

const COMMANDS: Record<string, string> = {
  build: "构建：三表 + 正文 → <out>/data 分片",
  check: "校验：pre / post / all，或单跑 tables / products / invariants / hygiene",
};

const USAGE = `用法：node src/engine/cli/main.ts <命令> [...参数]

  build    构建：三表 + 正文 → <out>/data 分片
  check    校验：pre / post / all，或单跑 tables / products / invariants / hygiene

page 单页导出与 locate / review / scan / trim / event 等交互命令仍由 python engine/cli.py 提供`;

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
  if (stage === "invariants") return invariants.main(rest);
  if (stage === "hygiene") return hygiene.main(rest);
  if (stage === "pre" || stage === "post" || stage === "all") {
    const steps: Array<[string, number]> = [];
    const out = splitOut(rest);
    const outArgs = out !== null ? ["--out", out] : [];
    console.log("== 构建前：三表自身 ==");
    steps.push(["tables", tables.main([])]);
    console.log("== 构建前：编码与换行 ==");
    steps.push(["hygiene", hygiene.main([])]);
    if (stage === "post" || stage === "all") {
      console.log("== 构建后：产物与前端 ==");
      steps.push(["products", products.main(outArgs)]);
      console.log("== 构建后：产物不变量 ==");
      steps.push(["invariants", invariants.main(outArgs)]);
    }
    const failed = steps.filter(([, code]) => code !== 0).map(([name]) => name);
    if (failed.length > 0) {
      console.log(`[失败] ${failed.join("、")}`);
      return 1;
    }
    console.log("[通过] 全部检查");
    return 0;
  }
  console.log(`未知的检查阶段：${stage}（可用 tables / products / invariants / hygiene / pre / post / all）`);
  return 2;
}

export function main(argv: string[] = process.argv.slice(2)): number {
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
    if (rest.length === 0) {
      console.log("用法：node src/engine/cli/main.ts check <pre|post|all|tables|products|invariants|hygiene>");
      return 2;
    }
    return runCheck(rest[0] as string, rest.slice(1));
  }
  return assemble.main(rest);
}

const entry = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : "";
if (import.meta.url === entry) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
