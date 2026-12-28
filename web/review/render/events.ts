// 审阅页事件列表与错误态渲染
import { state, dom, announce, ACTION_LABELS, SENSITIVE_PLACEHOLDER } from "../state.js";
import { element, clear } from "../../shared/dom.js";
import { formatNumber, truncate, displayValue } from "../../shared/format.js";
import { categoryLabel, groupEventsByCategory } from "../../core/event-model.js";
import { isSensitiveHidden, previewValue, reviewBadge, showEmpty } from "../shared.js";
import { eventHash } from "./shell.js";
import type { ProofEvent } from "../../types.js";

export function renderEventList(): void {
  if (state.events.length === 0) {
    showEmpty(dom.eventList, "本章没有校对事件", "可从左侧目录选择带事件数量的章节。", true);
    return;
  }

  const fragment = document.createDocumentFragment();
  const groups = groupEventsByCategory(state.events);
  const grouped = groups.length > 1;
  for (const group of groups) {
    if (grouped) {
      const heading = element("div", "event-group-title");
      heading.setAttribute("role", "presentation");
      heading.append(
        element("span", "", group.label),
        element("span", "event-group-count", formatNumber(group.events.length)),
      );
      fragment.append(heading);
    }
    for (const event of group.events) fragment.append(createEventItem(event, !grouped));
  }
  dom.eventList.replaceChildren(fragment);
}

function createEventItem(event: ProofEvent, showCategory: boolean): HTMLAnchorElement {
  const hidden = isSensitiveHidden(event);
  const link = element("a", "event-item");
  link.href = eventHash(event.eid);
  link.setAttribute("role", "listitem");
  link.dataset.eid = event.eid;
  if (event.compliance) link.classList.add("sensitive");
  if (state.event?.eid === event.eid) {
    link.classList.add("active");
    link.setAttribute("aria-current", "page");
  }

  const topLine = element("div", "event-item-topline");
  if (showCategory) topLine.append(element("span", "category-label", categoryLabel(event)));
  topLine.append(reviewBadge(event.review.status));
  link.append(topLine);

  if (hidden) {
    link.append(element("p", "event-long-preview", SENSITIVE_PLACEHOLDER));
  } else {
    const before = previewValue(event.change.before);
    const after = previewValue(event.change.after);
    if (!before && !after) {
      link.append(element("p", "event-long-preview", truncate(event.problem.description || "整段调整，无对应正文片段", 60)));
    } else if (!before || !after) {
      link.append(element("p", "event-long-preview", truncate(displayValue(before || after), 60)));
    } else {
      const preview = element("div", "event-change-preview");
      preview.append(
        element("span", "preview-text preview-old", truncate(displayValue(before), 60)),
        element("span", "preview-arrow", "→"),
        element("span", "preview-text", truncate(displayValue(after), 60)),
      );
      link.append(preview);
    }
  }

  const footer = element("div", "event-item-footer");
  // 缺省语义：problem.tags 已在载入边界归一化为数组（缺失即空数组）
  const listTags = event.problem.tags.filter((tag) => tag !== "保留" && tag !== "敏感保留").slice(0, 2);
  const source = element("span", "event-source", listTags.join(" · "));
  source.title = `来源：events.csv 第 ${event.source.row} 行`;
  const action = event.change.action || "";
  const markerText = event.compliance
    ? "敏感内容"
    : event.location.kind === "unresolved"
      ? "定位待确认"
      : ACTION_LABELS[action] || action;
  footer.append(source, element("span", event.compliance ? "sensitive-mini-label" : "", markerText));
  link.append(footer);
  return link;
}

export function renderError(error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  announce(`载入失败：${message}`);
  showEmpty(dom.eventList, "暂时无法读取事件", "请检查静态服务和 JSON 分片后重试。", true);
  clear(dom.eventDetail);
  const panel = element("section", "error-state");
  const retry = element("button", "button danger", "重新载入");
  retry.type = "button";
  retry.dataset.action = "retry";
  panel.append(element("h2", "", "数据载入失败"), element("p", "", message), retry);
  dom.eventDetail.append(panel);
}
