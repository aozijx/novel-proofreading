// 阅读视图：章节正文、随章校记、排版设置与专注模式；路由、书籍数据与事件选择来自共享应用状态
import "../styles/reader/layout.css";
import "../styles/reader/inspector.css";
import "../styles/reader/settings.css";
import "../styles/reader/palette.css";
import "../styles/reader/editor.css";
import "../styles/reader/responsive.css";
import readerHtml from "./reader/index.html?raw";
import { COPY } from "../shared/labels.js";
import { devNote } from "../shared/dev-detail.js";
import { setChapterInHeader } from "../app/workspace/header.js";
import { announce } from "../app/workspace/status.js";
import { state } from "../app/store.js";
import { child } from "../shared/dom.js";
import { queryReaderDom } from "./reader/dom.js";
import { renderChapter } from "./reader/chapter.js";
import { renderContent, updateActiveMark } from "./reader/content.js";
import { renderEvents, updateActiveEvent } from "./reader/events.js";
import { renderInspector, scrollToEvent, selectEvent } from "./reader/inspector.js";
import { readSettings } from "./reader/settings-model.js";
import { createSettingsView } from "./reader/settings-view.js";
import { isFocusMode, restoreFocus, toggleFocus } from "./reader/focus.js";
import { createPanels } from "./reader/panels.js";
import { renderReaderTools } from "./reader/tools.js";
import { createReaderEdit } from "./reader/edit/index.js";
import { revertReaderEdit } from "../core/edit.js";
import type { AppView } from "../types.js";

// 改写与撤销对话框放在视图骨架的 <template> 里：创建视图时克隆进根节点，DOM 引用照旧按 id 取
const DIALOG_TEMPLATES = ["reader-edit-dialog-template", "reader-revert-dialog-template"] as const;

function mountDialogs(root: HTMLElement): void {
  for (const id of DIALOG_TEMPLATES) {
    root.append(child<HTMLTemplateElement>(root, `#${id}`, "阅读视图模板").content.cloneNode(true));
  }
}

