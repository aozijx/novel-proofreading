// 阅读设置预置：在样式与业务模块加载前读取本地设置，避免正文先按默认字号/配色渲染再跳变
// 保持纯 JS：Vite 的 inlineBootstraps 插件按原文内联进 HTML，不经过 TypeScript 编译
(function () {
  try {
    var raw = localStorage.getItem("proofread:reader-settings");
    if (!raw) return;
    var saved = JSON.parse(raw);
    if (!saved || typeof saved !== "object") return;

    var root = document.documentElement;
    var fontSizes = { serif: "var(--font-serif)", kai: "var(--font-kai)", fangsong: "var(--font-fangsong)", sans: "var(--font-hei)", yahei: "var(--font-sans)", youyuan: "var(--font-youyuan)", dengxian: "var(--font-dengxian)", system: "var(--font-system)" };

    function clampNumber(value, min, max, fallback) {
      var number = Number(value);
      if (!Number.isFinite(number)) return fallback;
      return Math.min(max, Math.max(min, number));
    }

    var fontSize = Math.round(clampNumber(saved.fontSize, 15, 28, 18));
    var lineHeight = clampNumber(saved.lineHeight, 1.6, 2.4, 2);
    var letterSpacing = clampNumber(saved.letterSpacing, -0.02, 0.08, 0.015);
    var paragraphGap = clampNumber(saved.paragraphGap, 0.8, 2.4, 1.25);
    var readingWidth = Math.round(clampNumber(saved.readingWidth, 28, 56, 42));
    var fontWeight = Number(saved.fontWeight);
    if (!fontWeight) fontWeight = 400;

    root.style.setProperty("--reader-font-size", fontSize / 16 + "rem");
    root.style.setProperty("--reader-font-family", fontSizes[saved.fontFamily] || fontSizes.serif);
    root.style.setProperty("--reader-font-weight", String(fontWeight));
    root.style.setProperty("--reader-line-height", String(lineHeight));
    root.style.setProperty("--reader-letter-spacing", letterSpacing + "em");
    root.style.setProperty("--reader-paragraph-gap", paragraphGap + "em");
    root.style.setProperty("--reader-measure", readingWidth + "em");
    root.style.setProperty("--reader-text-align", saved.textAlign === "left" ? "left" : "justify");

    var presets = {
      theme: ["", ""],
      paper: ["#252a27", "#fbfaf7"],
      sepia: ["#3b3226", "#f4ecd8"],
      green: ["#233024", "#e6f0e0"],
      night: ["#d8d6cf", "#1c1f1e"],
    };
    var presetName = typeof saved.preset === "string" ? saved.preset : "";
    if (presetName !== "custom" && !presets[presetName]) {
      presetName = "custom";
      for (var name in presets) {
        if ((saved.color || "") === presets[name][0] && (saved.backgroundColor || "") === presets[name][1]) {
          presetName = name;
          break;
        }
      }
    }
    root.dataset.readingPreset = presetName;

    if (presetName === "custom") {
      if (saved.color) root.style.setProperty("--reader-ink", saved.color);
      if (saved.backgroundColor) root.style.setProperty("--reader-bg", saved.backgroundColor);
      var background = String(saved.backgroundColor || "").trim();
      var dark = root.dataset.theme === "dark";
      var hex = background.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
      if (hex) {
        var value = hex[1].length === 3 ? hex[1].replace(/./g, function (c) { return c + c; }) : hex[1];
        var channels = [0, 2, 4].map(function (i) {
          var s = parseInt(value.slice(i, i + 2), 16) / 255;
          return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
        });
        dark = 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2] < 0.4;
      }
      root.dataset.readingMarks = dark ? "dark" : "light";
    }
  } catch (error) {
    // 存储不可用或内容损坏时由业务模块按默认设置处理。
  }
})();
