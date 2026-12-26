// 正文上下文展示组件：高亮单段/跨段改动、纯删字空格与行号说明
import { element, sectionHeading } from "../../shared/dom.js";
import { SENSITIVE_PLACEHOLDER } from "../../shared/labels.js";
import { paragraphLineNumber } from "../../core/book-model.js";
import type { ChapterInfo, EventDeletion, EventLocation, LocationPart, Paragraph } from "../../types.js";

interface ContextViewOptions {
  location: EventLocation;
  paragraphs?: Paragraph[];
  chapter?: ChapterInfo | null;
  hidden?: boolean;
}

function appendDeletionText(container: Element, text: string, deletion: EventDeletion): void {
  const characters = Array.from(text);
  const at = Math.max(0, Math.min(deletion.at ?? 0, characters.length));
  container.append(document.createTextNode(characters.slice(0, at).join("")));
  const mark = element("mark", "deletion-space", "");
  mark.title = deletion.text ? `此处删去「${deletion.text}」` : "此处有删字";
  container.append(mark);
  container.append(document.createTextNode(characters.slice(at).join("")));
}

function appendHighlightedText(container: Element, text: string, span: [number, number]): void {
  const characters = Array.from(text);
  const [start, end] = span;
  let lead = 0;
  while (lead < characters.length && /\s/.test(characters[lead])) lead += 1;
  const markStart = Math.max(start, Math.min(lead, end));
  container.append(document.createTextNode(characters.slice(0, markStart).join("")));
  if (markStart < end) {
    const mark = element("mark", "", characters.slice(markStart, end).join(""));
    mark.id = "active-fragment";
    container.append(mark);
  }
  container.append(document.createTextNode(characters.slice(end).join("")));
}

export function renderContextView({
  location,
  paragraphs = [],
  chapter = null,
  hidden = false,
}: ContextViewOptions): HTMLElement {
  const section = element("section", "detail-section");
  section.append(sectionHeading("正文上下文"));
  if (hidden) {
    section.append(element("div", "notice", SENSITIVE_PLACEHOLDER));
    return section;
  }

  const parts: LocationPart[] | null = Array.isArray(location.parts) ? location.parts : null;
  if (location.status === "located" && parts && parts.length) {
    const indexes: number[] = [];
    for (const part of parts) {
      const span = part.span;
      const index = paragraphs.findIndex((candidate) => candidate.pid === part.pid);
      if (index < 0 || !span) continue;
      indexes.push(index);
      const block = element("blockquote", "context-block");
      appendHighlightedText(block, paragraphs[index].text, span);
      section.append(block);
    }
    if (indexes.length) {
      const first = paragraphLineNumber(chapter, Math.min(...indexes));
      const last = paragraphLineNumber(chapter, Math.max(...indexes));
      const label = first && last ? (first === last ? `第 ${first} 行` : `第 ${first}–${last} 行`) : "正文行号未记录";
      const contiguous = indexes.every((value, position) => position === 0 || value === indexes[position - 1] + 1);
      const caption = element("p", "location-caption", contiguous ? label : `${label}（跨段）`);
      caption.title = `${parts.length} 段改动 · ${parts.map((part) => part.pid).join(" → ")}`;
      section.append(caption);
    }
    return section;
  }
  const paragraphIndex = paragraphs.findIndex((candidate) => candidate.pid === location.pid);
  const paragraph = paragraphIndex >= 0 ? paragraphs[paragraphIndex] : null;
  if (location.status === "located" && paragraph && location.span) {
    const block = element("blockquote", "context-block");
    if (location.deletion) {
      appendDeletionText(block, paragraph.text, location.deletion);
    } else {
      appendHighlightedText(block, paragraph.text, location.span);
    }
    section.append(block);
    const [start, end] = location.span;
    const line = paragraphLineNumber(chapter, paragraphIndex);
    const caption = element("p", "location-caption", line ? `第 ${line} 行` : "正文行号未记录");
    caption.title = `${paragraph.pid} · span [${start}, ${end}) · occurrence ${location.occurrence ?? "—"}`;
    section.append(caption);
  } else {
    const notice = element("div", "notice");
    const message = location.status === "revised"
      ? "作者改稿：正文已按改稿定稿，改前旧句不在正文，没有区间可定位；旧句见上方「修改前」。"
      : location.chapter_id
        ? "本条没有落到具体段落，按章级记录，可在来源清单里核对。"
        : "全书级记录，不绑定具体段落，改前文字见上方「修改前」。";
    notice.append(element("p", "", message));
    section.append(notice);
  }
  return section;
}
