// 渲染层：只负责把 state 变成 DOM，不发起请求
import {
  state,
  dom,
  announce,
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
  numberFormatter,
  basisLabel,
  RULE_SOURCE_LABELS,
} from "./state.js";
import { diffTexts } from "./diff.js";

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

function clear(node) {
  node.replaceChildren();
}

function formatNumber(value) {
  return numberFormatter.format(value ?? 0);
}

function truncate(text, limit = 84) {
  const characters = Array.from(text || "");
  return characters.length > limit ? `${characters.slice(0, limit).join("")}…` : characters.join("");
}

function categoryLabel(event) {
  const { primary, secondary } = event.problem.category;
  return [primary || "未分类", secondary].filter(Boolean).join(" / ");
}

function eventTitle(event) {
  return event.problem.category.secondary
    || event.problem.category.primary
    || event.source.raw_type
    || "校对事件";
}

function reviewBadge(status) {
  return element("span", `status-badge status-${status}`, REVIEW_LABELS[status] || status);
}

function isSensitiveHidden(event) {
  return Boolean(event.compliance) && !state.revealed.has(event.eid);
}

export function chapterHash(chapterId, slug = state.book.slug) {
  return `#/book/${encodeURIComponent(slug)}/chapter/${encodeURIComponent(chapterId)}`;
}

export function unassignedHash(slug = state.book.slug) {
  return `#/book/${encodeURIComponent(slug)}/unassigned`;
}

export function eventHash(eid) {
  const base = state.scope === "unassigned"
    ? unassignedHash()
    : chapterHash(state.chapterData.chapter.id);
  return `${base}/event/${encodeURIComponent(eid)}`;
}

export function renderAll() {
  renderBook();
  renderStats();
  renderVolumes();
  renderChapterHeader();
  renderEventList();
  renderDetail();
}

function renderBook() {
  clear(dom.bookSelect);
  for (const book of state.books) {
    const option = element("option", "", book.title);
    option.value = book.slug;
    dom.bookSelect.append(option);
  }
  dom.bookSelect.value = state.book.slug;
  dom.bookTitle.textContent = state.book.title;
  dom.bookAuthor.textContent = `${state.book.author} · ${formatNumber(state.index.stats.chapters)} 章`;
  dom.bookAuthor.title = `数据版本 ${state.index.data_version}`;
  dom.bookCoverButton.hidden = false;
  renderCover(state.book);
}

// 封面只有两条路：有图就放图，没图或图挂了都落到书名首字。占位字由构建算好，前端不写死
function renderCover(book) {
  const showFallback = () => {
    dom.bookCover.hidden = true;
    dom.bookCover.removeAttribute("src");
    dom.bookCoverFallback.hidden = false;
    dom.bookCoverFallback.textContent = book.cover_text || Array.from(book.title)[0] || "书";
  };
  const showImage = (src) => {
    dom.bookCover.alt = "封面";
    dom.bookCover.onerror = showFallback;
    dom.bookCover.src = src;
    dom.bookCover.hidden = false;
    dom.bookCoverFallback.hidden = true;
  };
  if (book.cover) showImage(book.cover);
  else showFallback();
}

function renderStats() {
  clear(dom.bookStats);
  const entries = [
    ["校对事件", state.index.stats.events],
    ["待复核", state.index.stats.needs_review],
    ["定位待确认", state.index.stats.unresolved],
    ["敏感事件", state.index.stats.sensitive],
  ];
  for (const [label, value] of entries) {
    // 0 的项不占版面，只保留事件总数，避免侧栏被一排 0 撑满
    if (label !== "校对事件" && !value) continue;
    const group = element("div", "stat-item");
    group.append(element("dt", "", label), element("dd", "", formatNumber(value)));
    dom.bookStats.append(group);
  }
}

