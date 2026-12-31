// 事件字段解释：两个页面共用的只读语义
import { assertNever } from "../shared/never.js";
import type { LocatedEventLocation, ProofEvent } from "../../contracts/index.ts";

export type LocatedEvent = ProofEvent & { location: LocatedEventLocation };

export function categoryLabel(event: ProofEvent): string {
  const { primary, secondary } = event.problem.category;
  return [primary || "未分类", secondary].filter(Boolean).join(" / ");
}

export function eventTitle(event: ProofEvent): string {
  return event.problem.category.secondary
    || event.problem.category.primary
    || "校对事件";
}

// 阅读页改写写入的记录：只能撤销，不能再次编辑
export function isReaderEdit(event: ProofEvent): boolean {
  return event.problem.tags.includes("阅读页改写");
}

// 改动已落地到正文：审阅状态中的已执行与已核验都算
export function isEventLanded(event: ProofEvent): boolean {
  return event.execution.status === "applied" || event.execution.status === "verified";
}

// 详情里改前/改后的展示文本：阅读页改写用参照原文作为改前，避免改前只剩改动核
export function eventDisplayBefore(event: ProofEvent): string | null {
  return isReaderEdit(event) ? event.reference_text ?? event.change.before : event.change.before;
}

// 撤销与删除弹窗里的前后对照文案
export function changePreview(event: ProofEvent): string {
  return `「${event.change.before || "（空）"}」→「${event.change.after || "（空）"}」`;
}

// 段落编号：列表里只说「第几段」，不露内部段落 ID 与码点区间
export function paragraphNumber(pid: string): number | null {
  const matched = /-p(\d+)$/.exec(pid);
  return matched ? Number(matched[1]) : null;
}

export function locationLabel(event: ProofEvent): string {
  const location = event.location;
  switch (location.kind) {
    case "single": {
      const number = paragraphNumber(location.pid);
      return number === null ? "已定位到正文" : `第 ${number} 段`;
    }
    case "multi":
      return `跨 ${location.parts.length} 段的改动`;
    case "deletion": {
      const number = paragraphNumber(location.pid);
      return number === null ? "正文里删掉一处" : `第 ${number} 段 · 删掉一处`;
    }
    case "chapter_only":
      return "整章记录";
    case "revised":
      return "作者改稿后";
    case "unresolved":
    case "unassigned":
      return "没落到正文区间";
    default:
      return assertNever(location);
  }
}

// 保留标记只是台账状态，不在界面上当标签展示
export function displayTags(event: ProofEvent): string[] {
  return event.problem.tags.filter((tag) => tag !== "保留" && tag !== "敏感保留");
}

export function isEventSensitiveHidden(event: ProofEvent, revealed: Set<string>): boolean {
  return Boolean(event.compliance) && !revealed.has(event.eid);
}

export function isLocated(event: ProofEvent): event is LocatedEvent {
  return event.location.status === "located";
}

interface EventCategoryGroup {
  key: string;
  label: string;
  events: ProofEvent[];
}

// 按主/二级分类分组：组与组内事件都保持原有相对顺序，返回新数组，不改动传入列表
export function groupEventsByCategory(events: readonly ProofEvent[]): EventCategoryGroup[] {
  const groups = new Map<string, EventCategoryGroup>();
  for (const event of events) {
    const { primary, secondary } = event.problem.category;
    const key = `${primary ?? ""}\u0000${secondary ?? ""}`;
    let group = groups.get(key);
    if (!group) {
      group = { key, label: categoryLabel(event), events: [] };
      groups.set(key, group);
    }
    group.events.push(event);
  }
  return Array.from(groups.values());
}
