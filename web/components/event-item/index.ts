// 事件列表项公共件：链接骨架、顶行徽章、改前→改后预览、状态标记、分类分组与选中态
// 阅读与审阅共用这一套逻辑，样式类名与截断长度由两个视图各自传入，DOM 结构保持不变
import { element, reviewBadge, statusBadge } from "../../shared/dom.js";
import { displayValue, formatNumber, truncate } from "../../shared/format.js";
import { SENSITIVE_PLACEHOLDER } from "../../shared/labels.js";
import { categoryLabel, groupEventsByCategory } from "../../core/event-model.js";
import type { ProofEvent } from "../../types.js";

// 列表预览从半句起头时，段首空白与悬空的收尾标点不占位置；正文与 diff 不受影响
function previewValue(value: unknown): unknown {
  if (typeof value !== "string") return value;
  return value
    .replace(/^[\s\u3000]+/, "")
    .replace(/^[。，、；：！？…」』”’）】》〉]+/, "");
}

// 敏感内容优先，其次定位待确认；都不是返回 null，由视图决定补什么标记
export function eventStatusBadge(event: ProofEvent): HTMLSpanElement | null {
  if (event.compliance) return statusBadge("sensitive", "敏感内容");
  if (event.location.kind === "unresolved") return statusBadge("unresolved", "定位待确认");
  return null;
}

interface EventLinkOptions {
  href: string;
  className: string;
  selected: boolean;
  /** 选中态的 aria-current 值：审阅用 page，阅读用 true */
  ariaCurrent: string;
  /** 敏感事件在列表项上加的类名（审阅列表底色用），不传则不加 */
  sensitiveClass?: string;
}

export function createEventLink(event: ProofEvent, options: EventLinkOptions): HTMLAnchorElement {
  const link = element("a", options.className);
  link.href = options.href;
  link.setAttribute("role", "listitem");
  link.dataset.eid = event.eid;
  if (options.sensitiveClass && event.compliance) link.classList.add(options.sensitiveClass);
  if (options.selected) {
    link.classList.add("active");
    link.setAttribute("aria-current", options.ariaCurrent);
  }
  return link;
}

interface EventTopLineOptions {
  topLineClass: string;
  categoryClass: string;
  showCategory: boolean;
  /** 徽章容器类名：阅读视图把徽章单独成组，审阅直接放顶行 */
  badgesClass?: string;
  /** 顶行的额外徽章（阅读放敏感/定位状态） */
  extraBadges?: HTMLElement[];
}

export function createEventTopLine(event: ProofEvent, options: EventTopLineOptions): HTMLElement {
  const topLine = element("div", options.topLineClass);
  if (options.showCategory) topLine.append(element("span", options.categoryClass, categoryLabel(event)));
  const badge = reviewBadge(event.review.status);
  if (options.badgesClass) {
    const badges = element("span", options.badgesClass);
    badges.append(badge, ...(options.extraBadges ?? []));
    topLine.append(badges);
  } else {
    topLine.append(badge, ...(options.extraBadges ?? []));
  }
  return topLine;
}

interface EventPreviewOptions {
  hidden: boolean;
  /** 描述/敏感占位的类名与截断长度、兜底文案 */
  descriptionClass: string;
  descriptionLimit: number;
  descriptionFallback: string;
  previewClass: string;
  previewLimit: number;
  oldClass?: string;
  arrowClass?: string;
  textClass?: string;
  /** 预览前先去掉悬空的段首空白与收尾标点（审阅列表预览用） */
  trimEdge?: boolean;
  /** 只有一侧有改动时：出预览（阅读）还是退回描述（审阅） */
  oneSidedPreview: boolean;
}

export function appendEventPreview(container: HTMLElement, event: ProofEvent, options: EventPreviewOptions): void {
  if (options.hidden) {
    container.append(element("p", options.descriptionClass, SENSITIVE_PLACEHOLDER));
    return;
  }
  const before = options.trimEdge ? previewValue(event.change.before) : event.change.before;
  const after = options.trimEdge ? previewValue(event.change.after) : event.change.after;
  if (!before && !after) {
    const description = event.problem.description || options.descriptionFallback;
    container.append(element("p", options.descriptionClass, truncate(description, options.descriptionLimit)));
    return;
  }
  if (!(before && after) && !options.oneSidedPreview) {
    container.append(element("p", options.descriptionClass, truncate(displayValue(before || after), options.descriptionLimit)));
    return;
  }
  const preview = element("div", options.previewClass);
  preview.append(
    element("span", options.oldClass, truncate(displayValue(before), options.previewLimit)),
    element("span", options.arrowClass, "→"),
    element("span", options.textClass, truncate(displayValue(after), options.previewLimit)),
  );
  container.append(preview);
}

interface EventGroupRenderOptions {
  groupClass: string;
  countClass: string;
  item: (event: ProofEvent, showCategory: boolean) => HTMLElement;
}

// 事件按分类分组渲染：超过一个分类时显示分组标题与条数，单分类保持平铺
export function renderGroupedEvents(container: Element, events: readonly ProofEvent[], options: EventGroupRenderOptions): void {
  const groups = groupEventsByCategory(events);
  const grouped = groups.length > 1;
  const fragment = document.createDocumentFragment();
  for (const group of groups) {
    if (grouped) {
      const heading = element("div", options.groupClass);
      heading.setAttribute("role", "presentation");
      heading.append(
        element("span", "", group.label),
        element("span", options.countClass, formatNumber(group.events.length)),
      );
      fragment.append(heading);
    }
    for (const event of group.events) fragment.append(options.item(event, !grouped));
  }
  container.replaceChildren(fragment);
}

// 同一章内切换事件：只切换列表项选中态，不重建整个列表
export function syncEventSelection(container: Element, itemSelector: string, eid: string | null, ariaCurrent: string): void {
  for (const item of container.querySelectorAll<HTMLElement>(itemSelector)) {
    const active = item.dataset.eid === eid;
    item.classList.toggle("active", active);
    if (active) item.setAttribute("aria-current", ariaCurrent);
    else item.removeAttribute("aria-current");
  }
}