export function createReaderView(root: HTMLElement): AppView {
  root.innerHTML = readerHtml;
  mountDialogs(root);
  const dom = queryReaderDom();
  const controller = new AbortController();
  const { signal } = controller;
  const settings = readSettings();
  const settingsView = createSettingsView(dom.settingsBody, settings, signal);
  const panels = createPanels(dom, settingsView);
  renderReaderTools(dom);
  const edit = createReaderEdit(dom, signal);

  let headerTitleFrame = 0;
  let lastEventId: string | null = null;
  let lastChapterKey: string | null = null;

  // 滚进正文（章头滚出视口）后页头书名换成当前章节标题；回到章头恢复书目信息
  function syncChapterInHeader(): void {
    const chapterHeader = dom.main.querySelector<HTMLElement>(".reader-chapter-header");
    if (!chapterHeader) return;
    const scrolled = chapterHeader.getBoundingClientRect().bottom <= dom.main.getBoundingClientRect().top;
    setChapterInHeader(scrolled);
  }

  // 选中事件时按需展开纠错侧栏；专注模式下不打断当前排版
  function syncEventPanel(): void {
    const eid = state.event?.eid ?? null;
    if (eid && eid !== lastEventId && !isFocusMode()) panels.openIssues();
    lastEventId = eid;
  }

  function render(): void {
    const chapterId = state.chapterRef?.id ?? null;
    // 只在换书或换章时重置滚动；重建数据（data_version 变化）不当作换章，避免闪一下跳回顶部
    const key = `${state.book?.slug ?? ""}:${chapterId}`;
    const chapterChanged = key !== lastChapterKey;
    lastChapterKey = key;

    renderChapter(dom);
    renderContent(dom);
    renderEvents(dom);
    renderInspector(dom);
    settingsView.apply();
    panels.sync();
    syncEventPanel();

    if (chapterChanged) {
      if (state.event) {
        const eid = state.event.eid;
        requestAnimationFrame(() => scrollToEvent(dom, eid));
      } else {
        dom.main.scrollTop = 0;
      }
    }
  }

  // 同一章内切换事件：只更新高亮、列表选中态与详情，不重建整章正文与目录
  function renderSelection(): void {
    const eid = state.event?.eid ?? null;
    updateActiveMark(dom, eid);
    updateActiveEvent(dom, eid);
    renderInspector(dom);
    syncEventPanel();
  }

  function afterReveal(eid: string | null): void {
    if (!eid) return;
    requestAnimationFrame(() => scrollToEvent(dom, eid));
  }

  function onNavigate(): void {
    edit.close();
    panels.close({ returnFocus: false });
  }

  function closePanels(): void {
    panels.close({ returnFocus: true });
  }

  // 撤销一条阅读页改写：应用内确认框，成功后由 proofread:data-changed 触发静默重载
  let revertPending: string | null = null;
  let reverting = false;

  function hideRevertError(): void {
    dom.revertError.hidden = true;
    dom.revertError.textContent = "";
  }

  function showRevertError(message: string): void {
    dom.revertError.textContent = message;
    dom.revertError.hidden = false;
  }

  function openRevertDialog(eventId: string): void {
    const event = state.event;
    if (!event || event.eid !== eventId) return;
    revertPending = eventId;
    dom.revertScope.textContent = `「${event.change.before || "（空）"}」→「${event.change.after || "（空）"}」`;
    hideRevertError();
    dom.revertSubmit.disabled = false;
    dom.revertSubmit.textContent = COPY.revertSubmit;
    dom.revertDevHint.textContent = devNote("删除 events.csv、review_decisions.csv 中对应的行后重建本书数据");
    dom.revertDevHint.hidden = dom.revertDevHint.textContent === "";
    dom.revertDialog.showModal();
  }

  dom.revertCancel.addEventListener("click", () => dom.revertDialog.close(), { signal });
  dom.revertDialog.addEventListener("close", () => {
    revertPending = null;
  }, { signal });
  dom.revertForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const eventId = revertPending;
    const book = state.book;
    if (!eventId || !book || reverting) return;
    reverting = true;
    dom.revertSubmit.disabled = true;
    dom.revertSubmit.textContent = COPY.editBusy;
    hideRevertError();
    void revertReaderEdit(book.slug, eventId)
      .then(() => {
        dom.revertDialog.close();
        announce("已撤销改写，数据已刷新");
        window.dispatchEvent(new CustomEvent("proofread:data-changed"));
      })
      .catch((error: unknown) => {
        showRevertError(error instanceof Error ? error.message : String(error));
      })
      .finally(() => {
        reverting = false;
        dom.revertSubmit.disabled = false;
        dom.revertSubmit.textContent = COPY.revertSubmit;
      });
  }, { signal });

  document.addEventListener("click", (event) => {
    const control = (event.target as Element | null)?.closest<HTMLElement>("[data-action]");
    if (!control) return;
    const action = control.dataset.action;
    if (action === "toggle-issues") panels.toggleIssues(control);
    else if (action === "toggle-settings") panels.toggleSettings(undefined, control);
    else if (action === "close-settings") panels.closeSettings();
    else if (action === "toggle-focus") toggleFocus();
    else if (action === "reset-settings") settingsView.reset();
    else if (action === "locate-event") scrollToEvent(dom, control.dataset.eid);
    else if (action === "revert-edit") {
      const eventId = control.dataset.eid;
      if (eventId) openRevertDialog(eventId);
    }
  }, { signal });

  dom.content.addEventListener("click", (event) => {
    const mark = (event.target as Element | null)?.closest<HTMLElement>("[data-eid]");
    if (mark) selectEvent(dom, mark.dataset.eid);
  }, { signal });

  dom.content.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const mark = (event.target as Element | null)?.closest<HTMLElement>("[data-eid]");
    if (!mark) return;
    event.preventDefault();
    selectEvent(dom, mark.dataset.eid);
  }, { signal });

  dom.main.addEventListener("scroll", () => {
    if (headerTitleFrame) return;
    headerTitleFrame = requestAnimationFrame(() => {
      headerTitleFrame = 0;
      syncChapterInHeader();
    });
  }, { passive: true, signal });
  window.addEventListener("resize", syncChapterInHeader, { signal });

  restoreFocus();
  settingsView.apply();
  panels.sync();

  function destroy(): void {
    controller.abort();
    if (headerTitleFrame) cancelAnimationFrame(headerTitleFrame);
  }

  return { mode: "read", render, renderSelection, afterReveal, onNavigate, closePanels, destroy };
}
