// 写事务保障：书级写锁、源字节事务日志与崩溃恢复、审计流水的前置与终态
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";
import { appendAudit, auditFile, beginEntry, endEntry } from "../../../src/engine/audit/log.ts";
import { beginJournal, journalDir, recoverJournal } from "../../../src/engine/write/journal.ts";
import { acquireBookLock } from "../../../src/engine/common/lock.ts";
import { WriteError } from "../../../src/engine/common/error.ts";
import { withTempDir, withTempDirAsync } from "../helpers.mjs";

const META = { book: "书", slug: "book-one", op: "text" };

// 一本书最小的落盘形态：一份正文加一张台账
function makeBook(root) {
  const bookDir = join(root, "书");
  mkdirSync(join(bookDir, "ledger"), { recursive: true });
  const textPath = join(bookDir, "正文.txt");
  const chaptersPath = join(bookDir, "ledger/chapters.csv");
  writeFileSync(textPath, "原文");
  writeFileSync(chaptersPath, "\uFEFFchapter_id\nch_aaaaaaaa\n");
  return { bookDir, textPath, chaptersPath };
}

function readAudit(file) {
  return readFileSync(file, "utf8").trim().split("\n").map((line) => JSON.parse(line));
}

function withAuditFile(file, run) {
  process.env.PROOF_AUDIT_FILE = file;
  try {
    return run();
  } finally {
    delete process.env.PROOF_AUDIT_FILE;
  }
}

test("事务日志：begin 备份原字节，rollback 写回，commit 保留改动", () => {
  withTempDir((root) => {
    const { bookDir, textPath, chaptersPath } = makeBook(root);
    const journal = beginJournal(bookDir, [textPath, chaptersPath], META);
    assert.deepEqual(journal.files.map((file) => file.path), ["ledger/chapters.csv", "正文.txt"]);
    writeFileSync(textPath, "改后");
    writeFileSync(chaptersPath, "\uFEFFchapter_id\nch_bbbbbbbb\n");

    journal.rollback();
    assert.equal(readFileSync(textPath, "utf8"), "原文");
    assert.equal(readFileSync(chaptersPath, "utf8"), "\uFEFFchapter_id\nch_aaaaaaaa\n");
    assert.equal(existsSync(journalDir(bookDir)), false);

    const second = beginJournal(bookDir, [textPath], META);
    writeFileSync(textPath, "再改");
    second.commit();
    assert.equal(readFileSync(textPath, "utf8"), "再改");
    assert.equal(existsSync(journalDir(bookDir)), false);
  });
});

test("事务日志：强杀留下的 open 日志在恢复时写回原字节并补 rollback 审计", () => {
  withTempDir((root) => {
    withAuditFile(join(root, "audit.log"), () => {
      const { bookDir, textPath, chaptersPath } = makeBook(root);
      beginJournal(bookDir, [textPath, chaptersPath], META);
      writeFileSync(textPath, "写了一半");
      writeFileSync(chaptersPath, "\uFEFFchapter_id\nch_bbbbbbbb\n");

      const result = recoverJournal(bookDir);
      assert.deepEqual(result, { action: "rolled-back", files: 2 });
      assert.equal(readFileSync(textPath, "utf8"), "原文");
      assert.equal(readFileSync(chaptersPath, "utf8"), "\uFEFFchapter_id\nch_aaaaaaaa\n");
      assert.equal(existsSync(journalDir(bookDir)), false);

      const [entry] = readAudit(join(root, "audit.log"));
      assert.equal(entry.event, "rollback");
      assert.equal(entry.reason, "crash-recovery");
      assert.equal(entry.slug, META.slug);
      assert.equal(recoverJournal(bookDir), null);
    });
  });
});

test("事务日志：已标记 committed 的残留只清日志，不回滚", () => {
  withTempDir((root) => {
    const { bookDir, textPath } = makeBook(root);
    beginJournal(bookDir, [textPath], META);
    writeFileSync(textPath, "已提交");
    const manifestPath = join(journalDir(bookDir), "manifest.json");
    writeFileSync(manifestPath, JSON.stringify({ ...JSON.parse(readFileSync(manifestPath, "utf8")), state: "committed" }));

    const result = recoverJournal(bookDir);
    assert.deepEqual(result, { action: "discarded", files: 0 });
    assert.equal(readFileSync(textPath, "utf8"), "已提交");
    assert.equal(existsSync(journalDir(bookDir)), false);
  });
});

test("事务日志：备份被改坏时拒绝冒充原字节", () => {
  withTempDir((root) => {
    const { bookDir, textPath } = makeBook(root);
    const journal = beginJournal(bookDir, [textPath], META);
    writeFileSync(join(journalDir(bookDir), journal.files[0].backup), "被改坏");
    assert.throws(() => journal.rollback(), /事务日志备份已损坏/);
  });
});

test("书级写锁：同进程重入，跨进程冲突，持有者退出后可清理", async () => {
  await withTempDirAsync(async (root) => {
    const { bookDir } = makeBook(root);
    const lockPath = join(bookDir, ".lock");
    const first = acquireBookLock(bookDir);
    const second = acquireBookLock(bookDir);
    assert.equal(existsSync(lockPath), true);
    second.release();
    assert.equal(existsSync(lockPath), true);
    first.release();
    assert.equal(existsSync(lockPath), false);

    const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { stdio: "ignore" });
    try {
      writeFileSync(lockPath, JSON.stringify({ pid: child.pid, host: "test", at: "2027-01-02T00:00:00Z" }));
      assert.throws(() => acquireBookLock(bookDir), (error) => error instanceof WriteError && /正在被另一个进程写入/.test(error.message));
    } finally {
      child.kill();
      await once(child, "exit");
    }
    const after = acquireBookLock(bookDir);
    after.release();
    assert.equal(existsSync(lockPath), false);
  });
});

test("审计流水：begin 记文件摘要与定位，值脱敏截断，终态按 id 追加", () => {
  withTempDir((root) => {
    withAuditFile(join(root, "audit.log"), () => {
      assert.equal(auditFile(), join(root, "audit.log"));
      const meta = { id: "id-1", book: "书", slug: "book-one", op: "text" };
      appendAudit(beginEntry(meta, [{ path: "正文.txt", bytes: 6, sha256: "ff00" }], {
        event_id: "e1\n2",
        note: "x".repeat(200),
      }));
      appendAudit(endEntry(meta, "commit"));
      const [begin, commit] = readAudit(join(root, "audit.log"));
      assert.equal(begin.event, "begin");
      assert.deepEqual(begin.files, [{ path: "正文.txt", bytes: 6, sha256: "ff00" }]);
      assert.equal(begin.target.event_id, "e1 2");
      assert.equal(begin.target.note.length, 121);
      assert.equal(commit.event, "commit");
      assert.equal(commit.id, "id-1");
    });
  });
});
