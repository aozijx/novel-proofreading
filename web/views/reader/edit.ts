// 阅读视图 · 阅读页改写：选区入口、浮动按钮与编辑对话框
import { announce } from "../../app/workspace/status.js";
import { state } from "../../app/store.js";
import { applyReaderEdit, fetchCategoryVocabulary, isLocalEditMode } from "../../core/edit-client.js";
import { buildReaderEdit, validateEditInput } from "../../core/edit-model.js";
import { element } from "../../shared/dom.js";
import type { EditInput, EditRange } from "../../core/edit-model.js";
import type { CategoryVocabulary } from "../../../shared/contracts/edit.ts";
import type { ReaderDom } from "./dom.js";

export interface ReaderEditController {
  close(): void;
}

interface ToolButton {
  label: string;
  run(): void;
}

function closestParagraph(node: Node | null): HTMLElement | null {
  const target = node instanceof Element ? node : node?.parentElement ?? null;
  return target?.closest<HTMLElement>(".reader-paragraph") ?? null;
}

function paragraphTextOf(paragraphId: string): string | null {
  const paragraphs = state.chapterData?.text?.paragraphs ?? [];
  return paragraphs.find((item) => item.pid === paragraphId)?.text ?? null;
}

// 用 Range 从段落起点到选区端点取文本，按码点计数；DOM 文本与权威正文对不上时返回 null
function offsetAt(paragraph: HTMLElement, container: Node, offset: number, max: number): number | null {
  try {
    const before = document.createRange();
    before.selectNodeContents(paragraph);
    before.setEnd(container, offset);
    const count = Array.from(before.toString()).length;
    return count >= 0 && count <= max ? count : null;
  } catch {
    return null;
  }
}

// 浮动按钮贴在选区下方，超出视口时改到上方，并夹在窗口内
function placeTools(tools: HTMLElement, anchor: DOMRect): void {
  const width = tools.offsetWidth;
  const height = tools.offsetHeight;
  const margin = 8;
  let left = anchor.left;
  let top = anchor.bottom + 6;
  if (top + height + margin > window.innerHeight) top = anchor.top - height - 6;
  left = Math.min(Math.max(margin, left), Math.max(margin, window.innerWidth - width - margin));
  top = Math.min(Math.max(margin, top), Math.max(margin, window.innerHeight - height - margin));
  tools.style.left = `${left}px`;
  tools.style.top = `${top}px`;
}

