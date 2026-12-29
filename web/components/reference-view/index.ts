// 参照原文展示组件：审阅视图用完整区块，阅读视图用紧凑详情
import { element, sectionHeading } from "../../shared/dom.js";
import { SENSITIVE_PLACEHOLDER } from "../../shared/labels.js";

interface ReferenceViewOptions {
  text: string;
  label?: string;
  sourceId?: string;
  official?: boolean;
  basis?: string;
  hidden?: boolean;
  compact?: boolean;
}

export function officialTag(): HTMLSpanElement {
  const tag = element("span", "tag official-tag", "正版");
  tag.title = "正版平台或正版出版物，对照时优先采信";
  return tag;
}

export function renderReferenceView({
  text,
  label = "",
  sourceId = "",
  official = false,
  basis = "",
  hidden = false,
  compact = false,
}: ReferenceViewOptions): HTMLElement {
  if (compact) {
    const reference = element("div", "inspector-reference");
    reference.append(
      element("strong", "", `${label || "参照来源"}原文 · ${basis}`),
      element("p", "inspector-value", text),
    );
    return reference;
  }

  const section = element("section", "detail-section");
  const title = sourceId === "local_manuscript"
    ? "删前整句（本地还原）"
    : `${label || "参照来源"}原文`;
  const heading = sectionHeading(title, basis);
  if (official) heading.append(officialTag());
  section.append(heading);
  const block = element("div", "change-block");
  block.append(element("p", "reference-text", hidden ? SENSITIVE_PLACEHOLDER : text));
  section.append(block);
  return section;
}
