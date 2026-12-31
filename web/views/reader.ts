// 阅读视图：章节正文、本章校记、排版设置与专注模式；路由、书籍数据与事件选择来自共享应用状态
import "../styles/reader/layout.css";
import "../styles/reader/inspector.css";
import "../styles/reader/settings.css";
import "../styles/reader/palette.css";
import "../styles/reader/editor.css";
import "../styles/reader/responsive.css";
import readerHtml from "./reader/index.html?raw";
import { setChapterInHeader } from "../app/workspace/header.js";
import { announce } from "../app/workspace/status.js";
import { state } from "../app/store.js";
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
import { openDropDialog, openEventEditDialog, openRevertDialog } from "../components/edit-dialog/index.js";
import type { AppView, ProofEvent } from "../types.js";

export function createReaderView(root: HTMLElement): AppView {
  root.innerHTML = readerHtml;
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
  let toolsBarHidden = false;
  let lastScrollTop = dom.main.scrollTop;

  // 滚进正文（章头滚出视口）后页头书名换成当前章节标题；回到章头恢复书目信息
  function syncChapterInHeader(): void {
    const chapterHeader = dom.main.querySelector<HTMLElement>(".reader-chapter-header");
    if (!chapterHeader) return;
    const scrolled = chapterHeader.getBoundingClientRect().bottom <= dom.main.getBoundingClientRect().top;
    setChapterInHeader(scrolled);
  }

  // 工具条跟着读势走：上滑（往下读）收起，下拉（回看）或回到章首时露出；焦点在工具条里时不收
  function setToolsBarHidden(hidden: boolean): void {
    if (hidden === toolsBarHidden) return;
    toolsBarHidden = hidden;
    dom.toolsBar.classList.toggle("is-hidden", hidden);
  }

  function syncToolsBar(): void {
    const top = dom.main.scrollTop;
    const delta = top - lastScrollTop;
    lastScrollTop = top;
    if (top <= 8 || dom.toolsBar.contains(document.activeElement)) setToolsBarHidden(false);
    else if (delta > 2) setToolsBarHidden(true);
    else if (delta < -2) setToolsBarHidden(false);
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
        syncToolsBar();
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

  function currentEvent(control: HTMLElement): ProofEvent | null {
    const event = state.event;
    return event && event.eid === control.dataset.eid ? event : null;
  }

  function markOf(target: EventTarget | null): HTMLElement | null {
    return (target as Element | null)?.closest<HTMLElement>("[data-eid]") ?? null;
  }

  // 改写与撤销都走应用级对话框：这里只负责把当前事件交给它
  function editCurrent(control: HTMLElement): void {
    const event = currentEvent(control);
    if (!event) return;
    if (event.location.status !== "located") {
      announce("这一处不在正文里，改不了");
      return;
    }
    openEventEditDialog(event);
  }

  document.addEventListener("click", (event) => {
    const control = (event.target as Element | null)?.closest<HTMLElement>("[data-action]");
    if (!control) return;
    const action = control.dataset.action;
    if (action === "toggle-issues") panels.toggleIssues(control);
    else if (action === "toggle-settings") panels.toggleSettings(undefined, control);
    else if (action === "close-settings") panels.closeSettings();
    else if (action === "toggle-focus") toggleFocus();
    else if (action === "edit-event") editCurrent(control);
    else if (action === "reset-settings") settingsView.reset();
    else if (action === "locate-event") scrollToEvent(dom, control.dataset.eid);
    else if (action === "revert-edit") {
      const event = currentEvent(control);
      if (event) openRevertDialog(event);
    } else if (action === "drop-event") {
      const event = currentEvent(control);
      if (event) openDropDialog(event);
    }
  }, { signal });

  dom.content.addEventListener("click", (event) => {
    const mark = markOf(event.target);
    if (mark) selectEvent(dom, mark.dataset.eid);
  }, { signal });

  dom.content.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const mark = markOf(event.target);
    if (!mark) return;
    event.preventDefault();
    selectEvent(dom, mark.dataset.eid);
  }, { signal });

  dom.main.addEventListener("scroll", () => {
    if (headerTitleFrame) return;
    headerTitleFrame = requestAnimationFrame(() => {
      headerTitleFrame = 0;
      syncChapterInHeader();
      syncToolsBar();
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
