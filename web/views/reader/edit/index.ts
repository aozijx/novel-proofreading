// 阅读页改写的场景装配：选区触发浮动工具条，对话框本体在 components/edit-dialog
import { getWriteCapabilities } from "../../../core/write.js";
import { closeEditDialogs, editDialogOpen, openEditDialog } from "../../../components/edit-dialog/index.js";
import { selectionHit } from "./selection.js";
import { hideTools, showTools } from "./tools.js";
import type { ReaderDom } from "../dom.js";

export interface ReaderEditController {
  close(): void;
}

export function createReaderEdit(dom: ReaderDom, signal: AbortSignal): ReaderEditController {
  let enabled = false;
  let selectionFrame = 0;

  // 能力探测完成后才启用选区入口；探测失败按 patch 模式处理，不在这里猜
  void getWriteCapabilities().then((capabilities) => {
    if (!capabilities.write_text || capabilities.mode === "off") return;
    enabled = true;
  });

  function updateFromSelection(): void {
    if (!enabled) return;
    if (editDialogOpen()) return;
    const hit = selectionHit(dom.content);
    if (!hit) {
      hideTools(dom);
      return;
    }
    const closeFloating = () => hideTools(dom);
    showTools(dom, signal, [
      { label: "改写选区", run: () => openEditDialog(hit.range, { onBeforeOpen: closeFloating }) },
      { label: "编辑整段", run: () => openEditDialog(hit.whole, { onBeforeOpen: closeFloating }) },
    ], hit.rect);
  }

  function scheduleSelectionUpdate(): void {
    if (selectionFrame) return;
    selectionFrame = requestAnimationFrame(() => {
      selectionFrame = 0;
      updateFromSelection();
    });
  }

  document.addEventListener("selectionchange", scheduleSelectionUpdate, { signal });
  dom.main.addEventListener("scroll", () => hideTools(dom), { passive: true, signal });
  window.addEventListener("resize", () => hideTools(dom), { signal });
  window.addEventListener("hashchange", () => {
    closeEditDialogs();
    hideTools(dom);
  }, { signal });

  hideTools(dom);

  return {
    close: () => {
      closeEditDialogs();
    },
  };
}
