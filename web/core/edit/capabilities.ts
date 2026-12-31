// 编辑能力探测：一次性、带超时，按 Content-Type 判断；未知 mode 一律按 off
import { editApiHref } from "./api-base.ts";
import { EDIT_API_VERSION } from "../../../contracts/edit.ts";
import type { EditCapabilities, EditMode } from "../../../contracts/edit.ts";

const DETECT_TIMEOUT_MS = 2000;

export const PATCH_CAPABILITIES: EditCapabilities = {
  mode: "patch",
  api_version: EDIT_API_VERSION,
  apply: true,
  revert: false,
  // 删除在 patch 模式也开放：落成待导出补丁，导入时再动台账与正文
  drop: true,
  patches: true,
  vocabulary: true,
};

export const OFF_CAPABILITIES: EditCapabilities = {
  mode: "off",
  api_version: EDIT_API_VERSION,
  apply: false,
  revert: false,
  drop: false,
  patches: false,
  vocabulary: false,
};

let capabilitiesPromise: Promise<EditCapabilities> | null = null;
let loadedCapabilities: EditCapabilities | null = null;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function normalizeCapabilities(value: unknown): EditCapabilities {
  // JSend success 封套：只接受 status=success 且 data 为对象
  if (!isRecord(value) || value.status !== "success" || !isRecord(value.data)) return OFF_CAPABILITIES;
  const body = value.data;
  if (body.apply === false) return OFF_CAPABILITIES;
  const mode = body.mode;
  if (mode === "server") {
    if (body.api_version !== EDIT_API_VERSION) return OFF_CAPABILITIES;
    return {
      mode: "server",
      api_version: EDIT_API_VERSION,
      apply: body.apply === true,
      revert: body.revert === true,
      drop: body.drop === true,
      patches: body.patches === true,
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

export async function detectCapabilities(options: DetectOptions = {}): Promise<EditCapabilities> {
  const fetchImpl = options.fetchImpl ?? fetch;
  // 接口地址由构建期基址决定，与页面所在路径无关；baseUrl 仅供测试覆盖
  const target = editApiHref("capabilities", options.baseUrl);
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

export function getEditCapabilities(): Promise<EditCapabilities> {
  if (!capabilitiesPromise) {
    capabilitiesPromise = detectCapabilities().then((value) => {
      loadedCapabilities = value;
      return value;
    });
  }
  return capabilitiesPromise;
}

export function currentEditCapabilities(): EditCapabilities | null {
  return loadedCapabilities;
}

export function resetEditCapabilities(): void {
  capabilitiesPromise = null;
  loadedCapabilities = null;
}

export function editMode(): EditMode {
  return loadedCapabilities?.mode ?? "off";
}

export function canRevertEdit(): boolean {
  return loadedCapabilities?.mode === "server" && loadedCapabilities.revert === true;
}

export function canDropEvent(): boolean {
  const capabilities = loadedCapabilities;
  if (!capabilities || capabilities.drop !== true) return false;
  // server 直接删，patch 模式存成待导出补丁；只读模式不出现按钮
  return capabilities.mode === "server" || capabilities.mode === "patch";
}

export function canApplyEdit(): boolean {
  const capabilities = loadedCapabilities;
  return capabilities !== null
    && capabilities.apply === true
    && (capabilities.mode === "server" || capabilities.mode === "patch");
}
