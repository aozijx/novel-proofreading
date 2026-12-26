// 哈希：与 engine/lib/io.py 的 sha256 口径一致
import { createHash } from "node:crypto";

export function sha256Hex(data: string | Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}
