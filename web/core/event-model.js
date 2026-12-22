// 事件字段解释：两个页面共用的只读语义
export function categoryLabel(event) {
  const { primary, secondary } = event.problem.category;
  return [primary || "未分类", secondary].filter(Boolean).join(" / ");
}

export function eventTitle(event) {
  return event.problem.category.secondary
    || event.problem.category.primary
    || event.source.raw_type
    || "校对事件";
}

export function isEventSensitiveHidden(event, revealed) {
  return Boolean(event.compliance) && !revealed.has(event.eid);
}

export function isLocated(event) {
  const span = event.location?.span;
  return event.location?.status === "located"
    && typeof event.location.pid === "string"
    && Array.isArray(span)
    && span.length === 2
    && span.every((value) => Number.isInteger(value) && value >= 0)
    && span[0] < span[1];
}
