// 数据访问：统一处理 JSON 分片的缓存、版本标签、无缓存刷新与过期请求中止
import { devSuffix } from "../shared/dev-detail.js";

interface DataRequestOptions {
  signal?: AbortSignal;
}

interface DataClient {
  get(path: string, options?: DataRequestOptions): Promise<unknown>;
  fresh(path: string, options?: DataRequestOptions): Promise<unknown>;
}

const DEFAULT_CACHE_LIMIT = 32;

function abortError(): Error {
  const error = new Error("请求已取消");
  error.name = "AbortError";
  return error;
}

export function isAbortError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "name" in error && (error as { name?: unknown }).name === "AbortError";
}

// 让调用方的等待也跟随 signal：共享的缓存请求被旧路由中止时，不会影响新路由对同一路径的请求
function withAbort(promise: Promise<unknown>, signal?: AbortSignal): Promise<unknown> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise((resolve, reject) => {
    function cleanup(): void {
      signal?.removeEventListener("abort", onAbort);
    }
    function onAbort(): void {
      cleanup();
      reject(abortError());
    }
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        cleanup();
        resolve(value);
      },
      (error: unknown) => {
        cleanup();
        reject(error);
      },
    );
  });
}

// 缓存按最近使用排序并限制容量，长时间阅读不会一直保留所有章节分片
export function createDataClient(
  cache: Map<string, Promise<unknown>> = new Map(),
  limit = DEFAULT_CACHE_LIMIT,
): DataClient {
  function get(path: string, options: DataRequestOptions = {}): Promise<unknown> {
    const signal = options.signal;
    if (signal?.aborted) return Promise.reject(abortError());
    const cached = cache.get(path);
    if (cached) {
      cache.delete(path);
      cache.set(path, cached);
      return withAbort(cached, signal);
    }

    let request: Promise<unknown>;
    request = fetch(path, signal ? { signal } : undefined)
      .then((response) => {
        if (!response.ok) throw new Error(`服务返回 ${response.status}`);
        return response.json() as Promise<unknown>;
      })
      .catch((error: unknown) => {
        if (cache.get(path) === request) cache.delete(path);
        if (isAbortError(error)) throw error;
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(`数据没能取到${devSuffix(`${path} · ${message}`)}`);
      });
    cache.set(path, request);

    if (signal) {
      // 中止时立刻把在途请求移出缓存，后续新路由重新发请求而不是复用已中止的 Promise
      const onAbort = (): void => {
        if (cache.get(path) === request) cache.delete(path);
      };
      signal.addEventListener("abort", onAbort, { once: true });
      const detachAbort = (): void => {
        signal.removeEventListener("abort", onAbort);
      };
      request.then(detachAbort, detachAbort);
    }

    while (limit > 0 && cache.size > limit) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      cache.delete(oldest);
    }
    return withAbort(request, signal);
  }

  function fresh(path: string, options: DataRequestOptions = {}): Promise<unknown> {
    const signal = options.signal;
    if (signal?.aborted) return Promise.reject(abortError());
    const request = fetch(path, signal ? { cache: "no-store", signal } : { cache: "no-store" })
      .then((response) => {
        if (!response.ok) throw new Error(`数据没能取到${devSuffix(`${path} · 服务返回 ${response.status}`)}`);
        return response.json() as Promise<unknown>;
      });
    return withAbort(request, signal);
  }

  return { get, fresh };
}
