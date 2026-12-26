// 异步请求竞态闸门：每次加载领一个递增编号，只有最新编号允许提交状态与渲染
export interface RequestGate {
  begin(): number;
  isCurrent(token: number): boolean;
}

export function createRequestGate(): RequestGate {
  let current = 0;
  return {
    begin(): number {
      current += 1;
      return current;
    },
    isCurrent(token: number): boolean {
      return token === current;
    },
  };
}
