// 应用入口：只负责引入首屏资源、注册自定义元素并按顺序启动
import "./styles/components/shared.css";
import "./styles/components/pager.css";
import "./styles/components/badges.css";
import "./styles/components/empty-state.css";
import "./styles/components/forms.css";
import "./styles/components/edit-dialog.css";
import "./styles/components/event-actions.css";
import "./styles/components/diff.css";
import "./styles/shell/header.css";
import "./styles/shell/controls.css";
import "./styles/shell/frame.css";
import "./styles/shell/navigation.css";
import "./styles/shell/responsive.css";
import "./components/app-header/index.js";
import "./components/navigation/index.js";
import "./components/patch-dialog/index.js";
import "./components/sensitive-gate/index.js";
import { getEditCapabilities } from "./core/edit.js";
import { initWorkspace } from "./app/workspace.js";
import { bindGlobalEvents } from "./app/global-events.js";
import { loadRoute } from "./app/route.js";
import { startVersionWatch } from "./app/version-watch.js";

async function start(): Promise<void> {
  await getEditCapabilities();
  await initWorkspace();
  bindGlobalEvents();
  startVersionWatch();
  await loadRoute();
}

void start();
