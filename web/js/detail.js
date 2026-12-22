// 详情面板：修改前后 → 正文上下文 → 长段对照 → 合规/冲突/来源
import {
  state,
  dom,
  REVIEW_LABELS,
  EXECUTION_LABELS,
  ACTION_LABELS,
  TYPE_LABELS,
  LOCATION_LABELS,
  BASIS_LABELS,
  RISK_LABELS,
  VISIBILITY_LABELS,
  APPROVAL_LABELS,
  PLATFORM_LABELS,
  SENSITIVE_PLACEHOLDER,
  RULE_SOURCE_LABELS,
  basisLabel,
} from "./state.js";
import { diffTexts } from "./diff.js";
import {
  element,
  clear,
  formatNumber,
  displayValue,
  applyHangingIndent,
  isSensitiveHidden,
  sectionHeading,
  showEmpty,
  paragraphLineNumber,
  chapterTitleById,
} from "./shared.js";

function eventTitle(event) {
  return event.problem.category.secondary
    || event.problem.category.primary
    || event.source.raw_type
    || "校对事件";
}

export function renderDetail() {
  clear(dom.eventDetail);
  const event = state.event;
  if (!event) {
    showEmpty(dom.eventDetail, "选择一条校对事件", "查看修改前后内容、正文定位与来源对照。", false);
    return;
  }

  const hidden = isSensitiveHidden(event);
  const header = element("header", "detail-header");
  const headingLine = element("div", "detail-heading-line");
  const headingGroup = element("div");
  headingGroup.append(
    element("p", "eyebrow", event.problem.category.primary || "未分类"),
    element("h2", "", eventTitle(event)),
  );
  header.dataset.eid = event.eid;
  headingLine.append(headingGroup, element("span", "type-badge", TYPE_LABELS[event.type] || event.type));
  header.append(headingLine);
  header.append(element("p", "detail-description", hidden
    ? "此事件包含敏感内容，原文、上下文与处理说明已默认隐藏。"
    : event.problem.description || "未记录修改理由。"));
  const tagsText = event.problem.tags.filter((tag) => tag !== "保留" && tag !== "敏感保留");
  if (tagsText.length) {
    const tags = element("div", "detail-tags");
    for (const tag of tagsText) tags.append(element("span", "tag", tag));
    header.append(tags);
  }
  dom.eventDetail.append(header, renderReviewStrip(event));

  if (event.compliance) dom.eventDetail.append(renderSensitivePanel(event, hidden));
  if (event.type === "short") {
    dom.eventDetail.append(renderChangeSection(event, hidden), renderContextSection(event, hidden));
    if (typeof event.reference_text === "string" && event.reference_text.trim() !== "") {
      dom.eventDetail.append(renderReferenceSection(event, hidden));
    }
  } else if (event.compare_id) {
    // 长段对照是整段证据，「修改前后」才是这一处到底改了什么：先给改动，再给整段
    dom.eventDetail.append(
      renderChangeSection(event, hidden),
      renderContextSection(event, hidden),
      renderCompareSection(event, hidden),
    );
  } else {
    dom.eventDetail.append(renderNoticeSection("对照内容", "此事件没有关联的长段对照文件。"));
  }

  if (event.compliance) dom.eventDetail.append(renderComplianceSection(event, hidden));
  if (event.conflict) dom.eventDetail.append(renderConflictSection(event.conflict));
  dom.eventDetail.append(renderSourceSection(event));
}

function renderReviewStrip(event) {
  const strip = element("dl", "review-strip");
  const fields = [
    ["审阅状态", REVIEW_LABELS[event.review.status] || event.review.status],
    ["执行状态", EXECUTION_LABELS[event.execution.status] || event.execution.status],
    ["修改动作", ACTION_LABELS[event.change.action] || event.change.action],
    ["正文定位", LOCATION_LABELS[event.location.status] || event.location.status],
  ];
  for (const [label, value] of fields) {
    const field = element("div", "review-field");
    field.append(element("dt", "", label), element("dd", "", value));
    strip.append(field);
  }
  return strip;
}

