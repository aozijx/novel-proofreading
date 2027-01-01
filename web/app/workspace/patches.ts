// 顶栏待导出补丁入口与列表：仅 patch 模式出现，可查看 diff、下载与删除
import { renderDiffView } from "../../components/diff-view.js";
import {
  currentWriteCapabilities,
  downloadPatchFile,
  getWriteCapabilities,
  listPatches,
  markPatchExported,
  patchKey,
  deletePatch,
} from "../../core/write.js";
import { element, setNotice } from "../../shared/dom.js";
import { COPY } from "../../shared/labels.js";
import { devNote } from "../../shared/dev-detail.js";
import { saveErrorCopy } from "../../shared/errors.js";
import { paragraphNumber } from "../../core/event-model.js";
import { announce } from "./status.js";

let count = 0;
let button: HTMLButtonElement | null = null;
let dialogHost: HTMLElement | null = null;

function ensurePatchDialog(): void {
  if (dialogHost) return;
  dialogHost = document.createElement("patch-dialog");
  document.body.append(dialogHost);
}

function patchPart<T extends HTMLElement>(id: string): T | null {
  ensurePatchDialog();
  return document.getElementById(id) as T | null;
}

function patchDialog(): HTMLDialogElement | null {
  return patchPart<HTMLDialogElement>("patch-dialog");
}

function patchList(): HTMLElement | null {
  return patchPart<HTMLElement>("patch-list");
}

function patchError(message: string): void {
  setNotice(patchPart<HTMLElement>("patch-error"), message);
}

function patchButtonLabel(): string {
  return count > 0 ? `待导出 (${count})` : "待导出";
}

function updateButton(): void {
  if (!button) return;
  button.textContent = patchButtonLabel();
}

export async function refreshPatchCount(): Promise<void> {
  const capabilities = await getWriteCapabilities();
  if (capabilities.mode !== "patch") {
    count = 0;
    updateButton();
    return;
  }
  try {
    count = (await listPatches()).filter((item) => item.status === "pending").length;
  } catch {
    count = 0;
  }
  updateButton();
}

export function mountPatchButton(toolbar: HTMLElement): void {
  if (currentWriteCapabilities()?.mode !== "patch") return;
  // 顶栏按钮的 aria-controls 指向对话框 id：先挂上组件，打开时直接 showModal
  ensurePatchDialog();
  const target = document.createElement("button");
  target.className = "reader-tool";
  target.type = "button";
  target.dataset.action = "toggle-patches";
  target.setAttribute("aria-controls", "patch-dialog");
  target.setAttribute("aria-expanded", "false");
  target.textContent = patchButtonLabel();
  toolbar.append(target);
  button = target;
  // 对话框和按钮是分离的两个节点，打开/关闭时把状态同步回去
  patchDialog()?.addEventListener("close", () => button?.setAttribute("aria-expanded", "false"));
  void refreshPatchCount();
}

export async function refreshPatchUI(): Promise<void> {
  await refreshPatchCount();
  const dialog = patchDialog();
  if (dialog?.open) await renderList();
}

