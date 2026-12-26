// 数据访问：统一处理 JSON 分片的缓存、版本标签与无缓存刷新；返回值交给 core/validate.ts 校验
export interface DataClient {
  get(path: string): Promise<unknown>;
  fresh(path: string): Promise<unknown>;
}

const DEFAULT_CACHE_LIMIT = 32;

// 缓存按最近使用排序并限制容量，长时间阅读不会一直保留所有章节分片
export function createDataClient(
  cache: Map<string, Promise<unknown>> = new Map(),
  limit = DEFAULT_CACHE_LIMIT,
): DataClient {
  async function get(path: string): Promise<unknown> {
    let request = cache.get(path);
    if (request) {
      cache.delete(path);
      cache.set(path, request);
      return request;
    }
    request = fetch(path)
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json() as Promise<unknown>;
      })
      .catch((error: unknown) => {
        cache.delete(path);
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(`无法读取 ${path}：${message}`);
      });
    cache.set(path, request);
    while (limit > 0 && cache.size > limit) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      cache.delete(oldest);
    }
    return request;
  }

  async function fresh(path: string): Promise<unknown> {
    const response = await fetch(path, { cache: "no-store" });
    if (!response.ok) throw new Error(`无法读取 ${path}：HTTP ${response.status}`);
    return response.json() as Promise<unknown>;
  }

  return { get, fresh };
}
