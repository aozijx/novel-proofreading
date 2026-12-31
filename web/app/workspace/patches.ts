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
import { element } from "../../shared/dom.js";
import { COPY } from "../../shared/labels.js";
import { devNote } from "../../shared/dev-detail.js";
import { saveErrorCopy } from "../../shared/errors.js";
import { announce } from "./status.js";

let count = 0;
let button: HTMLButtonElement | null = null;
let dialogHost: HTMLElement | null = null;

function ensurePatchDialog(): void {
  if (dialogHost) return;
  dialogHost = document.createElement("patch-dialog");
  document.body.append(dialogHost);
}

function patchDialog(): HTMLDialogElement | null {
  ensurePatchDialog();
  return document.getElementById("patch-dialog") as HTMLDialogElement | null;
}

function patchList(): HTMLElement | null {
  ensurePatchDialog();
  return document.getElementById("patch-list");
}

function patchError(message: string): void {
  ensurePatchDialog();
  const target = document.getElementById("patch-error");
  if (!target) return;
  target.textContent = message;
  target.hidden = message === "";
}

function updateButton(): void {
  if (!button) return;
  button.textContent = count > 0 ? `待导出 (${count})` : "待导出";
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
  target.textContent = count > 0 ? `待导出 (${count})` : "待导出";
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
    const recordPatch = entry.kind === "text" ? null : entry;
    const section = element("section", "patch-item");
    const head = element("div", "patch-item-head");
    const paragraphId = recordPatch ? recordPatch.paragraph_id : entry.kind === "text" ? entry.base.paragraph_id : "";
    const paragraph = /-p(\d+)$/.exec(paragraphId);
    const where = paragraph ? `第 ${Number(paragraph[1])} 段` : "";
    let titleText = where || (entry.kind === "text" ? entry.base.book : "");
    if (entry.kind === "delete-event") titleText = where ? `删掉一条记录 · ${where}` : "删掉一条记录";
    else if (entry.kind === "update-event") titleText = where ? `改一条记录 · ${where}` : "改一条记录";
    const title = element("p", "patch-item-title", titleText);
    title.title = entry.kind === "delete-event"
      ? "导入后这条记录不再出现"
      : entry.kind === "update-event"
        ? "导入后替换这条记录"
        : where || entry.base.paragraph_id;
    const status = element("span", item.status === "exported" ? "patch-status exported" : "patch-status", item.status === "exported" ? "已导出" : "待导出");
    head.append(title, status);
    const diff = entry.kind === "delete-event"
      ? {
          before: entry.before,
          after: entry.after,
          heading: "要删掉的这条记录",
          beforeLabel: "这条的原文",
          afterLabel: "这条的改正",
        }
      : entry.kind === "update-event"
        ? {
            before: entry.before,
            after: entry.after,
            heading: "要改的这条记录",
            beforeLabel: "这条的原文",
            afterLabel: "这条的改正",
          }
        : {
            before: entry.base.paragraph_text,
            after: entry.change.after,
            heading: "修改前后",
            beforeLabel: "原文",
            afterLabel: "改正",
          };
    section.append(head, renderDiffView({ ...diff, action: "replace" }));
    const actions = element("div", "patch-item-actions");
    const key = patchKey(item.patch);
    const download = element("button", "button compact", "下载");
    download.type = "button";
    download.dataset.action = "patch-download";
    download.dataset.key = key;
    // 删除是破坏性动作：降成图标按钮，压到下载之后，不和大按钮抢注意力
    const remove = element("button", "button secondary compact patch-remove");
    remove.type = "button";
    remove.setAttribute("aria-label", "删除这条待导出改动");
    remove.title = "删除这条待导出改动";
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
    devHint.textContent = devNote("导入命令：npm run engine -- import-patch <文件> --write（文本改动按整段合并，删除与替换按记录执行）");
    devHint.hidden = devHint.textContent === "";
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
    try {
      await deletePatch(key);
      announce("已删除这条待导出改动");
    } catch (error) {
      patchError(saveErrorCopy(error));
    }
    await refreshPatchCount();
    await renderList();
    return true;
  }
  if (action === "patch-download") {
    if (!key) return true;
    try {
      const item = await findPatch(key);
      if (!item) return true;
      const entry = item.patch;
      const name = entry.kind === "delete-event"
        ? `proofread-delete-event-${entry.event_id}.json`
        : entry.kind === "update-event"
          ? `proofread-update-event-${entry.event_id}.json`
          : `proofread-text-${entry.base.paragraph_id}.json`;
      downloadPatchFile([entry], name);
      await markPatchExported(key);
      announce("已导出补丁文件");
    } catch (error) {
      patchError(saveErrorCopy(error));
    }
    await refreshPatchCount();
    await renderList();
    return true;
  }
  if (action === "patch-download-all") {
    try {
      const patches = await listPatches();
      if (patches.length === 0) return true;
      downloadPatchFile(patches.map((item) => item.patch), "proofread-patches.json");
      for (const item of patches) await markPatchExported(patchKey(item.patch));
      announce("已导出全部待导出改动");
    } catch (error) {
      patchError(saveErrorCopy(error));
    }
    await refreshPatchCount();
    await renderList();
    return true;
  }
  return false;
}
