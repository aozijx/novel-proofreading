// 数据访问：统一处理 JSON 分片的缓存、版本标签与无缓存刷新
export function createDataClient(cache = new Map()) {
  async function get(path) {
    if (!cache.has(path)) {
      const request = fetch(path)
        .then((response) => {
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          return response.json();
        })
        .catch((error) => {
          cache.delete(path);
          throw new Error(`无法读取 ${path}：${error.message}`);
        });
      cache.set(path, request);
    }
    return cache.get(path);
  }

  async function fresh(path) {
    const response = await fetch(path, { cache: "no-store" });
    if (!response.ok) throw new Error(`无法读取 ${path}：HTTP ${response.status}`);
    return response.json();
  }

  return { get, fresh };
}
