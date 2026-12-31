// 阅读页改写的装配层：能力探测、选区触发、对话框与滚动/路由收起
import { getEditCapabilities } from "../../../core/edit.js";
import { COPY } from "../../../shared/labels.js";
import { devNote } from "../../../shared/dev-detail.js";
import { createSession } from "./context.js";
import { createEditDialog } from "./dialog.js";
import { selectionHit } from "./selection.js";
import { hideTools, showTools } from "./tools.js";
import type { ReaderDom } from "../dom.js";

export interface ReaderEditController {
  close(): void;
}

export function createReaderEdit(dom: ReaderDom, signal: AbortSignal): ReaderEditController {
  const session = createSession(dom, signal);
  const dialog = createEditDialog(session);

  // 能力探测完成后才启用编辑入口；探测失败按 patch 模式处理，不在这里猜
  void getEditCapabilities().then((capabilities) => {
    if (session.disposed || !capabilities.apply || capabilities.mode === "off") return;
    session.mode = capabilities.mode;
    session.enabled = true;
    const patchMode = session.mode === "patch";
    dom.editModeHint.textContent = patchMode
      ? "这是只读站点：改动先存成待导出补丁，回到本机再导入。"
      : "保存后会直接改正文，并记下改动前后的文字。";
    dom.editDevHint.textContent = devNote(patchMode
      ? "导入命令：npm run engine -- patch <文件> --apply（补丁按整段合并保存）"
      : "写入 events.csv、review_decisions.csv 后重建本书数据");
    dom.editDevHint.hidden = dom.editDevHint.textContent === "";
    dom.editSubmit.textContent = patchMode ? COPY.editSubmitPatch : COPY.editSubmitServer;
    dialog.ensureVocabulary();
  });

  function updateFromSelection(): void {
    if (!session.enabled) return;
    if (dom.editDialog.open) return;
    const hit = selectionHit(dom.content);
    if (!hit) {
      hideTools(dom);
      return;
    }
    showTools(dom, signal, [
      { label: "改写选区", run: () => dialog.open(hit.range) },
      { label: "编辑整段", run: () => dialog.open(hit.whole) },
    ], hit.rect);
  }

  function scheduleSelectionUpdate(): void {
    if (session.selectionFrame) return;
    session.selectionFrame = requestAnimationFrame(() => {
      session.selectionFrame = 0;
      updateFromSelection();
    });
  }

  document.addEventListener("selectionchange", scheduleSelectionUpdate, { signal });
  dom.main.addEventListener("scroll", () => hideTools(dom), { passive: true, signal });
  window.addEventListener("resize", () => hideTools(dom), { signal });
  window.addEventListener("hashchange", () => {
    dialog.close();
    hideTools(dom);
  }, { signal });
  dom.editForm.addEventListener("submit", (event) => {
    event.preventDefault();
    dialog.submit();
  }, { signal });

  hideTools(dom);

  return {
    close: () => {
      session.disposed = true;
      dialog.close();
    },
  };
}
