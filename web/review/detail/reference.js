// 详情 · 参照原文与正版标记
import { element } from "../../shared/dom.js";
import { sectionHeading } from "../shared.js";
import { SENSITIVE_PLACEHOLDER, basisLabel } from "../../shared/labels.js";

export function officialTag() {
  const tag = element("span", "tag official-tag", "正版");
  tag.title = "正版平台或正版出版物，对照时优先采信";
  return tag;
}

export function renderReferenceSection(event, hidden) {
  const section = element("section", "detail-section");
  const title = event.reference_source_id === "local_manuscript"
    ? "删前整句（本地还原）"
    : `${event.reference_label || "参照来源"}原文`;
  const heading = sectionHeading(title, basisLabel(event));
  if (event.reference_official) heading.append(officialTag());
  section.append(heading);
  const block = element("div", "change-block");
  block.append(element("p", "reference-text", hidden ? SENSITIVE_PLACEHOLDER : event.reference_text));
  section.append(block);
  return section;
}
