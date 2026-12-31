// 书目入口：books.json 的读取与按 slug 查找
import type { BookEntry } from "../../contracts/index.ts";
import { parseCatalog } from "./validate/catalog.js";

export async function fetchCatalog(request: (path: string) => Promise<unknown>): Promise<BookEntry[]> {
  return parseCatalog(await request("data/books.json")).books;
}

export function findBook(books: BookEntry[], slug: string): BookEntry | null {
  return books.find((book) => book.slug === slug) || null;
}
