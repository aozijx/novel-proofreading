// 数据访问：统一处理 JSON 分片的缓存、版本标签与无缓存刷新
export interface DataClient {
  get<T = any>(path: string): Promise<T>;
  fresh<T = any>(path: string): Promise<T>;
}

export function createDataClient(cache: Map<string, Promise<any>> = new Map()): DataClient {
  async function get<T = any>(path: string): Promise<T> {
    if (!cache.has(path)) {
      const request = fetch(path)
        .then((response) => {
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          return response.json() as Promise<T>;
        })
        .catch((error: unknown) => {
          cache.delete(path);
          const message = error instanceof Error ? error.message : String(error);
          throw new Error(`无法读取 ${path}：${message}`);
        });
      cache.set(path, request);
    }
    return cache.get(path) as Promise<T>;
  }

  async function fresh<T = any>(path: string): Promise<T> {
    const response = await fetch(path, { cache: "no-store" });
    if (!response.ok) throw new Error(`无法读取 ${path}：HTTP ${response.status}`);
    return response.json() as Promise<T>;
  }

  return { get, fresh };
}
