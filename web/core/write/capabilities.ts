// 写能力探测：一次性、带超时，按 Content-Type 判断；未知 mode 一律按 off
import { writeApiHref } from "./api-base.ts";
import { WRITE_API_VERSION } from "../../../contracts/write.ts";
import type { WriteCapabilities, WriteMode } from "../../../contracts/write.ts";

const DETECT_TIMEOUT_MS = 2000;

export const PATCH_CAPABILITIES: WriteCapabilities = {
  mode: "patch",
  api_version: WRITE_API_VERSION,
  write_text: true,
  restore_text: false,
  delete_event: true,
  import_patches: true,
  vocabulary: true,
};

export const OFF_CAPABILITIES: WriteCapabilities = {
  mode: "off",
  api_version: WRITE_API_VERSION,
  write_text: false,
  restore_text: false,
  delete_event: false,
  import_patches: false,
  vocabulary: false,
};

let capabilitiesPromise: Promise<WriteCapabilities> | null = null;
let loadedCapabilities: WriteCapabilities | null = null;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function normalizeCapabilities(value: unknown): WriteCapabilities {
  // JSend success 封套：只接受 status=success 且 data 为对象
  if (!isRecord(value) || value.status !== "success" || !isRecord(value.data)) return OFF_CAPABILITIES;
  const body = value.data;
  if (body.write_text === false) return OFF_CAPABILITIES;
  const mode = body.mode;
  if (mode === "server") {
    if (body.api_version !== WRITE_API_VERSION) return OFF_CAPABILITIES;
    return {
      mode: "server",
      api_version: WRITE_API_VERSION,
      write_text: body.write_text === true,
      restore_text: body.restore_text === true,
      delete_event: body.delete_event === true,
      import_patches: body.import_patches === true,
      vocabulary: body.vocabulary === true,
    };
  }
  // HTTP 能力响应只接受 server 模式；patch 模式只由 404 / HTML / 超时等探测失败分支给出
  return OFF_CAPABILITIES;
}

export interface DetectOptions {
  fetchImpl?: typeof fetch;
  baseUrl?: string;
  timeoutMs?: number;
}

export async function detectCapabilities(options: DetectOptions = {}): Promise<WriteCapabilities> {
  const fetchImpl = options.fetchImpl ?? fetch;
  // 接口地址由构建期基址决定，与页面所在路径无关；baseUrl 仅供测试覆盖
  const target = writeApiHref("capabilities", options.baseUrl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? DETECT_TIMEOUT_MS);
  try {
    const response = await fetchImpl(target, {
      cache: "no-store",
      signal: controller.signal,
    });
    if (response.status === 404) return { ...PATCH_CAPABILITIES };
    const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
    if (!contentType.includes("application/json")) return { ...PATCH_CAPABILITIES };
    return normalizeCapabilities(await response.json());
  } catch {
    return { ...PATCH_CAPABILITIES };
  } finally {
    clearTimeout(timer);
  }
}

export function getWriteCapabilities(): Promise<WriteCapabilities> {
  if (!capabilitiesPromise) {
    capabilitiesPromise = detectCapabilities().then((value) => {
      loadedCapabilities = value;
      return value;
    });
  }
  return capabilitiesPromise;
}

export function currentWriteCapabilities(): WriteCapabilities | null {
  return loadedCapabilities;
}

export function resetWriteCapabilities(): void {
  capabilitiesPromise = null;
  loadedCapabilities = null;
}

export function writeMode(): WriteMode {
  return loadedCapabilities?.mode ?? "off";
}

export function canRestoreText(): boolean {
  return loadedCapabilities?.mode === "server" && loadedCapabilities.restore_text === true;
}

export function canDeleteEvent(): boolean {
  const capabilities = loadedCapabilities;
  if (!capabilities || capabilities.delete_event !== true) return false;
  // server 直接删，patch 模式存成待导出补丁；只读模式不出现按钮
  return capabilities.mode === "server" || capabilities.mode === "patch";
}

export function canWriteText(): boolean {
  const capabilities = loadedCapabilities;
  return capabilities !== null
    && capabilities.write_text === true
    && (capabilities.mode === "server" || capabilities.mode === "patch");
}
