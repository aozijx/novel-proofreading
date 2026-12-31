// 审阅视图：事件列表、详情、正文上下文与敏感/合规；路由、书籍数据与事件选择来自共享应用状态
import "../styles/review/list.css";
import "../styles/review/detail.css";
import "../styles/review/responsive.css";
import reviewHtml from "./review/index.html?raw";
import { formatNumber } from "../shared/format.js";
import { queryReviewDom } from "./review/dom.js";
import { renderChapterHeader, renderEventList, updateEventSelection } from "./review/render.js";
import { renderDetail } from "./review/detail.js";
import type { AppView } from "../types.js";

export function createReviewView(root: HTMLElement): AppView {
  root.innerHTML = reviewHtml;
  const dom = queryReviewDom();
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

  dom.eventDetail.addEventListener("click", (event) => {
    const control = (event.target as Element | null)?.closest<HTMLElement>("[data-action]");
    if (!control || control.dataset.action !== "toggle-fold") return;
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
