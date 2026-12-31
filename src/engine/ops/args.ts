// 交互命令的参数解析：支持 --opt value、--opt=value、短选项与位置参数
import { errorMessage } from "../common/error.ts";
interface OptionSpec {
  name: string;
  flags: readonly string[];
  takesValue?: boolean;
  defaultValue?: string;
}

interface ParsedArgs {
  options: Record<string, string | boolean | undefined>;
  positionals: string[];
  help: boolean;
}

// 用法错误（缺参数、未知选项、类型不对）退出码为 2
export class UsageError extends Error {
  readonly code = 2;
}

export function parseArgs(argv: readonly string[], specs: readonly OptionSpec[]): ParsedArgs {
  const byFlag = new Map<string, OptionSpec>();
  for (const spec of specs) {
    for (const flag of spec.flags) byFlag.set(flag, spec);
  }
  const options: Record<string, string | boolean | undefined> = {};
  for (const spec of specs) {
    options[spec.name] = spec.takesValue ? spec.defaultValue : false;
  }
  const positionals: string[] = [];
  let help = false;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index] as string;
    if (arg === "-h" || arg === "--help") {
      help = true;
      continue;
    }
    if (arg === "--") {
      positionals.push(...argv.slice(index + 1));
      break;
    }
    if (arg.startsWith("-") && arg.length > 1) {
      let flag = arg;
      let inline: string | undefined;
      const eq = arg.indexOf("=");
      if (eq > 0) {
        flag = arg.slice(0, eq);
        inline = arg.slice(eq + 1);
      }
      const spec = byFlag.get(flag);
      if (!spec) throw new UsageError(`未知参数：${arg}`);
      if (spec.takesValue) {
        if (inline !== undefined) {
          options[spec.name] = inline;
        } else {
          const next = argv[index + 1];
          if (next === undefined) throw new UsageError(`${flag} 缺少参数`);
          options[spec.name] = next;
          index += 1;
        }
      } else {
        if (inline !== undefined) throw new UsageError(`${flag} 不接受参数`);
        options[spec.name] = true;
      }
      continue;
    }
    positionals.push(arg);
  }
  return { options, positionals, help };
}

// 命令行入口统一错误出口：用法错误按约定退出码 2，其余运行时错误退出码 1
export function reportCliError(error: unknown): number {
  if (error instanceof UsageError) {
    console.error(error.message);
    return error.code;
  }
  console.error(errorMessage(error));
  return 1;
}

export function expectPositionals(parsed: ParsedArgs, min: number, max: number, usage: string): string[] {
  if (parsed.positionals.length < min) {
    throw new UsageError(`${usage}\n缺少位置参数`);
  }
  if (parsed.positionals.length > max) {
    throw new UsageError(`${usage}\n多余的参数：${parsed.positionals.slice(max).join(" ")}`);
  }
  return parsed.positionals;
}

export function optionString(parsed: ParsedArgs, name: string, fallback = ""): string {
  const value = parsed.options[name];
  return typeof value === "string" ? value : fallback;
}

export function optionFlag(parsed: ParsedArgs, name: string): boolean {
  return parsed.options[name] === true;
}

export function parseIntOption(value: string, flag: string): number {
  if (!/^[+-]?\d+$/.test(value.trim())) {
    throw new UsageError(`${flag} 需要整数，收到 ${value}`);
  }
  return Number.parseInt(value.trim(), 10);
}

export function parseFloatOption(value: string, flag: string): number {
  const parsed = Number(value.trim());
  if (value.trim() === "" || !Number.isFinite(parsed)) {
    throw new UsageError(`${flag} 需要数字，收到 ${value}`);
  }
  return parsed;
}