function renderVolumes() {
  clear(dom.volumeList);
  if (state.volumes.length === 0) {
    dom.volumeList.append(element("p", "loading-copy", "本书没有卷章目录。"));
  }
  for (const volume of state.volumes) {
    const details = element("details", "volume-group");
    details.open = volume.id === state.currentVolumeId;
    const summary = element("summary");
    summary.append(
      element("span", "volume-title", volume.title),
      element("span", "volume-count", `${formatNumber(volume.chapters.length)} 章`),
    );
    const chapterList = element("div", "chapter-list");
    // 只在展开时生成章节链接：480 章的目录一次全建会有万余个节点
    const fillChapters = () => {
      if (chapterList.childElementCount > 0) return;
      const fragment = document.createDocumentFragment();
      for (const chapter of volume.chapters) {
        const link = element("a", "chapter-link");
        link.href = chapterHash(chapter.id);
        link.title = chapter.title;
        if (state.chapterData?.chapter.id === chapter.id) {
          link.classList.add("active");
          link.setAttribute("aria-current", "page");
        }
        const count = element("span", `chapter-event-count${chapter.event_count ? " has-events" : ""}`, chapter.event_count ? String(chapter.event_count) : "");
        count.setAttribute("aria-label", `${chapter.event_count} 条事件`);
        link.append(element("span", "chapter-link-title", chapter.title), count);
        fragment.append(link);
      }
      chapterList.append(fragment);
    };
    details.addEventListener("toggle", () => {
      if (details.open) fillChapters();
    });
    if (details.open) fillChapters();
    details.append(summary, chapterList);
    dom.volumeList.append(details);
  }

  const count = state.index.unassigned_events?.length || 0;
  dom.unassignedLink.hidden = count === 0;
  dom.unassignedLink.href = unassignedHash();
  dom.unassignedLink.classList.toggle("active", state.scope === "unassigned");
  if (state.scope === "unassigned") dom.unassignedLink.setAttribute("aria-current", "page");
  else dom.unassignedLink.removeAttribute("aria-current");
  dom.unassignedCount.textContent = formatNumber(count);
}

function renderChapterHeader() {
  clear(dom.chapterMeta);
  clear(dom.chapterPager);
  if (state.scope === "unassigned") {
    dom.chapterKicker.textContent = "全书 · 未分配定位";
    dom.chapterTitle.textContent = "未分章事件";
    dom.chapterMeta.append(element("span", "", `${formatNumber(state.events.length)} 条事件`));
    return;
  }
  if (!state.chapterData) {
    dom.chapterKicker.textContent = "事件列表";
    dom.chapterTitle.textContent = "没有可展示的章节";
    return;
  }

  const { chapter, paragraphs } = state.chapterData;
  const volume = state.volumes.find((candidate) => candidate.id === chapter.volume_id);
  dom.chapterKicker.textContent = volume?.title || chapter.volume_id;
  dom.chapterTitle.textContent = chapter.title;
  dom.chapterMeta.append(
    element("span", "", `${formatNumber(state.events.length)} 条事件`),
    element("span", "", `${formatNumber(paragraphs.length)} 段正文`),
  );

  const chapters = state.volumes.flatMap((item) => item.chapters);
  const currentIndex = chapters.findIndex((item) => item.id === chapter.id);
  const previous = chapters[currentIndex - 1];
  const next = chapters[currentIndex + 1];
  if (previous) {
    const link = element("a", "", "← 上一章");
    link.href = chapterHash(previous.id);
    link.title = previous.title;
    dom.chapterPager.append(link);
  }
  if (next) {
    const link = element("a", "", "下一章 →");
    link.href = chapterHash(next.id);
    link.title = next.title;
    dom.chapterPager.append(link);
  }
}

function displayValue(value) {
  return value === null || value === undefined || value === "" ? "（空）" : value;
}

// 列表预览从半句起头时，段首空白与悬空的收尾标点不占位置；正文与 diff 不受影响
function previewValue(value) {
  if (typeof value !== "string") return value;
  return value
    .replace(/^[\s\u3000]+/, "")
    .replace(/^[。，、；：！？…」』”’）】》〉]+/, "");
}

