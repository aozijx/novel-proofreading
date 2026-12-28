// 阅读页交互绑定：把 DOM 事件翻译成面板、设置、事件定位与敏感确认操作
import {
  dom,
  state,
  announce,
  clearReaderCache,
  setReaderPendingSensitive,
  revealReaderSensitive,
  hideReaderSensitive,
} from "./store.js";
import { closePanels, closeSettings, togglePanel, toggleSettings } from "./panels.js";
import { resetSettings } from "./settings-view.js";
import { toggleFocus } from "./focus.js";
import { selectEvent, scrollToEvent } from "./inspector.js";
import { requestSensitive } from "./sensitive.js";

export interface ReaderActions {
  loadRoute: () => Promise<void>;
  renderAll: () => void;
}

export function bindReaderInteractions({ loadRoute, renderAll }: ReaderActions): void {
  document.addEventListener("click", (event) => {
    const actionNode = (event.target as Element | null)?.closest<HTMLElement>("[data-action]");
    if (!actionNode) return;
    const action = actionNode.dataset.action;
    if (action === "toggle-toc") togglePanel("toc", actionNode);
    if (action === "toggle-issues") togglePanel("issues", actionNode);
    if (action === "toggle-settings") toggleSettings(undefined, actionNode);
    if (action === "close-settings") closeSettings();
    if (action === "toggle-focus") toggleFocus();
    if (action === "reset-settings") resetSettings();
    if (action === "close-panels") closePanels();
    if (action === "retry") loadRoute();
    if (action === "locate-event") scrollToEvent(actionNode.dataset.eid);
    if (action === "request-sensitive") requestSensitive(actionNode.dataset.eid);
    if (action === "hide-sensitive") {
      const eid = actionNode.dataset.eid;
      if (!eid) return;
      hideReaderSensitive(eid);
      renderAll();
      announce("已重新隐藏敏感原文。");
    }
  });

  dom.content.addEventListener("click", (event) => {
    const mark = (event.target as Element | null)?.closest<HTMLElement>("[data-eid]");
    if (mark) selectEvent(mark.dataset.eid);
  });

  dom.content.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const mark = (event.target as Element | null)?.closest<HTMLElement>("[data-eid]");
    if (!mark) return;
    event.preventDefault();
    selectEvent(mark.dataset.eid);
  });

  dom.volumeList.addEventListener("click", (event) => {
    if ((event.target as Element | null)?.closest("a")) closePanels({ returnFocus: false });
  });

  dom.bookList.addEventListener("click", (event) => {
    const link = (event.target as Element | null)?.closest<HTMLAnchorElement>("a[data-slug]");
    if (!link) return;
    if (link.dataset.slug === state.book?.slug) {
      event.preventDefault();
      return;
    }
    clearReaderCache();
    closePanels({ returnFocus: false });
  });

  dom.sensitiveDialog.addEventListener("close", () => {
    const eid = state.pendingSensitive;
    setReaderPendingSensitive(null);
    if (dom.sensitiveDialog.returnValue !== "confirm" || !eid) return;
    revealReaderSensitive(eid);
    renderAll();
    requestAnimationFrame(() => scrollToEvent(eid));
    announce("敏感原文仅在当前阅读会话中显示。 ");
  });

  window.addEventListener("hashchange", () => {
    closePanels({ returnFocus: false });
    loadRoute();
  });

  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !dom.sensitiveDialog.open) closePanels();
  });
}
