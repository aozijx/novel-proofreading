// 阅读视图 · 正文渲染与高亮
import { clear, element, emptyState } from "../../shared/dom.js";
import { displayValue } from "../../shared/format.js";
import { categoryLabel, isLocated } from "../../core/event-model.js";
import { SENSITIVE_PLACEHOLDER } from "../../shared/labels.js";
import { deriveDisplayHunks } from "../../shared/change-hunks.js";
import { isSensitiveHidden, state } from "../../app/store.js";
import type { LocatedEvent } from "../../core/event-model.js";
import type { ChapterData, Paragraph, ProofEvent } from "../../types.js";
import type { ReaderDom } from "./dom.js";

interface ParagraphView extends Paragraph {
  displayText: string;
}

interface EventRange {
  event: LocatedEvent;
  start: number;
  end: number;
}

interface RenderContext {
  masked: Set<string>;
  activeAssigned: boolean;
}

// 后续纠错覆写只替换这里的显示层；原始 paragraphs、pid 与事件 span 保持只读。
function chapterView(chapterData: ChapterData): { paragraphs: ParagraphView[]; events: ProofEvent[] } {
  return {
    paragraphs: (chapterData.text?.paragraphs ?? []).map((paragraph) => ({ ...paragraph, displayText: paragraph.text })),
    events: chapterData.events,
  };
}

interface SpanRange {
  event: LocatedEvent;
  span: [number, number];
}

function appendParagraphText(container: Element, paragraph: ParagraphView, ranges: SpanRange[], context: RenderContext): void {
  // 产物 span 以 Unicode 码点计（生僻字、表情在 JS 里占两个 UTF-16 码元），先按码点拆开再切片
  const characters = Array.from(paragraph.displayText);
  const eventRanges: EventRange[] = ranges.map((range) => ({
    event: range.event,
    start: range.span[0],
    end: range.span[1],
  })).filter((range) => range.start < range.end && range.end <= characters.length)
    .toSorted((left, right) => left.start - right.start || left.end - right.end);

  if (eventRanges.length === 0) {
    container.append(document.createTextNode(paragraph.displayText));
    return;
  }

  const points = new Set([0, characters.length]);
  for (const range of eventRanges) {
    points.add(range.start);
    points.add(range.end);
  }
  const boundaries = Array.from(points).toSorted((left, right) => left - right);
  for (let index = 0; index < boundaries.length - 1; index += 1) {
    const start = boundaries[index];
    const end = boundaries[index + 1];
    if (start === undefined || end === undefined || start === end) continue;
    const active = eventRanges.filter((range) => range.start <= start && range.end >= end);
    if (active.length === 0) {
      container.append(document.createTextNode(characters.slice(start, end).join("")));
      continue;
    }

    const hidden = active.find((range) => isSensitiveHidden(range.event));
    if (hidden) {
      if (!context.masked.has(hidden.event.eid)) {
        container.append(createErrorMark(hidden.event, SENSITIVE_PLACEHOLDER, true, active, context));
        context.masked.add(hidden.event.eid);
      }
      continue;
    }

    const selected = active.find((range) => range.event.eid === state.event?.eid);
    const target = selected || active[0];
    if (!target) continue;
    container.append(createErrorMark(target.event, characters.slice(start, end).join(""), false, active, context));
  }
}

function createErrorMark(
  event: ProofEvent,
  text: string,
  hidden: boolean,
  activeRanges: EventRange[],
  context: RenderContext,
): HTMLElement {
  const selected = activeRanges.some((range) => range.event.eid === state.event?.eid);
  const mark = element("mark", `reader-error-mark${selected ? " active" : ""}${hidden ? " sensitive" : ""}`, text);
  mark.dataset.eid = event.eid;
  mark.tabIndex = 0;
  mark.setAttribute("role", "button");
  mark.setAttribute("aria-label", hidden ? "敏感校对事件，确认后查看" : `校对事件：${categoryLabel(event)}`);
  if (!hidden) mark.title = `${displayValue(event.change.before)} → ${displayValue(event.change.after)}`;
  if (selected && !context.activeAssigned) {
    mark.id = "active-fragment";
    context.activeAssigned = true;
  }
  return mark;
}

// 同一章内切换事件时只迁移高亮与 active-fragment，不重建整章段落
export function updateActiveMark(dom: ReaderDom, eid: string | null): void {
  let assigned = false;
  for (const mark of dom.content.querySelectorAll<HTMLElement>(".reader-error-mark")) {
    const active = mark.dataset.eid === eid;
    mark.classList.toggle("active", active);
    if (active && !assigned) {
      mark.id = "active-fragment";
      assigned = true;
    } else if (mark.id === "active-fragment") {
      mark.removeAttribute("id");
    }
  }
}

export function renderContent(dom: ReaderDom): void {
  clear(dom.content);
  const chapterData = state.chapterData;
  if (!chapterData) return;
  const view = chapterView(chapterData);
  if (view.paragraphs.length === 0) {
    dom.content.append(emptyState("本章没有正文段落", "可从目录选择其他章节。"));
    return;
  }

  const byParagraph = new Map<string, SpanRange[]>();
  const paragraphTextByPid = new Map(view.paragraphs.map((paragraph) => [paragraph.pid, paragraph.displayText]));
  for (const event of view.events) {
    if (!isLocated(event)) continue;
    const location = event.location;
    if (location.kind === "multi") {
      for (const part of location.parts) {
        const list = byParagraph.get(part.pid) ?? [];
        list.push({ event, span: part.span });
        byParagraph.set(part.pid, list);
      }
      continue;
    }
    if (location.kind === "single") {
      const paragraphText = paragraphTextByPid.get(location.pid) ?? "";
      const derived = deriveDisplayHunks({
        before: event.change.before,
        after: event.change.after,
        action: event.change.action,
        location,
        paragraphText,
      });
      const spans = derived.status === "derived" && derived.spans.length > 0 ? derived.spans : [location.span];
      const list = byParagraph.get(location.pid) ?? [];
      for (const span of spans) list.push({ event, span });
      byParagraph.set(location.pid, list);
      continue;
    }
    const list = byParagraph.get(location.pid) ?? [];
    list.push({ event, span: location.span });
    byParagraph.set(location.pid, list);
  }

  const container = element("div", "reader-content-inner");
  const context: RenderContext = { masked: new Set(), activeAssigned: false };
  for (const paragraph of view.paragraphs) {
    const node = element("p", "reader-paragraph");
    node.dataset.pid = paragraph.pid;
    appendParagraphText(node, paragraph, byParagraph.get(paragraph.pid) || [], context);
    // 隐藏的敏感占位替换了原文，段落文本不再与权威正文一一对应，不能作为改写选区
    if (node.querySelector(".reader-error-mark.sensitive")) node.dataset.masked = "true";
    container.append(node);
  }
  dom.content.append(container);
}
