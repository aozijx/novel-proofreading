// 事件字段解释：两个页面共用的只读语义
import type { LocatedEventLocation, ProofEvent } from "../types.js";

export type LocatedEvent = ProofEvent & { location: LocatedEventLocation };

export function categoryLabel(event: ProofEvent): string {
  const { primary, secondary } = event.problem.category;
  return [primary || "未分类", secondary].filter(Boolean).join(" / ");
}

export function eventTitle(event: ProofEvent): string {
  return event.problem.category.secondary
    || event.problem.category.primary
    || event.source.raw_type
    || "校对事件";
}

export function isEventSensitiveHidden(event: ProofEvent, revealed: Set<string>): boolean {
  return Boolean(event.compliance) && !revealed.has(event.eid);
}

export function isLocated(event: ProofEvent): event is LocatedEvent {
  return event.location.status === "located";
}

export interface EventCategoryGroup {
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
