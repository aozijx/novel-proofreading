// 阅读页入口：只负责启动共享能力与控制器
import "../components/app-header/index.js";
import "../components/navigation/nav.js";
import "../components/sensitive-gate/index.js";
import { startReader } from "./controller.js";

startReader();
