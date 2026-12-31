#!/usr/bin/env node
// 运行 knip：oxc-parser 的 raw transfer 需要一块约 6 GiB 的虚拟地址空间，
// 受限环境会分配失败；这里按实际运行结果自动降级，不把环境限制写死在脚本里。
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const bin = join(root, "node_modules", "knip", "bin", "knip.js");
const args = process.argv.slice(2);

function run(env, stdio) {
  return spawnSync(process.execPath, [bin, ...args], { cwd: root, env, stdio });
}

const first = run(process.env, ["inherit", "inherit", "pipe"]);
const stderr = String(first.stderr ?? "");
if (first.status === 0 || !stderr.includes("Array buffer allocation failed")) {
  if (stderr !== "") process.stderr.write(stderr);
  process.exit(first.status ?? 1);
}

const retry = run({ ...process.env, KNIP_DISABLE_RAW_TRANSFER: "1" }, "inherit");
process.exit(retry.status ?? 1);
