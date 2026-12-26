// 阅读页 · 侧栏面板：目录、纠错与排版设置面板的开关、遮罩与焦点回收
import { dom } from "./store.js";
import { syncSettingsControls } from "./settings-view.js";

const settingsPanel = dom.settingsPanel;
const toggleSettingsButtons: HTMLElement[] = Array.from(
  document.querySelectorAll<HTMLElement>('[data-action="toggle-settings"]'),
);
const toggleTocButton = document.querySelector<HTMLElement>('[data-action="toggle-toc"]');
const toggleIssuesButton = document.querySelector<HTMLElement>('[data-action="toggle-issues"]');

let settingsTrigger: HTMLElement | null = null;
let panelTrigger: HTMLElement | null = null;

// 排版设置占用右侧栏：打开后替换「随章校记」内容；窄屏时随纠错抽屉一起滑出
function setSettingsOpen(open: boolean, { returnFocus = true }: { returnFocus?: boolean } = {}): void {
  const panel = settingsPanel;
  const wasOpen = dom.workspace.classList.contains("settings-open");
  dom.workspace.classList.toggle("settings-open", open);
  panel.hidden = !open;
  dom.issuesView.hidden = open;
  for (const button of toggleSettingsButtons) {
    button.setAttribute("aria-expanded", String(open));
  }
  syncPanels();
  if (open) {
    if (!wasOpen) {
      dom.workspace.classList.remove("toc-open", "issues-open");
      // 专注模式下不退出专注：只让右栏滑出（CSS 的 focus-mode.settings-open 只展开这一栏）
      syncPanels();
      syncSettingsControls();
      // 打开后焦点进面板（下一帧等显示生效）；关闭后回到触发按钮（无障碍：键盘不丢位置）
      requestAnimationFrame(() => {
        if (!panel.hidden) panel.querySelector<HTMLElement>("select, input, button")?.focus({ preventScroll: true });
      });
    }
  } else if (returnFocus && wasOpen) {
    const target = settingsTrigger;
    settingsTrigger = null;
    if (target && document.contains(target)) target.focus({ preventScroll: true });
  } else {
    settingsTrigger = null;
  }
}

export function toggleSettings(force?: boolean, trigger: HTMLElement | null = null): void {
  const open = force ?? !dom.workspace.classList.contains("settings-open");
  if (open && !dom.workspace.classList.contains("settings-open")) {
    settingsTrigger = trigger || (document.activeElement as HTMLElement | null);
  }
  setSettingsOpen(open);
}

export function closeSettings(options?: { returnFocus?: boolean }): void {
  setSettingsOpen(false, options);
}

export function closePanels(): void {
  const wasOpen = dom.workspace.classList.contains("toc-open") || dom.workspace.classList.contains("issues-open");
  const settingsWasOpen = dom.workspace.classList.contains("settings-open");
  dom.workspace.classList.remove("toc-open", "issues-open");
  if (settingsWasOpen) closeSettings();
  syncPanels();
  if (wasOpen) {
    const target = panelTrigger;
    panelTrigger = null;
    if (target && document.contains(target)) target.focus({ preventScroll: true });
  }
}

export function togglePanel(name: "toc-open" | "issues-open", trigger: HTMLElement | null = null): void {
  const other = name === "toc-open" ? "issues-open" : "toc-open";
  const opening = !dom.workspace.classList.contains(name);
  // 切到目录/纠错时若排版设置占着右栏，先换回纠错视图（不回焦，焦点留在刚点的按钮上）
  if (dom.workspace.classList.contains("settings-open")) closeSettings({ returnFocus: false });
  dom.workspace.classList.remove(other);
  dom.workspace.classList.toggle(name);
  if (opening) {
    panelTrigger = trigger || (document.activeElement as HTMLElement | null);
  } else {
    panelTrigger = null;
  }
  syncPanels();
}

export function syncPanels(): void {
  const tocOpen = dom.workspace.classList.contains("toc-open");
  const issuesOpen = dom.workspace.classList.contains("issues-open");
  const settingsOpen = dom.workspace.classList.contains("settings-open");
  toggleTocButton?.setAttribute("aria-expanded", String(tocOpen));
  toggleIssuesButton?.setAttribute("aria-expanded", String(issuesOpen));
  dom.backdrop.hidden = !tocOpen && !issuesOpen && !settingsOpen;
}
