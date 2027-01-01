// 写能力探测响应：自托管与 dev 服务器固定返回 server 模式的能力
import { WRITE_API_VERSION } from "../../contracts/write.ts";
import type { WriteCapabilities } from "../../contracts/write.ts";

export function capabilitiesFor(patchHttp: boolean): WriteCapabilities {
  return {
    mode: "server",
    api_version: WRITE_API_VERSION,
    write_text: true,
    restore_text: true,
    delete_event: true,
    import_patches: patchHttp,
    vocabulary: true,
  };
}