function renderSensitivePanel(event, hidden) {
  const panel = element("section", "sensitive-panel");
  const copy = element("div");
  copy.append(
    element("h3", "", `敏感内容 · 风险${RISK_LABELS[event.compliance.risk_level] || event.compliance.risk_level}`),
    element("p", "", hidden ? "原文、上下文与处理说明未写入当前页面。" : "已在当前会话显示；保留不等于允许公开。"),
  );
  const button = element("button", "button danger compact", hidden ? "查看敏感原文" : "重新隐藏");
  button.type = "button";
  button.dataset.action = hidden ? "reveal-sensitive" : "hide-sensitive";
  panel.append(copy, button);
  return panel;
}

function renderChangeSection(event, hidden) {
  const section = element("section", "detail-section");
  section.append(sectionHeading("修改前后"));
  const beforeEmpty = !event.change.before;
  const afterEmpty = !event.change.after;
  if (beforeEmpty && afterEmpty) {
    section.append(element("div", "notice", "整段或全书级调整，正文没有对应的修改片段。"));
    return section;
  }
  const grid = element("div", beforeEmpty || afterEmpty ? "change-grid single" : "change-grid");
  // 两侧都有内容才做逐字 diff：改前的删字标删除线，改后的新字标插入线
  const operations = !hidden && !beforeEmpty && !afterEmpty ? diffTexts(event.change.before, event.change.after) : null;
  if (beforeEmpty || afterEmpty) {
    // 单侧文本：另一侧没有字可摆，给一句实话，不要拿正文冒充改前
    const placeholder = afterEmpty && event.change.action === "replace"
      ? "（删除）"
      : afterEmpty && event.change.action === "retain"
        ? "（保留原文）"
        : "（无）";
    grid.append(
      renderChangeBlock(
        "本地 / 修改前",
        hidden ? SENSITIVE_PLACEHOLDER : event.change.before || placeholder,
        "before",
        null,
        "left",
      ),
      renderChangeBlock(
        "修改后 / 当前",
        hidden ? SENSITIVE_PLACEHOLDER : event.change.after || placeholder,
        "after",
        null,
        "right",
      ),
    );
    section.append(grid);
    if (event.change.action === "replace" && afterEmpty && !hidden) {
      section.append(
        element("p", "section-note", "被删的字正文里已经不存在，改前文字取自审阅说明或起点原文。"),
      );
    } else if (event.change.action === "retain" && afterEmpty && !hidden) {
      section.append(element("p", "section-note", "保留事件：这一处有意不改，正文维持原样。"));
    }
    return section;
  }
  grid.append(
    renderChangeBlock("本地 / 修改前", hidden ? SENSITIVE_PLACEHOLDER : event.change.before, "before", hidden ? null : operations, "left"),
    renderChangeBlock("修改后 / 当前", hidden ? SENSITIVE_PLACEHOLDER : event.change.after, "after", hidden ? null : operations, "right"),
  );
  section.append(grid);
  return section;
}

function renderChangeBlock(label, value, kind, operations, side) {
  const block = element("section", `change-block change-${kind}`);
  block.append(element("div", "change-block-label", label));
  const text = element("p", "change-text");
  if (value === null || value === undefined || value === "") {
    text.append(element("span", "empty-value", "（空）"));
  } else if (operations) {
    appendDiffSide(text, operations, side);
    applyHangingIndent(text, value);
  } else {
    appendWithBreaks(text, value);
    applyHangingIndent(text, value);
  }
  block.append(text);
  return block;
}

const PARA_BREAK = "⏎";

function paragraphBreakMarker() {
  const marker = element("span", "para-break", PARA_BREAK);
  marker.title = "此处换段";
  return marker;
}

function appendWithBreaks(container, text, wrap) {
  String(text ?? "").split(PARA_BREAK).forEach((piece, index) => {
    if (index > 0) container.append(paragraphBreakMarker());
    if (piece) container.append(wrap ? wrap(piece) : document.createTextNode(piece));
  });
}