async function renderList(): Promise<void> {
  const list = patchList();
  if (!list) return;
  patchError("");
  list.replaceChildren();
  let patches;
  try {
    patches = await listPatches();
  } catch (error) {
    patchError(saveErrorCopy(error));
    return;
  }
  if (patches.length === 0) {
    list.append(element("p", "loading-copy", COPY.emptyPatches));
    return;
  }
  for (const item of patches) {
    const entry = item.patch;
    const section = element("section", "patch-item");
    const head = element("div", "patch-item-head");
    const isText = entry.kind === "text";
    const paragraphId = isText ? entry.base.paragraph_id : entry.paragraph_id;
    const paragraph = paragraphNumber(paragraphId);
    const where = paragraph === null ? "" : `第 ${paragraph} 段`;
    const recordLabel = entry.kind === "delete-event" ? "删记录" : entry.kind === "update-event" ? "改记录" : "";
    const titleText = isText ? where || entry.base.book : where ? `${recordLabel} · ${where}` : recordLabel;
    const title = element("p", "patch-item-title", titleText);
    title.title = entry.kind === "delete-event"
      ? "导入后删除记录"
      : entry.kind === "update-event"
        ? "导入后替换记录"
        : where || entry.base.paragraph_id;
    const status = element("span", item.status === "exported" ? "patch-status exported" : "patch-status", item.status === "exported" ? "已导出" : "待导出");
    head.append(title, status);
    const diff = isText
      ? { before: entry.base.paragraph_text, after: entry.change.after, heading: "修改前后" }
      : {
          before: entry.before,
          after: entry.after,
          heading: entry.kind === "delete-event" ? "待删除记录" : "待替换记录",
        };
    section.append(head, renderDiffView({ ...diff, beforeLabel: "原文", afterLabel: "改正", action: "replace" }));
    const actions = element("div", "patch-item-actions");
    const key = patchKey(item.patch);
    const download = element("button", "button compact", "下载");
    download.type = "button";
    download.dataset.action = "patch-download";
    download.dataset.key = key;
    // 删除是破坏性动作：降成图标按钮，压到下载之后，不和大按钮抢注意力
    const remove = element("button", "button secondary compact patch-remove");
    remove.type = "button";
    remove.setAttribute("aria-label", "删除待导出改动");
    remove.title = "删除待导出改动";
    remove.dataset.action = "patch-delete";
    remove.dataset.key = key;
    actions.append(download, remove);
    section.append(actions);
    list.append(section);
  }
}

export async function openPatchDialog(): Promise<void> {
  const dialog = patchDialog();
  if (!dialog || dialog.open) return;
  // 待导出补丁对话框只有 patch 模式会打开：样式随打开动作加载，不进首屏
  await import("../../styles/components/dialog.css");
  const devHint = document.getElementById("patch-dev-hint");
  if (devHint) {
    setNotice(devHint, devNote("导入命令：npm run engine -- import-patch <文件> --write（文本改动按整段合并，删除与替换按记录执行）"));
  }
  dialog.showModal();
  button?.setAttribute("aria-expanded", "true");
  await renderList();
}

export function closePatchDialog(): void {
  const dialog = patchDialog();
  if (dialog?.open) dialog.close();
}

async function findPatch(key: string) {
  const patches = await listPatches();
  return patches.find((item) => patchKey(item.patch) === key) ?? null;
}

async function runPatchAction(run: () => Promise<boolean | void>): Promise<true> {
  let refresh = true;
  try {
    refresh = (await run()) !== false;
  } catch (error) {
    patchError(saveErrorCopy(error));
  }
  if (refresh) await refreshPatchUI();
  return true;
}

export async function handlePatchAction(action: string, key: string | null): Promise<boolean> {
  if (action === "toggle-patches") {
    void openPatchDialog();
    return true;
  }
  if (action === "close-patches") {
    closePatchDialog();
    return true;
  }
  if (action === "patch-delete") {
    if (!key) return true;
    return runPatchAction(async () => {
      await deletePatch(key);
      announce("已删除待导出改动");
    });
  }
  if (action === "patch-download") {
    if (!key) return true;
    return runPatchAction(async () => {
      const item = await findPatch(key);
      if (!item) return false;
      const entry = item.patch;
      const name = entry.kind === "delete-event"
        ? `proofread-delete-event-${entry.event_id}.json`
        : entry.kind === "update-event"
          ? `proofread-update-event-${entry.event_id}.json`
          : `proofread-text-${entry.base.paragraph_id}.json`;
      downloadPatchFile([entry], name);
      await markPatchExported(key);
      announce("已导出补丁文件");
      return true;
    });
  }
  if (action === "patch-download-all") {
    return runPatchAction(async () => {
      const patches = await listPatches();
      if (patches.length === 0) return false;
      downloadPatchFile(patches.map((item) => item.patch), "proofread-patches.json");
      for (const item of patches) await markPatchExported(patchKey(item.patch));
      announce("已导出全部待导出改动");
      return true;
    });
  }
  return false;
}
