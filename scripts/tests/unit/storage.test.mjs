// 存储层：配置选后端，CSV 后端读写书籍记录与三张台账，写会话可提交或回滚
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { storage } from "../../../src/engine/storage/store.ts";
import { csvText } from "../../../src/engine/io/csv.ts";
import { sha256Hex } from "../../../src/engine/io/hash.ts";
import { withTempDir } from "../helpers.mjs";

const CHAPTER_FIELDS = ["chapter_id", "volume_id", "chapter_no", "title", "content_hash"];

function makeBook(root, dirName, slug) {
  const bookDir = join(root, dirName);
  mkdirSync(join(bookDir, "ledger"), { recursive: true });
  mkdirSync(join(bookDir, "review"), { recursive: true });
  writeFileSync(join(bookDir, "book.json"), JSON.stringify({
    slug,
    title: "书",
    author: "作者",
    visibility: "private",
    volume_mode: "auto",
    sources: {
      main_text: "正文.txt",
      chapters_csv: "ledger/chapters.csv",
      events_csv: "ledger/events.csv",
      review_csv: "review/review_decisions.csv",
    },
  }));
  writeFileSync(
    join(bookDir, "ledger/chapters.csv"),
    "\uFEFFchapter_id,volume_id,chapter_no,title,content_hash\nch_aaaaaaaa,vol01,1,第一章,aaa\n",
  );
  writeFileSync(join(bookDir, "ledger/events.csv"), "\uFEFFevent_id,chapter_id\n");
  writeFileSync(join(bookDir, "review/review_decisions.csv"), "\uFEFFdecision_id,event_id\n");
  return bookDir;
}

test("存储层：后端注册表与未知后端报错", () => {
  assert.equal(storage().listBooks !== undefined, true);
  assert.throws(() => storage("sqlite"), /未知存储后端：sqlite/);
});

test("存储层：CSV 后端列书、取书与配置校验", () => {
  withTempDir((root) => {
    const first = makeBook(root, "甲书", "alpha");
    makeBook(root, "乙书", "beta");
    const store = storage();
    assert.deepEqual(store.listBooks(root), [join(root, "乙书"), join(root, "甲书")]);
    assert.equal(store.resolveBook("alpha", root), first);
    assert.equal(store.resolveBook("甲书", root), first);
    assert.throws(() => store.resolveBook("missing", root), /找不到唯一书籍/);

    const bad = join(root, "bad");
    mkdirSync(bad);
    writeFileSync(join(bad, "book.json"), JSON.stringify({
      slug: "bad",
      title: "书",
      author: "作者",
      visibility: "private",
      volume_mode: "manual",
      sources: { main_text: "a.txt", chapters_csv: "c.csv", events_csv: "e.csv", review_csv: "r.csv" },
    }));
    assert.throws(() => store.getBook(bad), /仅支持 auto 分卷/);

    writeFileSync(join(bad, "book.json"), JSON.stringify({
      slug: "bad",
      title: "书",
      author: "作者",
      visibility: "private",
      volume_mode: "auto",
      sources: { main_text: "a.txt", chapters_csv: "c.csv", events_csv: "../e.csv", review_csv: "r.csv" },
    }));
    assert.throws(() => store.getBook(bad), /sources\.events_csv 路径无效/);
  });
});

test("存储层：CSV 读取器返回表快照与源摘要", () => {
  withTempDir((root) => {
    const bookDir = makeBook(root, "书", "book-one");
    const store = storage();
    const book = store.getBook(bookDir);
    const ledger = store.reader(bookDir, book);
    const chapters = ledger.readTable("chapters");
    assert.deepEqual(chapters.fields, CHAPTER_FIELDS);
    assert.equal(chapters.rows.length, 1);
    assert.equal(chapters.rows[0].values.chapter_id, "ch_aaaaaaaa");

    const digests = ledger.sourceDigests();
    assert.deepEqual(Object.keys(digests).toSorted(), ["chapters_csv", "events_csv", "review_csv"]);
    const bytes = readFileSync(join(bookDir, "ledger/chapters.csv"));
    assert.deepEqual(digests.chapters_csv, {
      path: "ledger/chapters.csv",
      bytes: bytes.length,
      sha256: sha256Hex(bytes),
    });
  });
});

test("存储层：CSV 写会话替换、回滚与提交", () => {
  withTempDir((root) => {
    const bookDir = makeBook(root, "书", "book-two");
    const store = storage();
    const book = store.getBook(bookDir);
    const chaptersPath = join(bookDir, "ledger/chapters.csv");
    const original = readFileSync(chaptersPath);
    const rows = [{ chapter_id: "ch_aaaaaaaa", volume_id: "vol01", chapter_no: "1", title: "改后标题", content_hash: "bbb" }];

    const session = store.session(bookDir, book);
    session.replaceTable("chapters", CHAPTER_FIELDS, rows);
    assert.equal(readFileSync(chaptersPath, "utf8"), csvText(CHAPTER_FIELDS, rows));
    assert.equal(session.readTable("chapters").rows[0].values.title, "改后标题");
    assert.equal(session.sourceDigests().chapters_csv.sha256, sha256Hex(Buffer.from(csvText(CHAPTER_FIELDS, rows), "utf8")));
    session.rollback();
    assert.deepEqual(readFileSync(chaptersPath), original);
    session.rollback();
    assert.throws(() => session.replaceTable("chapters", CHAPTER_FIELDS, rows), /已结束/);

    const committed = store.session(bookDir, book);
    committed.replaceTable("chapters", CHAPTER_FIELDS, rows);
    committed.commit();
    committed.rollback();
    assert.equal(readFileSync(chaptersPath, "utf8"), csvText(CHAPTER_FIELDS, rows));
    assert.throws(() => committed.replaceTable("chapters", CHAPTER_FIELDS, rows), /已结束/);
  });
});

test("存储层：缺列读入是 null，整表替换后写回仍是缺列", () => {
  withTempDir((root) => {
    const bookDir = makeBook(root, "书", "book-three");
    const store = storage();
    const book = store.getBook(bookDir);
    const chaptersPath = join(bookDir, "ledger/chapters.csv");
    // 这行的单元格比表头少一列：content_hash 缺失
    writeFileSync(chaptersPath, "\uFEFFchapter_id,volume_id,chapter_no,title,content_hash\nch_aaaaaaaa,vol01,1,第一章\n");

    const session = store.session(bookDir, book);
    const loaded = session.readTable("chapters");
    assert.equal(loaded.rows[0].values.content_hash, null);
    session.replaceTable("chapters", CHAPTER_FIELDS, loaded.rows.map((row) => row.values));
    assert.equal(session.readTable("chapters").rows[0].values.content_hash, null);
    assert.equal(
      readFileSync(chaptersPath, "utf8"),
      "\uFEFFchapter_id,volume_id,chapter_no,title,content_hash\nch_aaaaaaaa,vol01,1,第一章\n",
    );
    session.commit();
    assert.equal(store.reader(bookDir, book).readTable("chapters").rows[0].values.content_hash, null);
  });
});
