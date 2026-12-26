// 事件字段解释：两个页面共用的只读语义
import type { ProofEvent } from "../types.js";

export type LocatedEvent = ProofEvent & {
  location: ProofEvent["location"] & { pid: string; span: [number, number] };
};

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
  const span = event.location?.span;
  return event.location?.status === "located"
    && typeof event.location.pid === "string"
    && Array.isArray(span)
    && span.length === 2
    && span.every((value) => Number.isInteger(value) && value >= 0)
    && span[0] < span[1];
}
