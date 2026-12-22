// 书目入口：books.json 的读取与按 slug 查找
export async function loadCatalog(client, path, fresh = false) {
  const catalog = fresh ? await client.fresh(path) : await client.get(path);
  return Array.isArray(catalog.books) ? catalog.books : [];
}

export function findBook(books, slug) {
  return books.find((book) => book.slug === slug) || null;
}
