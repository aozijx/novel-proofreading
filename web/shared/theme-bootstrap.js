// 在样式和业务组件之前确定主题，避免首次渲染闪烁
// 保持纯 JS：Vite 的 inlineBootstraps 插件按原文内联进 HTML，不经过 TypeScript 编译
(function () {
  try {
    var saved = localStorage.getItem("proofread:theme");
    var dark = saved ? saved === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", dark ? "#171814" : "#f4f2ec");
  } catch (error) {
    // 存储不可用时仍由主题模块按系统配色初始化。
  }
})();
