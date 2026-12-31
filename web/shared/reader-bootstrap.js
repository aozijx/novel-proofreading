// 阅读设置预置：在样式与业务模块加载前读取本地设置，避免正文先按默认字号/配色渲染再跳变
// 保持纯 JS：Vite 的 inlineBootstraps 插件按原文内联进 HTML，并在前面注入 reader-config.json 为 __READER_CONFIG__
(function () {
  try {
    var config = __READER_CONFIG__;
    var raw = localStorage.getItem(config.settingsKey);
    if (!raw) return;
    var saved = JSON.parse(raw);
    if (!saved || typeof saved !== "object") return;

    var root = document.documentElement;
    var defaults = config.defaults;
    var ranges = config.ranges;
    var fonts = config.fonts;
    var presets = config.presets;

    function clampNumber(value, range, fallback) {
      var number = Number(value);
      if (!Number.isFinite(number)) return fallback;
      return Math.min(range.max, Math.max(range.min, number));
    }

    var fontSize = Math.round(clampNumber(saved.fontSize, ranges.fontSize, defaults.fontSize));
    var lineHeight = clampNumber(saved.lineHeight, ranges.lineHeight, defaults.lineHeight);
    var letterSpacing = clampNumber(saved.letterSpacing, ranges.letterSpacing, defaults.letterSpacing);
    var paragraphGap = clampNumber(saved.paragraphGap, ranges.paragraphGap, defaults.paragraphGap);
    var readingWidth = Math.round(clampNumber(saved.readingWidth, ranges.readingWidth, defaults.readingWidth));
    var gutter = clampNumber(saved.gutter, ranges.gutter, defaults.gutter);
    var fontWeight = Number(saved.fontWeight);
    var weightValues = (config.fontWeights || []).map(function (item) { return item.value; });
    if (weightValues.indexOf(fontWeight) < 0) fontWeight = defaults.fontWeight;

    // fonts 的每一项是 { label, stack }，首屏只需要字体栈
    var font = fonts[saved.fontFamily] || fonts[defaults.fontFamily];

    root.style.setProperty("--reader-font-size", fontSize / 16 + "rem");
    root.style.setProperty("--reader-font-family", font.stack);
    root.style.setProperty("--reader-font-weight", String(fontWeight));
    root.style.setProperty("--reader-line-height", String(lineHeight));
    root.style.setProperty("--reader-letter-spacing", letterSpacing + "em");
    root.style.setProperty("--reader-paragraph-gap", paragraphGap + "em");
    root.style.setProperty("--reader-measure", readingWidth + "em");
    root.style.setProperty("--reader-gutter", gutter + "rem");
    root.style.setProperty("--reader-text-align", saved.textAlign === "left" ? "left" : "justify");

    var presetName = typeof saved.preset === "string" ? saved.preset : "";
    if (presetName !== "custom" && !presets[presetName]) {
      presetName = "custom";
      for (var name in presets) {
        if (!Object.hasOwn(presets, name)) continue;
        if ((saved.color || "") === presets[name].color && (saved.backgroundColor || "") === presets[name].backgroundColor) {
          presetName = name;
          break;
        }
      }
    }
    root.dataset.readingPreset = presetName;

    if (presetName === "custom") {
      var color = typeof saved.color === "string" && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(saved.color) ? saved.color : "";
      var backgroundColor = typeof saved.backgroundColor === "string" && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(saved.backgroundColor) ? saved.backgroundColor : "";
      if (color) root.style.setProperty("--reader-ink", color);
      if (backgroundColor) root.style.setProperty("--reader-bg", backgroundColor);
      var background = backgroundColor.trim();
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