// 段首缩进只在显示层抵消：文本原样交出，diff 入参与构建统计口径一致
function leadingIndent(value) {
  if (typeof value !== "string") return 0;
  const match = value.match(/^[\s\u3000]+/);
  return match ? match[0].length : 0;
}

function applyHangingIndent(node, value) {
  const lead = leadingIndent(value);
  if (lead === 0) return;
  node.classList.add("hanging-indent");
  node.style.textIndent = `-${lead}em`;
}

export function renderEventList() {
  clear(dom.eventList);
  if (state.events.length === 0) {
    showEmpty(dom.eventList, "本章没有校对事件", "可从左侧目录选择带事件数量的章节。", true);
    return;
  }

  for (const event of state.events) {
    const hidden = isSensitiveHidden(event);
    const link = element("a", "event-item");
    link.href = eventHash(event.eid);
    link.setAttribute("role", "listitem");
    link.dataset.eid = event.eid;
    if (event.compliance) link.classList.add("sensitive");
    if (state.event?.eid === event.eid) {
      link.classList.add("active");
      link.setAttribute("aria-current", "page");
    }

    const topLine = element("div", "event-item-topline");
    topLine.append(element("span", "category-label", categoryLabel(event)));
    topLine.append(reviewBadge(event.review.status));
    link.append(topLine);

    if (hidden) {
      link.append(element("p", "event-long-preview", SENSITIVE_PLACEHOLDER));
    } else if (event.type === "short") {
      const before = previewValue(event.change.before);
      const after = previewValue(event.change.after);
      if (!before && !after) {
        link.append(element("p", "event-long-preview", truncate(event.problem.description || "整段调整，无对应正文片段", 60)));
      } else if (!before || !after) {
        link.append(element("p", "event-long-preview", truncate(displayValue(before || after), 60)));
      } else {
        const preview = element("div", "event-change-preview");
        preview.append(
          element("span", "preview-text preview-old", truncate(displayValue(before), 60)),
          element("span", "preview-arrow", "→"),
          element("span", "preview-text", truncate(displayValue(after), 60)),
        );
        link.append(preview);
      }
    } else {
      link.append(element("p", "event-long-preview", truncate(event.problem.description || "查看长段双栏对照", 76)));
    }

    const footer = element("div", "event-item-footer");
    const listTags = event.problem.tags.filter((tag) => tag !== "保留" && tag !== "敏感保留").slice(0, 2);
    const source = element("span", "event-source", listTags.join(" · "));
    source.title = `来源：${event.source.origin} 第 ${event.source.row} 行`;
    const markerText = event.compliance
      ? "敏感内容"
      : event.location.status === "unresolved"
        ? "定位待确认"
        : TYPE_LABELS[event.type] || event.type;
    footer.append(source, element("span", event.compliance ? "sensitive-mini-label" : "", markerText));
    link.append(footer);
    dom.eventList.append(link);
  }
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

function sectionHeading(title, note) {
  const heading = element("div", "section-heading");
  heading.append(element("h3", "", title));
  if (note) heading.append(element("span", "section-note", note));
  return heading;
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
    const placeholder = event.change.action === "replace" && afterEmpty ? "（删除）" : "（无）";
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
    text.textContent = value;
    applyHangingIndent(text, value);
  }
  block.append(text);
  return block;
}

