// 阅读页改写的装配层：能力探测、选区触发、对话框与滚动/路由收起
import { getEditCapabilities } from "../../../core/edit.js";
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
    dom.editModeHint.textContent = session.mode === "patch"
      ? "静态站模式：保存后只生成待导出补丁，不会修改正文；回到仓库后用 npm run engine -- patch <文件> --apply 导入。"
      : "保存后将修改正文，并把原文与改写后写入 events.csv、review_decisions.csv，然后重建本书数据。";
    dom.editSubmit.textContent = session.mode === "patch" ? "保存待导出" : "保存并写入";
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
