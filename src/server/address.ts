// 回环地址判定：服务绑定地址与请求 Host 头共用 IPv4 回环规则
export function isLoopbackIPv4(hostname: string): boolean {
  if (!/^127(?:\.\d{1,3}){3}$/.test(hostname)) return false;
  return hostname.split(".").every((part) => Number(part) <= 255);
}

export function isLoopbackBindHost(host: string): boolean {
  const value = host.trim().toLowerCase();
  if (value === "localhost" || value === "::1" || value === "0:0:0:0:0:0:0:1") return true;
  return isLoopbackIPv4(value);
}

export function isLoopbackHostHeader(host: string | undefined): boolean {
  if (!host) return false;
  const value = host.trim().toLowerCase();
  if (value.startsWith("[")) {
    const end = value.indexOf("]");
    return end > 0 && value.slice(1, end) === "::1";
  }
  const hostname = value.includes(":") ? value.slice(0, value.lastIndexOf(":")) : value;
  if (hostname === "localhost") return true;
  return isLoopbackIPv4(hostname);
}
