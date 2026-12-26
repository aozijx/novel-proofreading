// 判别联合穷尽检查：分支处理完后把剩余值交给编译器确认是 never
export function assertNever(value: never, message = "未处理的判别值"): never {
  throw new Error(`${message}：${String(value)}`);
}