function renderContextSection(event, hidden) {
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

function officialTag() {
  const tag = element("span", "tag official-tag", "正版");
  tag.title = "正版平台或正版出版物，对照时优先采信";
  return tag;
}

function renderReferenceSection(event, hidden) {
  const section = element("section", "detail-section");
  const title = event.reference_source_id === "local_manuscript"
    ? "删前整句（本地还原）"
    : `${event.reference_label || "参照来源"}原文`;
  const heading = sectionHeading(title, basisLabel(event));
  if (event.reference_official) heading.append(officialTag());
  section.append(heading);
  const block = element("div", "change-block");
  block.append(element("p", "reference-text", hidden ? SENSITIVE_PLACEHOLDER : displayValue(event.reference_text)));
  section.append(block);
  return section;
}

function describeElided(elided) {
  if (!elided) return "";
  if (elided.head && elided.tail) return "摘录两端省略，已对齐本地对应处";
  if (elided.head) return "摘录开头省略，已对齐本地对应处";
  if (elided.tail) return "摘录结尾省略，已对齐本地对应处";
  return "";
}

function renderCompareSection(event, hidden) {
  const section = element("section", "detail-section");
  section.append(sectionHeading("长段双栏对照"));
  if (!state.compare) {
    section.append(element("div", "notice", "未读取到关联对照文件。"));
    return section;
  }

  const operations = diffTexts(state.compare.base_text || "", state.compare.reference_text || "");
  const count = (type) => operations
    .filter((operation) => operation.type === type)
    .reduce((total, operation) => total + Array.from(operation.text).length, 0);
  const added = count("insert");
  const deleted = count("delete");
  const unchanged = count("equal");
  const summary = element("div", "compare-summary");
  if (added) summary.append(element("span", "", `新增 ${formatNumber(added)} 字`));
  if (deleted) summary.append(element("span", "", `删除 ${formatNumber(deleted)} 字`));
  summary.append(element("span", "", `相同 ${formatNumber(unchanged)} 字`));
  // 摘录两端的省略号只是「还有、省略了」的记号，构建时已剥掉并把本地段对齐到同一处
  const elidedNote = describeElided(state.compare.elided);
  if (elidedNote) summary.append(element("span", "compare-elided", elidedNote));
  section.append(summary);

  const referenceTitle = `${state.compare.reference_label || "参照来源"}文本${state.compare.reference_official ? "（正版）" : ""}`;
  const grid = element("div", "compare-grid");
  if (hidden) {
    grid.append(renderCompareColumn("本地文本", null, true), renderCompareColumn(referenceTitle, null, true));
  } else {
    grid.append(
      renderCompareColumn("本地文本", operations, false, "left", state.compare.base_text),
      renderCompareColumn(referenceTitle, operations, false, "right", state.compare.reference_text),
    );
  }
  section.append(grid);
  return section;
}

function renderCompareColumn(label, operations, hidden, side, indentSource) {
  const column = element("section", "compare-column");
  column.append(element("div", "compare-label", label));
  const body = element("div", "compare-text");
  if (hidden) {
    body.textContent = SENSITIVE_PLACEHOLDER;
  } else {
    appendDiffSide(body, operations, side);
    applyHangingIndent(body, indentSource || "");
    if (!body.hasChildNodes()) body.append(element("span", "empty-value", "（此侧无文本）"));
  }
  column.append(body);
  return column;
}

function appendDiffSide(container, operations, side) {
  const markFor = (operation) => {
    if (operation.type === "delete" && side === "left") return "diff-delete";
    if (operation.type === "insert" && side === "right") return "diff-insert";
    return null;
  };
  for (const operation of operations) {
    // 另一侧独有的字不属于这一侧：不画标记也不能当正文塞进来，
    // 否则「地→的」这种一字替换两侧都会渲染成「地的」
    if (operation.type === "delete" && side !== "left") continue;
    if (operation.type === "insert" && side !== "right") continue;
    const className = markFor(operation);
    operation.text.split(PARA_BREAK).forEach((piece, index) => {
      if (index > 0) container.append(paragraphBreakMarker());
      if (!piece) return;
      if (className) container.append(element("mark", className, piece));
      else appendFoldableText(container, piece);
    });
  }
}

function appendFoldableText(container, text) {
  const characters = Array.from(text);
  if (characters.length <= 240) {
    container.append(document.createTextNode(text));
    return;
  }
  const edgeLength = 80;
  const middle = characters.slice(edgeLength, -edgeLength);
  const folded = element("span", "folded-content", middle.join(""));
  folded.hidden = true;
  const button = element("button", "fold-button", `展开相同内容 · ${formatNumber(middle.length)} 字`);
  button.type = "button";
  button.dataset.action = "toggle-fold";
  button.setAttribute("aria-expanded", "false");
  container.append(document.createTextNode(characters.slice(0, edgeLength).join("")), button, folded, document.createTextNode(characters.slice(-edgeLength).join("")));
}

function renderComplianceSection(event, hidden) {
  const compliance = event.compliance;
  const section = element("section", "detail-section");
  section.append(sectionHeading("敏感与合规", "保留原文不代表允许公开"));
  const grid = element("dl", "compliance-grid");
  const fields = [
    ["风险等级", RISK_LABELS[compliance.risk_level] || compliance.risk_level, false],
    ["处理策略", ACTION_LABELS[compliance.action] || compliance.action, false],
    ["可见范围", VISIBILITY_LABELS[compliance.visibility] || compliance.visibility, false],
    ["目标平台", PLATFORM_LABELS[compliance.target_platform] || compliance.target_platform, false],
    ["需要审批", compliance.approval_required ? "是" : "否", false],
    ["审批状态", APPROVAL_LABELS[compliance.approval_status] || compliance.approval_status, false],
    ["合规处理说明", hidden ? SENSITIVE_PLACEHOLDER : compliance.compliance_note || "未记录", true],
  ];
  for (const [label, value, full] of fields) {
    const field = element("div", `compliance-field${full ? " full" : ""}`);
    field.append(element("dt", "", label), element("dd", "", value));
    grid.append(field);
  }
  section.append(grid);
  return section;
}

function renderConflictSection(conflict) {
  const section = element("section", "detail-section");
  section.append(sectionHeading("修改冲突", conflict.id));
  const notice = element("div", "notice");
  notice.append(element("p", "", `冲突状态：${conflict.status}。相关联的事件需一并核查，不能只按前后文依次应用。`));
  if (conflict.related_event_ids.length) {
    const list = element("ul", "conflict-list");
    for (const eid of conflict.related_event_ids) list.append(element("li", "", eid));
    notice.append(list);
  }
  section.append(notice);
  return section;
}

function renderSourceSection(event) {
  const section = element("section", "detail-section");
  section.append(sectionHeading("来源与判断依据"));
  const grid = element("dl", "source-grid");
  const ruleSource = event.problem.rule_source;
  const ruleSourceLabel = RULE_SOURCE_LABELS[ruleSource] || event.reference_label || ruleSource || "未记录";
  const fields = [];
  // 原始章节与当前章节同名时不重复展示；事件里留的是记录时的章名，缺了再按 chapter_id 反查
  const originChapter = event.source.chapter || chapterTitleById(event.location.chapter_id);
  if (originChapter && originChapter !== state.chapterData?.chapter.title) {
    fields.push(["原始章节", originChapter, true]);
  }
  fields.push(["规则来源", ruleSourceLabel, false], ["判断依据", basisLabel(event), false]);
  if (event.change?.origin === "author_revision") fields.push(["改动来源", "作者改稿", false]);
  if (event.problem.reference) fields.push(["来源引用", event.problem.reference, true]);
  for (const [label, value, full] of fields) {
    const field = element("div", `source-field${full ? " full" : ""}`);
    const detail = element("dd", label === "来源引用" ? "source-reference" : "", value);
    if (label === "规则来源" && event.reference_official) detail.append(officialTag());
    field.append(element("dt", "", label), detail);
    grid.append(field);
  }
  section.append(grid);
  return section;
}

function renderNoticeSection(title, message) {
  const section = element("section", "detail-section");
  section.append(sectionHeading(title), element("div", "notice", message));
  return section;
}
