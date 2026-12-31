// 编辑能力探测响应：自托管与 dev 服务器固定返回 server 模式的能力
import { EDIT_API_VERSION } from "../../contracts/edit.ts";
import type { EditCapabilities } from "../../contracts/edit.ts";
import type { ServerConfig } from "./config.ts";

export function capabilitiesFor(config: ServerConfig): EditCapabilities {
  return {
    mode: "server",
    api_version: EDIT_API_VERSION,
    apply: true,
    revert: true,
    drop: true,
    patches: config.patchHttp,
    vocabulary: true,
  };
}
