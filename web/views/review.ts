// 审阅视图：事件列表、详情、正文上下文与敏感/合规；路由、书籍数据与事件选择来自共享应用状态
import "../styles/review/list.css";
import "../styles/review/detail.css";
import "../styles/review/responsive.css";
import reviewHtml from "./review/index.html?raw";
import { formatNumber } from "../shared/format.js";
import { state } from "../app/store.js";
import { chapterHash } from "../app/router.js";
import { announce } from "../app/workspace/status.js";
import { openDropDialog, openEditDialog, openRevertDialog } from "../components/edit-dialog/index.js";
import { eventParagraphRange } from "../shared/event-edit.js";
import { queryReviewDom } from "./review/dom.js";
import { renderChapterHeader, renderEventList, updateEventSelection } from "./review/render.js";
import { renderDetail } from "./review/detail.js";
import { mountPatchButton } from "../app/workspace/patches.js";
import type { AppView } from "../types.js";

export function createReviewView(root: HTMLElement): AppView {
  root.innerHTML = reviewHtml;
  const dom = queryReviewDom();
  // 静态站下待导出入口与阅读页同一处逻辑：只读站点把改动存成补丁
  mountPatchButton(dom.tools);
  const controller = new AbortController();
  const { signal } = controller;

  function render(): void {
    renderChapterHeader(dom);
    renderEventList(dom);
    renderDetail(dom);
  }

  // 同一章节内切换事件：只更新列表选中态与详情
  function renderSelection(): void {
    updateEventSelection(dom);
    renderDetail(dom);
  }

  function afterReveal(eid: string | null): void {
    if (!eid) return;
    dom.eventDetail.querySelector<HTMLElement>('[data-action="hide-sensitive"]')?.focus({ preventScroll: true });
  }

  // 行动区与阅读视图共用按钮：编辑/撤销/定位都在这里落到同一个应用级对话框与路由
  dom.eventDetail.addEventListener("click", (event) => {
    const control = (event.target as Element | null)?.closest<HTMLElement>("[data-action]");
    if (!control) return;
    const action = control.dataset.action;
    if (action === "edit-event" || action === "revert-edit" || action === "drop-event" || action === "locate-event") {
      const current = state.event;
      if (!current || current.eid !== control.dataset.eid) return;
      const book = state.book;
      const chapterId = state.chapterRef?.id;
      if (!book || !chapterId) return;
      if (action === "locate-event") {
        window.location.hash = chapterHash(book.slug, chapterId, "read", current.eid);
      } else if (action === "edit-event") {
        const range = eventParagraphRange(current);
        if (!range) {
          announce("这一处不在正文里，改不了");
          return;
        }
        openEditDialog(range);
      } else if (action === "drop-event") {
        openDropDialog(current);
      } else {
        openRevertDialog(current);
      }
      return;
    }
    if (action !== "toggle-fold") return;
    const folded = control.nextElementSibling as HTMLElement | null;
    const expand = folded?.hidden;
    if (!folded) return;
    folded.hidden = !expand;
    control.setAttribute("aria-expanded", String(expand));
    control.textContent = expand ? "收起相同内容" : `展开相同内容 · ${formatNumber(Array.from(folded.textContent || "").length)} 字`;
  }, { signal });

  function destroy(): void {
    controller.abort();
  }

  return { mode: "review", render, renderSelection, afterReveal, destroy };
}
