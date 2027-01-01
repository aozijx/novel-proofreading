// 书目目录维护：汇总各书 manifest 写出 books.json，并清理已失效的书籍数据目录
import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { readJsonFile, writeJson } from "../io/json.ts";
import { isDirectory, isFile } from "../io/fs.ts";
import { OUT, discoverBooks, displayPath } from "../common/paths.ts";
import { compareCodePoints } from "../text/unicode.ts";
import { coverTextOf } from "../books/cover.ts";
import { storage } from "../storage/store.ts";
import type { BookManifest, BooksCatalogEntry } from "../../../contracts/index.ts";

export function writeBooksIndex(outDir: string = OUT): void {
  const dataRoot = join(outDir, "data");
  const books: BooksCatalogEntry[] = [];
  for (const bookDir of discoverBooks()) {
    const book = storage().getBook(bookDir);
    const bookDataDir = join(dataRoot, book.slug);
    if (!isFile(join(bookDataDir, "index.json"))) continue;
    // 只需版本号：读同目录的小清单 manifest.json，不必解析可能几百 KB 的 index.json
    const manifest = readJsonFile<Partial<BookManifest>>(join(bookDataDir, "manifest.json"));
    const entry: BooksCatalogEntry = {
      slug: book.slug,
      title: book.title,
      author: book.author,
      visibility: book.visibility,
      data_path: `data/${book.slug}/index.json`,
      data_version: manifest.data_version ?? "",
      cover_text: coverTextOf(book.title),
    };
    if (isFile(join(bookDataDir, "cover.webp"))) {
      entry.cover = `data/${book.slug}/cover.webp`;
    }
    books.push(entry);
  }
  const sortedBooks = books.toSorted((left, right) => compareCodePoints(left.title, right.title));
  writeJson(join(dataRoot, "books.json"), { books: sortedBooks });
  console.log(`[书目] ${displayPath(join(dataRoot, "books.json"))}（收录 ${books.length} 本）`);
}

// 全量构建时删掉已不在仓库里的书籍数据目录；data 根下的文件（如 books.json）不动
export function pruneStaleBooks(dataRoot: string, validSlugs: Set<string>): string[] {
  if (!isDirectory(dataRoot)) return [];
  const removed: string[] = [];
  const names = readdirSync(dataRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .toSorted(compareCodePoints);
  for (const name of names) {
    if (validSlugs.has(name)) continue;
    rmSync(join(dataRoot, name), { recursive: true, force: true });
    removed.push(name);
  }
  return removed;
}
