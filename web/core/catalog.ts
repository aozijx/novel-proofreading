// 书目入口：books.json 的读取与按 slug 查找
import type { BookEntry } from "../types.js";
import type { DataClient } from "./data-client.js";
import { parseCatalog } from "./validate.js";

export async function loadCatalog(client: DataClient, path: string, fresh = false): Promise<BookEntry[]> {
  const catalog = fresh ? await client.fresh(path) : await client.get(path);
  return parseCatalog(catalog).books;
}

export function findBook(books: BookEntry[], slug: string): BookEntry | null {
  return books.find((book) => book.slug === slug) || null;
}
