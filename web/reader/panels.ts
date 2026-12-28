// 阅读页 · 侧栏面板：目录、纠错与排版设置面板的开关、遮罩与焦点回收
import { dom } from "./store.js";
import { syncSettingsControls } from "./settings-view.js";

export type SidePanel = "toc" | "issues" | "settings";
const PANEL_CLASS: Record<SidePanel, string> = {
  toc: "toc-open",
  issues: "issues-open",
  settings: "settings-open",
};
const ALL_PANELS: readonly SidePanel[] = ["toc", "issues", "settings"];

const settingsPanel = dom.settingsPanel;
const toggleSettingsButtons: HTMLElement[] = Array.from(
  document.querySelectorAll<HTMLElement>('[data-action="toggle-settings"]'),
);
const toggleTocButton = document.querySelector<HTMLElement>('[data-action="toggle-toc"]');
const toggleIssuesButton = document.querySelector<HTMLElement>('[data-action="toggle-issues"]');

// 每个面板记住打开它的触发按钮：关闭时把焦点还回去，键盘用户不丢位置
const triggers: Record<SidePanel, HTMLElement | null> = { toc: null, issues: null, settings: null };
const FOCUSABLE = "button, a[href], select, input, summary, [tabindex]:not([tabindex=\"-1\"])";

// 窄屏下面板变成抽屉，打开时把焦点带进面板；宽屏常驻布局不抢焦点
function isDrawer(panel: SidePanel): boolean {
  if (panel === "toc") return window.matchMedia("(max-width: 48rem)").matches;
  return window.matchMedia("(max-width: 70rem)").matches;
}

function focusPanel(panel: SidePanel): void {
  const root = panel === "toc" ? document.querySelector<HTMLElement>("#toc-panel")
    : panel === "settings" ? dom.settingsPanel
      : dom.issuesView;
  if (!root) return;
  requestAnimationFrame(() => {
    if (root.hidden) return;
    root.querySelector<HTMLElement>(FOCUSABLE)?.focus({ preventScroll: true });
  });
}

function isPanelOpen(panel: SidePanel): boolean {
  return dom.workspace.classList.contains(PANEL_CLASS[panel]);
}

function setPanelOpen(panel: SidePanel, open: boolean): void {
  dom.workspace.classList.toggle(PANEL_CLASS[panel], open);
}

function rememberTrigger(panel: SidePanel, trigger: HTMLElement | null): void {
  triggers[panel] = trigger || (document.activeElement instanceof HTMLElement ? document.activeElement : null);
}

function restoreTrigger(panel: SidePanel): void {
  const target = triggers[panel];
  triggers[panel] = null;
  if (target && document.contains(target)) target.focus({ preventScroll: true });
}

function clearTrigger(panel: SidePanel): void {
  triggers[panel] = null;
}

// 排版设置占用右侧栏：打开后替换「随章校记」内容；窄屏时随纠错抽屉一起滑出
function setSettingsOpen(open: boolean, { returnFocus = true }: { returnFocus?: boolean } = {}): void {
  const panel = settingsPanel;
  const wasOpen = isPanelOpen("settings");
  setPanelOpen("settings", open);
  panel.hidden = !open;
  dom.issuesView.hidden = open;
  for (const button of toggleSettingsButtons) {
    button.setAttribute("aria-expanded", String(open));
  }
  if (open) {
    if (!wasOpen) {
      setPanelOpen("toc", false);
      setPanelOpen("issues", false);
      clearTrigger("toc");
      clearTrigger("issues");
      syncPanels();
      syncSettingsControls();
      // 打开后焦点进面板（下一帧等显示生效）；关闭后回到触发按钮（无障碍：键盘不丢位置）
      requestAnimationFrame(() => {
        if (!panel.hidden) panel.querySelector<HTMLElement>("select, input, button")?.focus({ preventScroll: true });
      });
    } else {
      syncPanels();
    }
    return;
  }
  syncPanels();
  if (returnFocus && wasOpen) restoreTrigger("settings");
  else clearTrigger("settings");
}

export function toggleSettings(force?: boolean, trigger: HTMLElement | null = null): void {
  const open = force ?? !isPanelOpen("settings");
  if (open && !isPanelOpen("settings")) rememberTrigger("settings", trigger);
  setSettingsOpen(open);
}

export function closeSettings(options?: { returnFocus?: boolean }): void {
  setSettingsOpen(false, options);
}

export function closePanels({ returnFocus = true }: { returnFocus?: boolean } = {}): void {
  const openPanels = ALL_PANELS.filter(isPanelOpen);
  if (openPanels.length === 0) {
    syncPanels();
    return;
  }
  for (const panel of openPanels) {
    if (panel === "settings") setSettingsOpen(false, { returnFocus });
    else setPanelOpen(panel, false);
  }
  syncPanels();
  for (const panel of openPanels) {
    if (panel === "settings") continue;
    if (returnFocus) restoreTrigger(panel);
    else clearTrigger(panel);
  }
  for (const panel of ALL_PANELS) {
    if (!openPanels.includes(panel)) clearTrigger(panel);
  }
}

export function togglePanel(panel: "toc" | "issues", trigger: HTMLElement | null = null): void {
  const other: "toc" | "issues" = panel === "toc" ? "issues" : "toc";
  const opening = !isPanelOpen(panel);
  // 切到目录/纠错时若排版设置占着右栏，先换回纠错视图（不回焦，焦点留在刚点的按钮上）
  if (isPanelOpen("settings")) closeSettings({ returnFocus: false });
  setPanelOpen(other, false);
  clearTrigger(other);
  setPanelOpen(panel, opening);
  if (opening) {
    rememberTrigger(panel, trigger);
    if (isDrawer(panel)) focusPanel(panel);
  } else {
    clearTrigger(panel);
  }
  syncPanels();
}

export function syncPanels(): void {
  const tocOpen = isPanelOpen("toc");
  const issuesOpen = isPanelOpen("issues");
  const settingsOpen = isPanelOpen("settings");
  toggleTocButton?.setAttribute("aria-expanded", String(tocOpen));
  toggleIssuesButton?.setAttribute("aria-expanded", String(issuesOpen));
  dom.backdrop.hidden = !tocOpen && !issuesOpen && !settingsOpen;
}
