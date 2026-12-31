// 阅读页改写的编辑对话框：分类词表、输入收集、按能力选择写回或生成补丁
import { announce } from "../../../app/workspace/status.js";
import { COPY } from "../../../shared/labels.js";
import { devSuffix } from "../../../shared/dev-detail.js";
import { state } from "../../../app/store.js";
import {
  applyReaderEdit,
  createParagraphPatch,
  downloadPatchFile,
  fetchCategoryVocabulary,
  saveReaderPatch,
} from "../../../core/edit.js";
import { buildReaderEdit, validateEditInput } from "../../../core/edit/edit-model.js";
import type { EditInput, EditRange } from "../../../core/edit/edit-model.js";
import type { CategoryVocabulary } from "../../../../contracts/edit.ts";
import { hideTools } from "./tools.js";
import type { EditSession } from "./context.js";

export interface EditDialog {
  open(range: EditRange): void;
  close(): void;
  showError(message: string): void;
  hideError(): void;
  ensureVocabulary(): void;
  syncSecondaries(): void;
  submit(): void;
}

export function createEditDialog(session: EditSession): EditDialog {
  const { dom, signal } = session;

  function showError(message: string): void {
    dom.editError.textContent = message;
    dom.editError.hidden = false;
  }

  function hideError(): void {
    dom.editError.textContent = "";
    dom.editError.hidden = true;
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

  function ensureVocabulary(): void {
    if (session.vocabulary || session.vocabularyPromise) return;
    session.vocabularyError = null;
    session.vocabularyPromise = fetchCategoryVocabulary();
    void session.vocabularyPromise.then((value) => {
      session.vocabulary = value;
      session.vocabularyError = null;
      populatePrimaries(value);
      populateSecondaries(value, dom.editCategory.value);
      if (dom.editDialog.open && !session.current) hideError();
    }).catch((error: unknown) => {
      session.vocabularyPromise = null;
      session.vocabularyError = error instanceof Error ? error.message : String(error);
      if (dom.editDialog.open) showError(session.vocabularyError);
    });
  }

  function syncSecondaries(): void {
    if (session.vocabulary) populateSecondaries(session.vocabulary, dom.editCategory.value);
    hideError();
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

  function close(): void {
    if (dom.editDialog.open) dom.editDialog.close();
    session.current = null;
  }

  function open(range: EditRange): void {
    if (dom.editDialog.open) return;
    session.current = range;
    // 上次词表加载失败时，打开对话框即重试一次
    if (!session.vocabulary) ensureVocabulary();
    dom.editTitle.textContent = range.scope === "paragraph" ? COPY.editTitleParagraph : COPY.editTitleRange;
    if (session.mode === "patch") {
      dom.editScopeHint.textContent = range.scope === "paragraph"
        ? "这是只读站点：保存后生成待导出补丁，不会改正文。"
        : "这是只读站点：下面填这段改完的样子，保存时并进同一段补丁。";
    } else {
      dom.editScopeHint.textContent = range.scope === "paragraph"
        ? "整段改写：前后文字都按整段记录。"
        : "只改选中的文字：前后文字都按选区记录。";
    }
    dom.editReference.textContent = range.before;
    dom.editAfter.value = range.before;
    if (session.vocabularyError) showError(session.vocabularyError);
    else hideError();
    hideTools(dom);
    dom.editDialog.showModal();
    // 只把光标放到末尾，不整段选中：避免一打开就整块选中底色
    dom.editAfter.focus();
    dom.editAfter.setSelectionRange(range.before.length, range.before.length);
  }

  async function save(range: EditRange, input: EditInput): Promise<void> {
    if (session.busy) return;
    const book = state.book;
    if (!book) {
      showError("没有可编辑的书籍");
      return;
    }
    session.busy = true;
    dom.editSubmit.disabled = true;
    dom.editSubmit.textContent = COPY.editBusy;
    try {
      if (session.mode === "patch") {
        const contentVersion = state.index?.content_version;
        if (!contentVersion) {
          showError(`缺少内容版本，存不了补丁${devSuffix("index.content_version 为空")}`);
          return;
        }
        const chars = Array.from(range.paragraphText);
        const afterText = chars.slice(0, range.start).join("") + input.after + chars.slice(range.end).join("");
        const patch = createParagraphPatch({
          book: book.slug,
          chapterId: range.chapterId,
          paragraphId: range.paragraphId,
          paragraphText: range.paragraphText,
          afterText,
          contentVersion,
          category: input.category,
          subcategory: input.subcategory,
          description: input.description,
          reason: input.reason,
        });
        try {
          await saveReaderPatch(patch);
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error);
          downloadPatchFile([patch], `proofread-patch-${book.slug}-${range.paragraphId}.json`);
          showError(`存不进浏览器，已改成下载补丁文件，请手动保存${devSuffix(reason)}`);
          return;
        }
        close();
        window.getSelection()?.removeAllRanges();
        announce("已存为待导出补丁，正文没动");
        window.dispatchEvent(new CustomEvent("proofread:patch-added"));
      } else {
        await applyReaderEdit(book.slug, buildReaderEdit(range, input));
        close();
        window.getSelection()?.removeAllRanges();
        announce("已写入改写，数据已刷新");
        window.dispatchEvent(new CustomEvent("proofread:data-changed"));
      }
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
    } finally {
      session.busy = false;
      dom.editSubmit.disabled = false;
      dom.editSubmit.textContent = session.mode === "patch" ? COPY.editSubmitPatch : COPY.editSubmitServer;
    }
  }

  function submit(): void {
    if (!session.enabled) return;
    if (!session.current || session.busy) return;
    const input = inputOf();
    const validation = validateEditInput(session.current, input, state.chapterData?.events ?? []);
    if (!validation.ok) {
      showError(validation.message);
      return;
    }
    void save(session.current, input);
  }

  dom.editCancel.addEventListener("click", () => close(), { signal });
  dom.editDialog.addEventListener("close", () => {
    session.current = null;
    hideError();
  }, { signal });
  dom.editAfter.addEventListener("input", hideError, { signal });
  dom.editCategory.addEventListener("change", syncSecondaries, { signal });

  return { open, close, showError, hideError, ensureVocabulary, syncSecondaries, submit };
}