function renderContextSection(event, hidden) {
  const section = element("section", "detail-section");
  section.append(sectionHeading("正文上下文"));
  if (hidden) {
    section.append(element("div", "notice", SENSITIVE_PLACEHOLDER));
    return section;
  }

  const paragraph = state.chapterData?.paragraphs.find((candidate) => candidate.pid === event.location.pid);
  if (event.location.status === "located" && paragraph && event.location.span) {
    const block = element("blockquote", "context-block");
    if (event.location.deletion) {
      appendDeletionText(block, paragraph.text, event.location.deletion);
    } else {
      appendHighlightedText(block, paragraph.text, event.location.span);
    }
    section.append(block);
    const [start, end] = event.location.span;
    const caption = element("p", "location-caption", `第 ${paragraph.source_line} 行`);
    caption.title = `${paragraph.pid} · span [${start}, ${end}) · occurrence ${event.location.occurrence ?? "—"}`;
    section.append(caption);
  } else {
    const notice = element("div", "notice");
    notice.append(element("p", "", event.location.chapter_id
      ? "本条没有落到具体段落，按章级记录，可在来源清单里核对。"
      : "全书级记录，不绑定具体段落，改前文字见上方「修改前」。"));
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

function renderReferenceSection(event, hidden) {
  const section = element("section", "detail-section");
  const title = `${event.reference_label || "参照来源"}原文`;
  section.append(sectionHeading(title, basisLabel(event)));
  const block = element("div", "change-block");
  block.append(element("p", "reference-text", hidden ? SENSITIVE_PLACEHOLDER : displayValue(event.reference_text)));
  section.append(block);
  return section;
}

function renderCompareSection(event, hidden) {
  const section = element("section", "detail-section");
  section.append(sectionHeading("长段双栏对照"));
  if (!state.compare) {
    section.append(element("div", "notice", "未读取到关联对照文件。"));
    return section;
  }

  const summary = element("div", "compare-summary");
  const { added, deleted, unchanged } = state.compare.diff_summary;
  if (added) summary.append(element("span", "", `新增 ${formatNumber(added)} 字`));
  if (deleted) summary.append(element("span", "", `删除 ${formatNumber(deleted)} 字`));
  summary.append(element("span", "", `相同 ${formatNumber(unchanged)} 字`));
  section.append(summary);

  const referenceTitle = `${state.compare.reference_label || "参照来源"}文本`;
  const grid = element("div", "compare-grid");
  if (hidden) {
    grid.append(renderCompareColumn("本地文本", null, true), renderCompareColumn(referenceTitle, null, true));
  } else {
    const operations = diffTexts(state.compare.base_text || "", state.compare.reference_text || "");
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
  for (const operation of operations) {
    if (operation.type === "equal") {
      appendFoldableText(container, operation.text);
    } else if (operation.type === "delete" && side === "left") {
      container.append(element("mark", "diff-delete", operation.text));
    } else if (operation.type === "insert" && side === "right") {
      container.append(element("mark", "diff-insert", operation.text));
    }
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
  // 原始章节与当前章节同名时不重复展示
  if (event.source.chapter && event.source.chapter !== state.chapterData?.chapter.title) {
    fields.push(["原始章节", event.source.chapter, true]);
  }
  fields.push(["规则来源", ruleSourceLabel, false], ["判断依据", basisLabel(event), false]);
  if (event.problem.reference) fields.push(["来源引用", event.problem.reference, true]);
  for (const [label, value, full] of fields) {
    const field = element("div", `source-field${full ? " full" : ""}`);
    field.append(element("dt", "", label), element("dd", label === "来源引用" ? "source-reference" : "", value));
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

function showEmpty(container, title, copy, compact) {
  clear(container);
  const empty = element("div", `empty-state${compact ? " compact" : ""}`);
  empty.append(element("h2", "", title), element("p", "", copy));
  container.append(empty);
}

export function renderError(error) {
  announce(`载入失败：${error.message}`);
  showEmpty(dom.eventList, "暂时无法读取事件", "请检查静态服务和 JSON 分片后重试。", true);
  clear(dom.eventDetail);
  const panel = element("section", "error-state");
  const retry = element("button", "button danger", "重新载入");
  retry.type = "button";
  retry.dataset.action = "retry";
  panel.append(element("h2", "", "数据载入失败"), element("p", "", error.message), retry);
  dom.eventDetail.append(panel);
}


