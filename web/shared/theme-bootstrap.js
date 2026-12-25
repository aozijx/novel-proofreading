// 在样式和业务组件之前确定主题，避免首次渲染闪烁
(function () {
  try {
    var saved = localStorage.getItem("proofread:theme");
    var dark = saved ? saved === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  } catch (error) {
    // 存储不可用时仍由主题模块按系统配色初始化。
  }
})();