export function createReaderEdit(dom: ReaderDom, signal: AbortSignal): ReaderEditController {
  if (!isLocalEditMode()) return { close: () => {} };

  let vocabulary: CategoryVocabulary | null = null;
  let vocabularyPromise: Promise<CategoryVocabulary> | null = null;
  let vocabularyError: string | null = null;
  let current: EditRange | null = null;
  let busy = false;
  let selectionFrame = 0;

  function showError(message: string): void {
    dom.editError.textContent = message;
    dom.editError.hidden = false;
  }

  function hideError(): void {
    dom.editError.textContent = "";
    dom.editError.hidden = true;
  }

  function hideTools(): void {
    dom.editTools.hidden = true;
    dom.editTools.replaceChildren();
  }

  function showTools(buttons: readonly ToolButton[], anchor: DOMRect): void {
    dom.editTools.replaceChildren();
    for (const item of buttons) {
      const button = element("button", "reader-edit-button", item.label);
      button.type = "button";
      // 不让按钮按下时抢走焦点、把选区收掉；点击仍用已记下的选区信息
      button.addEventListener("mousedown", (event) => event.preventDefault(), { signal });
      button.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        item.run();
      }, { signal });
      dom.editTools.append(button);
    }
    dom.editTools.hidden = false;
    placeTools(dom.editTools, anchor);
  }

  function populatePrimaries(value: CategoryVocabulary): void {
    dom.editCategory.replaceChildren(new Option("请选择分类", ""));
    for (const item of value.primaries) dom.editCategory.append(new Option(item.label, item.code));
    dom.editSubcategory.replaceChildren(new Option("不指定", ""));
  }

  function populateSecondaries(value: CategoryVocabulary, primary: string): void {
    const previous = dom.editSubcategory.value;
    dom.editSubcategory.replaceChildren(new Option("不指定", ""));
    for (const item of value.secondaries) {
      if (item.parent === primary) dom.editSubcategory.append(new Option(item.label, item.code));
    }
    const exists = Array.from(dom.editSubcategory.options).some((option) => option.value === previous);
    dom.editSubcategory.value = exists ? previous : "";
  }

  function loadVocabulary(): void {
    if (vocabulary || vocabularyPromise) return;
    vocabularyPromise = fetchCategoryVocabulary();
    void vocabularyPromise.then((value) => {
      vocabulary = value;
      vocabularyError = null;
      populatePrimaries(value);
      populateSecondaries(value, dom.editCategory.value);
      if (dom.editDialog.open && !current) hideError();
    }).catch((error: unknown) => {
      vocabularyPromise = null;
      vocabularyError = error instanceof Error ? error.message : String(error);
      if (dom.editDialog.open) showError(vocabularyError);
    });
  }

  function inputOf(): EditInput {
    return {
      after: dom.editAfter.value,
      category: dom.editCategory.value,
      subcategory: dom.editSubcategory.value,
      description: dom.editDescription.value,
      reason: dom.editReason.value,
    };
  }

  function closeDialog(): void {
    if (dom.editDialog.open) dom.editDialog.close();
    current = null;
  }

  function openDialog(range: EditRange): void {
    if (dom.editDialog.open) return;
    current = range;
    dom.editTitle.textContent = range.scope === "paragraph" ? "编辑整段" : "改写选区";
    dom.editScopeHint.textContent = range.scope === "paragraph"
      ? "整段编辑：原文（reference）与改写后（after）都按整段记录。"
      : "仅改写选中的文字：原文（reference）与改写后（after）都按选区记录。";
    dom.editReference.textContent = range.before;
    dom.editAfter.value = range.before;
    if (vocabularyError) showError(vocabularyError);
    else hideError();
    hideTools();
    dom.editDialog.showModal();
    // 只把光标放到末尾，不整段选中：避免一打开就整块选中底色
    dom.editAfter.focus();
    dom.editAfter.setSelectionRange(range.before.length, range.before.length);
  }

  async function save(range: EditRange, input: EditInput): Promise<void> {
    if (busy) return;
    const book = state.book;
    if (!book) {
      showError("当前没有可编辑的书籍。");
      return;
    }
    busy = true;
    dom.editSubmit.disabled = true;
    dom.editSubmit.textContent = "正在写入并重建…";
    try {
      await applyReaderEdit(book.slug, buildReaderEdit(range, input));
      closeDialog();
      window.getSelection()?.removeAllRanges();
      announce("已写入改写并重建数据。");
      window.dispatchEvent(new CustomEvent("proofread:data-changed"));
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
    } finally {
      busy = false;
      dom.editSubmit.disabled = false;
      dom.editSubmit.textContent = "保存并写入";
    }
  }

  function updateFromSelection(): void {
    if (dom.editDialog.open) return;
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) {
      hideTools();
      return;
    }
    const range = selection.getRangeAt(0);
    if (!dom.content.contains(range.startContainer) || !dom.content.contains(range.endContainer)) {
      hideTools();
      return;
    }
    const startParagraph = closestParagraph(range.startContainer);
    const endParagraph = closestParagraph(range.endContainer);
    if (!startParagraph || startParagraph !== endParagraph) {
      hideTools();
      return;
    }
    if (startParagraph.dataset.masked === "true") {
      hideTools();
      return;
    }
    const paragraphId = startParagraph.dataset.pid;
    const paragraphText = paragraphId ? paragraphTextOf(paragraphId) : null;
    const chapterId = state.chapterRef?.id;
    if (!paragraphId || paragraphText === null || !chapterId) {
      hideTools();
      return;
    }
    const chapterTitle = state.chapterData?.chapter.title ?? "";
    const chars = Array.from(paragraphText);
    const base: EditRange = {
      chapterId,
      chapterTitle,
      paragraphId,
      paragraphText,
      start: 0,
      end: chars.length,
      before: paragraphText,
      scope: "paragraph",
    };

    // 只认段内选中文字：点进段落（折叠光标）不弹编辑入口
    if (range.collapsed) {
      hideTools();
      return;
    }

    const start = offsetAt(startParagraph, range.startContainer, range.startOffset, chars.length);
    const end = offsetAt(startParagraph, range.endContainer, range.endOffset, chars.length);
    if (start === null || end === null || start >= end) {
      hideTools();
      return;
    }
    const before = chars.slice(start, end).join("");
    if (before !== selection.toString()) {
      hideTools();
      return;
    }
    const rangeInfo: EditRange = { ...base, start, end, before, scope: "range" };
    const rect = range.getBoundingClientRect();
    showTools([
      { label: "改写选区", run: () => openDialog(rangeInfo) },
      { label: "编辑整段", run: () => openDialog(base) },
    ], rect);
  }

  function scheduleSelectionUpdate(): void {
    if (selectionFrame) return;
    selectionFrame = requestAnimationFrame(() => {
      selectionFrame = 0;
      updateFromSelection();
    });
  }

  document.addEventListener("selectionchange", scheduleSelectionUpdate, { signal });
  dom.main.addEventListener("scroll", hideTools, { passive: true, signal });
  window.addEventListener("resize", hideTools, { signal });
  window.addEventListener("hashchange", () => {
    closeDialog();
    hideTools();
  }, { signal });

  dom.editCancel.addEventListener("click", () => closeDialog(), { signal });
  dom.editDialog.addEventListener("close", () => {
    current = null;
    hideError();
  }, { signal });
  dom.editAfter.addEventListener("input", hideError, { signal });
  dom.editCategory.addEventListener("change", () => {
    if (vocabulary) populateSecondaries(vocabulary, dom.editCategory.value);
    hideError();
  }, { signal });
  dom.editForm.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!current || busy) return;
    const input = inputOf();
    const validation = validateEditInput(current, input, state.chapterData?.events ?? []);
    if (!validation.ok) {
      showError(validation.message);
      return;
    }
    void save(current, input);
  }, { signal });

  loadVocabulary();
  hideTools();

  return {
    close: closeDialog,
  };
}
