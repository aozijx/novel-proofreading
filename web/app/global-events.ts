// 全局事件：跳过链接、目录与面板开合、行内操作按钮、敏感原文对话框
import { handlePatchAction, refreshPatchUI } from "./workspace/patches.js";
import { closeToc, openSensitiveDialog, toggleToc } from "./workspace/overlays.js";
import { shellDom } from "./shell.js";
import { currentWorkspaceDom } from "./workspace/dom.js";
import { hideSensitive, revealSensitive, setPendingSensitive, state } from "./store.js";
import { loadRoute } from "./route.js";
import { refreshIfStale } from "./version-watch.js";
import { afterReveal, closePanels, onNavigate, render } from "./view-host.js";
import { announce } from "./workspace/status.js";

export function bindGlobalEvents(): void {
  document.addEventListener("click", (event) => {
    const target = event.target as Element | null;
    const skipLink = target?.closest<HTMLAnchorElement>("#skip-link");
    if (skipLink) {
      event.preventDefault();
      const href = skipLink.getAttribute("href") ?? "";
      if (href.startsWith("#")) {
        const destination = document.getElementById(href.slice(1));
        if (destination) {
          if (!destination.hasAttribute("tabindex")) destination.setAttribute("tabindex", "-1");
          destination.focus();
        }
      }
      return;
    }
    if (target?.closest("#toc-panel a")) {
      closeToc({ returnFocus: false });
      closePanels();
    }
    const modeLink = target?.closest<HTMLAnchorElement>(".mode-option");
    if (modeLink?.getAttribute("aria-current") === "page") {
      event.preventDefault();
      return;
    }
    const control = target?.closest<HTMLElement>("[data-action]");
    if (!control) return;
    const action = control.dataset.action;
    if (action !== undefined && (action === "toggle-patches" || action === "close-patches" || action.startsWith("patch-"))) {
      void handlePatchAction(action, control.dataset.key ?? null);
      return;
    }
    if (action === "toggle-toc") {
      toggleToc(control);
    } else if (action === "close-panels") {
      closeToc({ returnFocus: true });
      closePanels();
    } else if (action === "retry") {
      void loadRoute();
    } else if (action === "request-sensitive" || action === "reveal-sensitive") {
      openSensitiveDialog(control.dataset.eid || state.event?.eid || null);
    } else if (action === "hide-sensitive") {
      const eid = control.dataset.eid || state.event?.eid;
      if (!eid) return;
      hideSensitive(eid);
      render();
      announce("敏感原文已重新隐藏");
    }
  });

  window.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || shellDom().sensitiveDialog.open) return;
    if (!currentWorkspaceDom()) return;
    closeToc({ returnFocus: true });
    closePanels();
  });

  window.addEventListener("hashchange", () => {
    closeToc({ returnFocus: false });
    onNavigate();
    void loadRoute();
  });

  // 阅读页改写成功后：数据已重建，静默重载当前路由（提示由阅读视图自己播报）
  window.addEventListener("proofread:data-changed", () => {
    void refreshIfStale(true, true);
  });
  window.addEventListener("proofread:patch-added", () => {
    void refreshPatchUI();
  });

  const dialog = shellDom().sensitiveDialog;
  dialog.addEventListener("close", () => {
    const pending = state.pendingSensitive;
    setPendingSensitive(null);
    if (dialog.returnValue !== "confirm" || !pending) return;
    revealSensitive(pending);
    render();
    afterReveal(pending);
    announce("已确认，敏感原文只在当前会话显示");
  });
}
