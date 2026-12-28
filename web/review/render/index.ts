// 渲染编排：只负责把 state 变成 DOM，不发起请求；外框、事件列表与详情分模块实现
import { state, dom } from "../state.js";
import { renderDetail } from "../detail/index.js";
import {
  chapterHash,
  unassignedHash,
  eventHash,
  updateReaderLink,
  renderBook,
  renderStats,
  renderVolumes,
  renderChapterHeader,
} from "./shell.js";
import { renderEventList, renderError } from "./events.js";
import "../../components/navigation/nav.js";

export { renderDetail, chapterHash, unassignedHash, eventHash, renderEventList, renderError };

export function renderAll(): void {
  renderBook();
  renderStats();
  renderVolumes();
  renderChapterHeader();
  renderEventList();
  renderDetail();
  updateReaderLink();
}

// 同一章节内切换事件：只更新列表选中态、详情与阅读入口，不重建书目、统计、目录与列表
export function renderSelection(): void {
  for (const item of dom.eventList.querySelectorAll<HTMLElement>(".event-item")) {
    const active = item.dataset.eid === state.event?.eid;
    item.classList.toggle("active", active);
    if (active) item.setAttribute("aria-current", "page");
    else item.removeAttribute("aria-current");
  }
  renderDetail();
  updateReaderLink();
}
