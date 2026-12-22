// 详情 · 正文上下文：单段/跨段高亮、删字空格、行号说明
import { element } from "../../shared/dom.js";
import { paragraphLineNumber, sectionHeading } from "../shared.js";
import { SENSITIVE_PLACEHOLDER } from "../../shared/labels.js";
import { state } from "../state.js";

// 纯删字：正文里那个字已经不存在，在删除点落一个空格子，让 diff 有背景可染

function appendDeletionText(container, text, deletion) {
  const characters = Array.from(text);
  const at = Math.max(0, Math.min(deletion.at ?? 0, characters.length));
  container.append(document.createTextNode(characters.slice(0, at).join("")));
  const mark = element("mark", "deletion-space", "");
  mark.title = deletion.text ? `此处删去「${deletion.text}」` : "此处有删字";
  container.append(mark);
  container.append(document.createTextNode(characters.slice(at).join("")));
}

function appendHighlightedText(container, text, span) {
  const characters = Array.from(text);
  const [start, end] = span;
  // 段首缩进（全角空格）不参与高亮：正文照原样显示，标记从第一个正文字符起画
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

export function renderContextSection(event, hidden) {
  const section = element("section", "detail-section");
  section.append(sectionHeading("正文上下文"));
  if (hidden) {
    section.append(element("div", "notice", SENSITIVE_PLACEHOLDER));
    return section;
  }

  const paragraphs = state.chapterData?.paragraphs || [];
  const parts = Array.isArray(event.location.parts) ? event.location.parts : null;
  if (event.location.status === "located" && parts && parts.length) {
    // 跨段改动：每段各起一条，高亮各自的区间，行号给首尾
    const indexes = [];
    for (const part of parts) {
      const index = paragraphs.findIndex((candidate) => candidate.pid === part.pid);
      if (index < 0 || !part.span) continue;
      indexes.push(index);
      const block = element("blockquote", "context-block");
      appendHighlightedText(block, paragraphs[index].text, part.span);
      section.append(block);
    }
    if (indexes.length) {
      const first = paragraphLineNumber(state.chapterData?.chapter, Math.min(...indexes));
      const last = paragraphLineNumber(state.chapterData?.chapter, Math.max(...indexes));
      const label = first && last ? (first === last ? `第 ${first} 行` : `第 ${first}–${last} 行`) : "正文行号未记录";
      // parts 允许跳段（补入分散在章首与中段时），跳了就不能说「第 X–Y 行」是连着的
      const contiguous = indexes.every((value, position) => position === 0 || value === indexes[position - 1] + 1);
      const caption = element("p", "location-caption", contiguous ? label : `${label}（跨段）`);
      caption.title = `${parts.length} 段改动 · ${parts.map((part) => part.pid).join(" → ")}`;
      section.append(caption);
    }
    return section;
  }
  const paragraphIndex = paragraphs.findIndex((candidate) => candidate.pid === event.location.pid);
  const paragraph = paragraphIndex >= 0 ? paragraphs[paragraphIndex] : null;
  if (event.location.status === "located" && paragraph && event.location.span) {
    const block = element("blockquote", "context-block");
    if (event.location.deletion) {
      appendDeletionText(block, paragraph.text, event.location.deletion);
    } else {
      appendHighlightedText(block, paragraph.text, event.location.span);
    }
    section.append(block);
    const [start, end] = event.location.span;
    const line = paragraphLineNumber(state.chapterData?.chapter, paragraphIndex);
    const caption = element("p", "location-caption", line ? `第 ${line} 行` : "正文行号未记录");
    caption.title = `${paragraph.pid} · span [${start}, ${end}) · occurrence ${event.location.occurrence ?? "—"}`;
    section.append(caption);
  } else {
    const notice = element("div", "notice");
    const message = event.location.status === "revised"
      ? "作者改稿：正文已按改稿定稿，改前旧句不在正文，没有区间可定位；旧句见上方「修改前」。"
      : event.location.chapter_id
        ? "本条没有落到具体段落，按章级记录，可在来源清单里核对。"
        : "全书级记录，不绑定具体段落，改前文字见上方「修改前」。";
    notice.append(element("p", "", message));
    section.append(notice);
  }
  return section;
}
