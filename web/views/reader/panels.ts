// 阅读视图 · 右侧栏面板：本章校记与排版设置互斥切换、窄屏抽屉、遮罩与焦点回收
import { workspaceDom } from "../../app/workspace/dom.js";
import { closeToc, syncBackdrop } from "../../app/workspace/overlays.js";
import { FOCUSABLE_SELECTOR } from "../../shared/dom.js";
import type { ReaderDom } from "./dom.js";
import type { SettingsView } from "./settings-view.js";

type Panel = "issues" | "settings";

interface ReaderPanels {
  toggleIssues(trigger: HTMLElement | null): void;
  openIssues(): void;
  toggleSettings(force?: boolean, trigger?: HTMLElement | null): void;
  closeSettings(options?: { returnFocus?: boolean }): void;
  close(options?: { returnFocus?: boolean }): void;
  sync(): void;
}

export function createPanels(dom: ReaderDom, settingsView: SettingsView): ReaderPanels {
  const triggers: Record<Panel, HTMLElement | null> = { issues: null, settings: null };
  const panelClass: Record<Panel, string> = { issues: "issues-open", settings: "settings-open" };
  const panelRoot: Record<Panel, HTMLElement> = { issues: dom.issuesView, settings: dom.settingsPanel };

  // 工具按钮随阅读视图重建，每次同步时现取
  function buttonFor(action: "toggle-issues" | "toggle-settings"): HTMLElement | null {
    return document.querySelector<HTMLElement>(`#reader-tools [data-action="${action}"]`);
  }

  function workspace(): HTMLElement {
    return workspaceDom().workspace;
  }

  function isOpen(panel: Panel): boolean {
    return workspace().classList.contains(panelClass[panel]);
  }

  function setClass(panel: Panel, open: boolean): void {
    workspace().classList.toggle(panelClass[panel], open);
  }

  // 窄屏下面板变成抽屉，打开时把焦点带进面板；宽屏常驻布局不抢焦点
  function isDrawer(): boolean {
    return window.matchMedia("(max-width: 70rem)").matches;
  }

  function focusPanel(panel: Panel): void {
    const root = panelRoot[panel];
    requestAnimationFrame(() => {
      if (root.hidden) return;
      root.querySelector<HTMLElement>(FOCUSABLE_SELECTOR)?.focus({ preventScroll: true });
    });
  }

  function activeTrigger(): HTMLElement | null {
    return document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }

  function restoreTrigger(panel: Panel): void {
    const target = triggers[panel];
    triggers[panel] = null;
    if (target && document.contains(target)) target.focus({ preventScroll: true });
  }

  function sync(): void {
    buttonFor("toggle-issues")?.setAttribute("aria-expanded", String(isOpen("issues")));
    buttonFor("toggle-settings")?.setAttribute("aria-expanded", String(isOpen("settings")));
    syncBackdrop();
  }

  function closeSettings({ returnFocus = true }: { returnFocus?: boolean } = {}): void {
    if (!isOpen("settings")) {
      sync();
      return;
    }
    setClass("settings", false);
    dom.settingsPanel.hidden = true;
    dom.issuesView.hidden = false;
    sync();
    if (returnFocus) restoreTrigger("settings");
    else triggers.settings = null;
  }

  function setSettingsOpen(open: boolean, { returnFocus = true, focus = true }: { returnFocus?: boolean; focus?: boolean } = {}): void {
    const was = isOpen("settings");
    if (open) {
      if (isOpen("issues")) {
        setClass("issues", false);
        triggers.issues = null;
      }
      closeToc({ returnFocus: false });
    }
    setClass("settings", open);
    dom.settingsPanel.hidden = !open;
    dom.issuesView.hidden = open;
    if (open) {
      if (!was) {
        settingsView.syncControls();
        if (focus) focusPanel("settings");
      }
    } else if (returnFocus && was) {
      restoreTrigger("settings");
    } else if (!open) {
      triggers.settings = null;
    }
    sync();
  }

  function toggleSettings(force?: boolean, trigger: HTMLElement | null = null): void {
    const open = force ?? !isOpen("settings");
    if (open && !isOpen("settings")) triggers.settings = trigger || activeTrigger();
    setSettingsOpen(open);
  }

  function setIssuesOpen(open: boolean, { returnFocus = true, focus = false }: { returnFocus?: boolean; focus?: boolean } = {}): void {
    const was = isOpen("issues");
    if (open) {
      if (isOpen("settings")) setSettingsOpen(false, { returnFocus: false });
      closeToc({ returnFocus: false });
    }
    setClass("issues", open);
    if (open) {
      if (!was && (focus || isDrawer())) focusPanel("issues");
    } else if (returnFocus && was) {
      restoreTrigger("issues");
    } else if (!open) {
      triggers.issues = null;
    }
    sync();
  }

  function toggleIssues(trigger: HTMLElement | null = null): void {
    const open = !isOpen("issues");
    if (open && !isOpen("issues")) triggers.issues = trigger || activeTrigger();
    setIssuesOpen(open, { focus: true });
  }

  // 自动展开（选中正文标记或深链带事件）不抢焦点；窄屏下是抽屉会盖住正文，不自动弹，等用户点「纠错」
  function openIssues(): void {
    if (isDrawer() || isOpen("issues")) return;
    setIssuesOpen(true, { focus: false });
  }

  function close({ returnFocus = true }: { returnFocus?: boolean } = {}): void {
    const openPanels = (["issues", "settings"] as Panel[]).filter(isOpen);
    if (openPanels.length === 0) {
      sync();
      return;
    }
    for (const panel of openPanels) {
      if (panel === "settings") closeSettings({ returnFocus });
      else setIssuesOpen(false, { returnFocus });
    }
    sync();
  }

  sync();
  return { toggleIssues, openIssues, toggleSettings, closeSettings, close, sync };
}
