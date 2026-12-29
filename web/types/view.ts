// 视图接口：路由按模式动态加载视图，应用只通过这套接口驱动渲染与清理
import type { ViewMode } from "./route.js";

export interface AppView {
  readonly mode: ViewMode;
  render(): void;
  renderSelection(): void;
  afterReveal?(eid: string | null): void;
  onNavigate?(): void;
  closePanels?(): void;
  destroy(): void;
}
