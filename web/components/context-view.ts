// 正文上下文展示组件：高亮单段/跨段改动、纯删字空格与行号说明
import { element, sectionHeading } from "../shared/dom.js";
import { COPY, SENSITIVE_PLACEHOLDER } from "../shared/labels.js";
import { devSuffix } from "../shared/dev-detail.js";
import { deriveDisplayHunks } from "../shared/change-hunks.js";
import { paragraphLineNumber } from "../core/book-model.js";
import type { ChapterInfo, EventDeletion, EventLocation, Paragraph, ProofEvent } from "../types.js";

interface ContextViewOptions {
  location: EventLocation;
  paragraphs?: Paragraph[];
  chapter?: ChapterInfo | null;
  textError?: string | null;
  hidden?: boolean;
  event?: ProofEvent | null;
}

function appendDeletionText(container: Element, text: string, deletion: EventDeletion): void {
  const characters = Array.from(text);
  const at = Math.max(0, Math.min(deletion.at, characters.length));
  container.append(document.createTextNode(characters.slice(0, at).join("")));
  const mark = element("mark", "deletion-space", "");
  mark.title = deletion.text ? `此处删去「${deletion.text}」` : "此处有删字";
  container.append(mark);
  container.append(document.createTextNode(characters.slice(at).join("")));
}

function appendHighlightedSpans(
  container: Element,
  text: string,
  spans: ReadonlyArray<[number, number]>,
): HTMLElement | null {
  const characters = Array.from(text);
  let lead = 0;
  while (lead < characters.length && /\s/.test(characters[lead] ?? "")) lead += 1;
  const valid = spans
    .filter(([start, end]) => start >= 0 && end <= characters.length && start < end)
    .toSorted((left, right) => left[0] - right[0] || left[1] - right[1]);
  if (valid.length === 0) {
    container.append(document.createTextNode(text));
    return null;
  }
  let cursor = 0;
  let first: HTMLElement | null = null;
  for (const [start, end] of valid) {
    const markStart = Math.max(start, Math.min(lead, end), cursor);
    if (markStart >= end) continue;
    container.append(document.createTextNode(characters.slice(cursor, markStart).join("")));
    const mark = element("mark", "", characters.slice(markStart, end).join(""));
    container.append(mark);
    if (!first) first = mark;
    cursor = end;
  }
  container.append(document.createTextNode(characters.slice(cursor).join("")));
  return first;
}

export function renderContextView({
  location,
  paragraphs = [],
  chapter = null,
  textError = null,
  hidden = false,
  event = null,
}: ContextViewOptions): HTMLElement {
  const section = element("section", "detail-section");
  section.append(sectionHeading("正文上下文"));
  if (hidden) {
    section.append(element("div", "notice", SENSITIVE_PLACEHOLDER));
    return section;
  }
  if (textError) {
    const notice = element("div", "notice");
    notice.append(element("p", "", `这一段正文没取到${devSuffix(textError)}`));
    const retry = element("button", "button", COPY.retry);
    retry.type = "button";
    retry.dataset.action = "retry";
    notice.append(retry);
    section.append(notice);
    return section;
  }

  if (location.kind === "multi") {
    const indexes: number[] = [];
    let activeAssigned = false;
    for (const part of location.parts) {
      const index = paragraphs.findIndex((candidate) => candidate.pid === part.pid);
      const paragraph = paragraphs[index];
      if (index < 0 || !paragraph) continue;
      indexes.push(index);
      const block = element("blockquote", "context-block");
      const mark = appendHighlightedSpans(block, paragraph.text, [part.span]);
      // 跨段事件的多个片段只让第一个持 active-fragment，避免重复 id
      if (mark && !activeAssigned) {
        mark.id = "active-fragment";
        activeAssigned = true;
      }
      section.append(block);
    }
    if (indexes.length) {
      const first = paragraphLineNumber(chapter, Math.min(...indexes));
      const last = paragraphLineNumber(chapter, Math.max(...indexes));
      const label = first && last ? (first === last ? `第 ${first} 行` : `第 ${first}–${last} 行`) : "正文行号未记录";
      const contiguous = indexes.every((value, position) => {
        if (position === 0) return true;
        const previous = indexes[position - 1];
        return previous !== undefined && value === previous + 1;
      });
      const caption = element("p", "location-caption", contiguous ? label : `${label}（跨段）`);
      caption.title = `${location.parts.length} 段改动 · ${location.parts.map((part) => part.pid).join(" → ")}`;
      section.append(caption);
    }
    return section;
  }
  const paragraphIndex = paragraphs.findIndex((candidate) => candidate.pid === location.pid);
  const paragraph = paragraphIndex >= 0 ? paragraphs[paragraphIndex] ?? null : null;
  if ((location.kind === "single" || location.kind === "deletion") && paragraph) {
    const block = element("blockquote", "context-block");
    if (location.kind === "deletion") {
      appendDeletionText(block, paragraph.text, location.deletion);
    } else {
      const derived = event
        ? deriveDisplayHunks({
            before: event.change.before,
            after: event.change.after,
            action: event.change.action,
            location,
            paragraphText: paragraph.text,
          })
        : null;
      const spans = derived?.status === "derived" ? derived.spans : [location.span];
      const mark = appendHighlightedSpans(block, paragraph.text, spans);
      if (mark) mark.id = "active-fragment";
    }
    section.append(block);
    const [start, end] = location.span;
    const line = paragraphLineNumber(chapter, paragraphIndex);
    const caption = element("p", "location-caption", line ? `第 ${line} 行` : "正文行号未记录");
    caption.title = `${paragraph.pid} · span [${start}, ${end}) · occurrence ${location.occurrence ?? "—"}`;
    section.append(caption);
  } else {
    const notice = element("div", "notice");
    const message = location.kind === "revised"
      ? "作者改稿：正文已按改稿定稿，改前旧句不在正文，没有区间可定位；旧句见上方「修改前」。"
      : location.kind === "chapter_only"
        ? "本条没有落到具体段落，按章级记录，可在来源清单里核对。"
        : "全书级记录，不绑定具体段落，改前文字见上方「修改前」。";
    notice.append(element("p", "", message));
    section.append(notice);
  }
  return section;
}
