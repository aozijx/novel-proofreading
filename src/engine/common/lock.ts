// 书级写锁：同一本书同一时刻只让一个写事务进入读改写，CLI 与自托管服务共用同一个锁文件
import { closeSync, openSync, readFileSync, rmSync, writeSync } from "node:fs";
import { join } from "node:path";
import { hostname } from "node:os";
import { nowIsoUtcSeconds } from "./time.ts";
import { isFile } from "../io/fs.ts";
import { WriteError } from "./error.ts";

const LOCK_NAME = ".lock";

interface LockOwner {
  pid: number;
  host: string;
  at: string;
}

// 本进程已持有的锁按书目录计数：同进程内重入（例如删除记录时转撤销）不重复建文件
const held = new Map<string, { count: number; path: string }>();

function readOwner(path: string): LockOwner | null {
  try {
    const value: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (typeof value !== "object" || value === null) return null;
    const record = value as Record<string, unknown>;
    const pid = record.pid;
    if (typeof pid !== "number" || !Number.isInteger(pid) || pid <= 0) return null;
    return {
      pid,
      host: typeof record.host === "string" ? record.host : "",
      at: typeof record.at === "string" ? record.at : "",
    };
  } catch {
    // 半截或非 JSON 的锁文件按残留处理
    return null;
  }
}

function processAlive(pid: number): boolean {
  if (pid === process.pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

function release(bookDir: string): void {
  const entry = held.get(bookDir);
  if (entry === undefined) return;
  entry.count -= 1;
  if (entry.count > 0) return;
  held.delete(bookDir);
  rmSync(entry.path, { force: true });
}

// 进程退出时清掉自己建的锁，避免留下只有 stale 检测才能收拾的残文件
process.once("exit", () => {
  for (const entry of held.values()) rmSync(entry.path, { force: true });
});

// 获取写锁；同一进程内按目录重入。持有者已退出或锁文件损坏时按残留清理后重试
export function acquireBookLock(bookDir: string): { release: () => void } {
  const path = join(bookDir, LOCK_NAME);
  const existing = held.get(bookDir);
  if (existing !== undefined) {
    existing.count += 1;
    return { release: () => release(bookDir) };
  }
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const fd = openSync(path, "wx");
      try {
        const owner: LockOwner = { pid: process.pid, host: hostname(), at: nowIsoUtcSeconds() };
        writeSync(fd, JSON.stringify(owner));
      } finally {
        closeSync(fd);
      }
      held.set(bookDir, { count: 1, path });
      return { release: () => release(bookDir) };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      const owner = readOwner(path);
      if (owner !== null && processAlive(owner.pid)) {
        const where = owner.host === "" ? "" : `，${owner.host}`;
        const when = owner.at === "" ? "" : `，开始于 ${owner.at}`;
        throw new WriteError("state", `这本书正在被另一个进程写入（pid ${owner.pid}${where}${when}），请稍后重试`);
      }
      if (!isFile(path)) continue;
      rmSync(path, { force: true });
    }
  }
  throw new WriteError("state", "这本书的写锁拿不到，请稍后重试");
}
