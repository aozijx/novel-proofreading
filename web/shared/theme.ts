// 主题切换：只写 html[data-theme]，配色全在 styles/tokens.css 里
const STORAGE_KEY = "proofread:theme";
const root = document.documentElement;
const media = window.matchMedia?.("(prefers-color-scheme: dark)");
const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)");

type Theme = "dark" | "light";

function savedTheme(): Theme | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value === "dark" || value === "light" ? value : null;
  } catch {
    return null;
  }
}

function rememberTheme(theme: Theme): void {
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    /* 无痕模式下写不进去，仅当次生效 */
  }
}

function currentTheme(): Theme {
  return root.dataset.theme === "dark" ? "dark" : "light";
}

let toggleButton: HTMLElement | null = null;

function syncButton(button: HTMLElement | null = toggleButton || document.querySelector<HTMLElement>("#theme-toggle")): void {
  if (!button) return;
  toggleButton = button;
  const dark = currentTheme() === "dark";
  // 按钮显示的是「点下去会变成什么」：浅色时挂月亮，深色时挂太阳
  button.dataset.mode = dark ? "dark" : "light";
  button.setAttribute("aria-label", dark ? "切换到浅色配色" : "切换到深色配色");
  button.setAttribute("aria-pressed", String(dark));
}

function syncMeta(): void {
  // 浏览器地址栏/状态栏跟着底色走；属性一变就能取到新值
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta || typeof getComputedStyle !== "function") return;
  const paper = getComputedStyle(root).getPropertyValue("--paper").trim();
  if (paper) meta.content = paper;
}

let transitionTimer: number | null = null;

function applyTheme(theme: Theme, persist = false, animate = false): void {
  if (animate && !reducedMotion?.matches) {
    root.classList.add("theme-transition");
    if (transitionTimer !== null) window.clearTimeout(transitionTimer);
    transitionTimer = window.setTimeout(() => root.classList.remove("theme-transition"), 260);
  }
  root.dataset.theme = theme;
  if (persist) rememberTheme(theme);
  syncButton();
  syncMeta();
  document.dispatchEvent(new CustomEvent("themechange", { detail: { theme } }));
}

export function setTheme(theme: string, persist = true): void {
  applyTheme(theme === "dark" ? "dark" : "light", persist, true);
}

export function getTheme(): Theme {
  return currentTheme();
}

applyTheme(savedTheme() || (media?.matches ? "dark" : "light"));

media?.addEventListener?.("change", (event: MediaQueryListEvent) => {
  if (!savedTheme()) applyTheme(event.matches ? "dark" : "light", false, true);
});

export function bindThemeToggle(button: HTMLElement | null): void {
  if (!button || button.dataset.themeBound === "true") return;
  button.dataset.themeBound = "true";
  button.addEventListener("click", () => {
    applyTheme(currentTheme() === "dark" ? "light" : "dark", true, true);
  });
  syncButton(button);
  syncMeta();
}
