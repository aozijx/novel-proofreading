// 异步请求竞态闸门：每次加载领一个递增编号并持有 AbortController，只有最新编号允许提交状态与渲染
export interface RequestGate {
  begin(): number;
  isCurrent(token: number): boolean;
  signal(token: number): AbortSignal | null;
}

export function createRequestGate(): RequestGate {
  let current = 0;
  let controller: AbortController | null = null;
  return {
    begin(): number {
      // 新请求开始时中止上一轮尚未完成的网络请求；旧 token 随之失效
      controller?.abort();
      controller = new AbortController();
      current += 1;
      return current;
    },
    isCurrent(token: number): boolean {
      return token === current;
    },
    signal(token: number): AbortSignal | null {
      return token === current && controller ? controller.signal : null;
    },
  };
}
