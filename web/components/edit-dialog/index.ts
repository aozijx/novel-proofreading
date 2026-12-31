// 阅读页改写与撤销：应用级对话框，阅读视图与审阅视图共用同一套入口与流程
import { templatesFromHTML } from "../../shared/templates.js";
import editDialogHtml from "./index.html?raw";
import { announce } from "../../app/workspace/status.js";
import { state } from "../../app/store.js";
import { COPY } from "../../shared/labels.js";
import { saveErrorCopy } from "../../shared/errors.js";
import { devNote, devSuffix } from "../../shared/dev-detail.js";
import {
  writeText,
  updateEvent,
  canWriteText,
  createDeleteEventPatch,
  createTextPatch,
  createUpdateEventPatch,
  currentWriteCapabilities,
  writeMode,
  downloadPatchFile,
  fetchCategoryVocabulary,
  restoreText,
  deleteEvent,
  savePatch,
} from "../../core/write.js";
import { buildTextChange, validateEventUpdate, validateTextInput } from "../../core/write/text-model.js";
import { eventTitle } from "../../core/event-model.js";
import type { TextInput, TextRange } from "../../core/write/text-model.js";
import type { CategoryVocabulary } from "../../../contracts/write.ts";
import type { ProofEvent } from "../../types.js";

type DialogMode = "server" | "patch";

const templates = templatesFromHTML(["edit-dialog-template", "edit-revert-template", "edit-drop-template"], editDialogHtml);

interface EditDialogDom {
  dialog: HTMLDialogElement;
  form: HTMLFormElement;
  title: HTMLElement;
  modeHint: HTMLElement;
  devHint: HTMLElement;
  scopeHint: HTMLElement;
  reference: HTMLElement;
  after: HTMLTextAreaElement;
  category: HTMLSelectElement;
  subcategory: HTMLSelectElement;
  description: HTMLTextAreaElement;
  reason: HTMLInputElement;
  error: HTMLElement;
  submit: HTMLButtonElement;
  cancel: HTMLButtonElement;
  revertDialog: HTMLDialogElement;
  revertForm: HTMLFormElement;
  revertScope: HTMLElement;
  revertError: HTMLElement;
  revertSubmit: HTMLButtonElement;
  revertCancel: HTMLButtonElement;
  dropDialog: HTMLDialogElement;
  dropForm: HTMLFormElement;
  dropNote: HTMLElement;
  dropScope: HTMLElement;
  dropError: HTMLElement;
  dropSubmit: HTMLButtonElement;
  dropCancel: HTMLButtonElement;
}

export interface EditDialogHooks {
  // 打开前收起浮动工具条：选区触发时避免两套入口叠在一起
  onBeforeOpen?: () => void;
}

let dialogHost: HTMLElement | null = null;
let dom: EditDialogDom | null = null;
type EditTarget =
  | { kind: "text"; range: TextRange }
  | { kind: "event"; event: ProofEvent };

let mode: DialogMode = "patch";
let current: EditTarget | null = null;
let busy = false;
let vocabulary: CategoryVocabulary | null = null;
let vocabularyPromise: Promise<CategoryVocabulary> | null = null;
let vocabularyError: string | null = null;

let revertPending: string | null = null;
let reverting = false;
let dropPending: ProofEvent | null = null;
let dropping = false;

function requireElement<T extends Element>(root: ParentNode, selector: string): T {
  const node = root.querySelector<T>(selector);
  if (!node) throw new Error(`改写对话框缺少 ${selector}`);
  return node;
}

function createDom(root: HTMLElement): EditDialogDom {
  return {
    dialog: requireElement<HTMLDialogElement>(root, "#edit-dialog"),
    form: requireElement<HTMLFormElement>(root, "#edit-form"),
    title: requireElement(root, "#edit-title"),
    modeHint: requireElement(root, "#edit-mode-hint"),
    devHint: requireElement(root, "#edit-dev-hint"),
    scopeHint: requireElement(root, "#edit-scope-hint"),
    reference: requireElement(root, "#edit-reference"),
    after: requireElement<HTMLTextAreaElement>(root, "#edit-after"),
    category: requireElement<HTMLSelectElement>(root, "#edit-category"),
    subcategory: requireElement<HTMLSelectElement>(root, "#edit-subcategory"),
    description: requireElement<HTMLTextAreaElement>(root, "#edit-description"),
    reason: requireElement<HTMLInputElement>(root, "#edit-reason"),
    error: requireElement(root, "#edit-error"),
    submit: requireElement<HTMLButtonElement>(root, "#edit-submit"),
    cancel: requireElement<HTMLButtonElement>(root, "#edit-cancel"),
    revertDialog: requireElement<HTMLDialogElement>(root, "#revert-dialog"),
    revertForm: requireElement<HTMLFormElement>(root, "#revert-form"),
    revertScope: requireElement(root, "#revert-scope"),
    revertError: requireElement(root, "#revert-error"),
    revertSubmit: requireElement<HTMLButtonElement>(root, "#revert-submit"),
    revertCancel: requireElement<HTMLButtonElement>(root, "#revert-cancel"),
    dropDialog: requireElement<HTMLDialogElement>(root, "#drop-dialog"),
    dropForm: requireElement<HTMLFormElement>(root, "#drop-form"),
    dropNote: requireElement(root, "#drop-note"),
    dropScope: requireElement(root, "#drop-scope"),
    dropError: requireElement(root, "#drop-error"),
    dropSubmit: requireElement<HTMLButtonElement>(root, "#drop-submit"),
    dropCancel: requireElement<HTMLButtonElement>(root, "#drop-cancel"),
  };
}

function showError(message: string): void {
  if (!dom) return;
  dom.error.textContent = message;
  dom.error.hidden = false;
}

function hideError(): void {
  if (!dom) return;
  dom.error.textContent = "";
  dom.error.hidden = true;
}

function showRevertError(message: string): void {
  if (!dom) return;
  dom.revertError.textContent = message;
  dom.revertError.hidden = false;
}

function hideRevertError(): void {
  if (!dom) return;
  dom.revertError.textContent = "";
  dom.revertError.hidden = true;
}

function populatePrimaries(value: CategoryVocabulary): void {
  if (!dom) return;
  dom.category.replaceChildren(new Option("请选择分类", ""));
  for (const item of value.primaries) dom.category.append(new Option(item.label, item.code));
  dom.subcategory.replaceChildren(new Option("不指定", ""));
}

function populateSecondaries(value: CategoryVocabulary, primary: string): void {
  if (!dom) return;
  const previous = dom.subcategory.value;
  dom.subcategory.replaceChildren(new Option("不指定", ""));
  for (const item of value.secondaries) {
    if (item.parent === primary) dom.subcategory.append(new Option(item.label, item.code));
  }
  const exists = Array.from(dom.subcategory.options).some((option) => option.value === previous);
  dom.subcategory.value = exists ? previous : "";
}

function ensureVocabulary(): void {
  if (vocabulary || vocabularyPromise) return;
  vocabularyError = null;
  vocabularyPromise = fetchCategoryVocabulary();
  void vocabularyPromise.then((value) => {
    vocabulary = value;
    vocabularyError = null;
    populatePrimaries(value);
    if (dom) populateSecondaries(value, dom.category.value);
    applyEventPrefill();
    if (dom?.dialog.open && !current) hideError();
  }).catch((error: unknown) => {
    vocabularyPromise = null;
    vocabularyError = error instanceof Error ? error.message : String(error);
    if (dom?.dialog.open) showError(vocabularyError);
  });
}

// 替换记录的对话框把旧记录的分类与说明带进来：词表晚到时就等词表就绪再回填
function applyEventPrefill(): void {
  if (!dom || !current || current.kind !== "event" || !vocabulary) return;
  const { primary, secondary } = current.event.problem.category;
  const primaryOption = vocabulary.primaries.find((item) => item.label === (primary ?? ""));
  if (!primaryOption) return;
  dom.category.value = primaryOption.code;
  populateSecondaries(vocabulary, primaryOption.code);
  const secondaryOption = vocabulary.secondaries.find((item) => item.label === (secondary ?? ""));
  if (secondaryOption && secondaryOption.parent === primaryOption.code) dom.subcategory.value = secondaryOption.code;
}

function inputOf(): TextInput {
  return {
    after: dom?.after.value ?? "",
    category: dom?.category.value ?? "",
    subcategory: dom?.subcategory.value ?? "",
    description: dom?.description.value ?? "",
    reason: dom?.reason.value ?? "",
  };
}

function closeEdit(): void {
  if (dom?.dialog.open) dom.dialog.close();
  current = null;
}

function closeDrop(): void {
  dom?.dropDialog.close();
}

function showDropError(message: string): void {
  if (!dom) return;
  dom.dropError.textContent = message;
  dom.dropError.hidden = false;
}

function hideDropError(): void {
  if (!dom) return;
  dom.dropError.textContent = "";
  dom.dropError.hidden = true;
}

function closeRevert(): void {
  if (dom?.revertDialog.open) dom.revertDialog.close();
  revertPending = null;
}

function setHintTexts(target: EditTarget): void {
  if (!dom) return;
  const patchMode = mode === "patch";
  if (target.kind === "event") {
    dom.title.textContent = COPY.editTitleEvent;
    dom.modeHint.textContent = patchMode
      ? "这是只读站点：改动先存成待导出补丁，回到本机再导入。"
      : "保存后会直接改正文，并替换这条记录。";
    dom.scopeHint.textContent = "改的是这一条：保存后替换原记录，不会新增记录。";
    dom.devHint.textContent = devNote(patchMode
      ? "导入命令：npm run engine -- import-patch <文件> --write（替换记录按原记录更新）"
      : "");
    dom.devHint.hidden = dom.devHint.textContent === "";
    dom.submit.textContent = patchMode ? COPY.editSubmitPatch : COPY.editSubmitServer;
    return;
  }
  const range = target.range;
  dom.title.textContent = range.scope === "paragraph" ? COPY.editTitleParagraph : COPY.editTitleRange;
  dom.modeHint.textContent = patchMode
    ? "这是只读站点：改动先存成待导出补丁，回到本机再导入。"
    : "保存后会直接改正文，并记下改动前后的文字。";
  dom.scopeHint.textContent = range.scope === "paragraph"
    ? "整段改写：前后文字都按整段记录。"
    : "只改选中的文字：前后文字都按选区记录。";
  // 只读站点要告诉用户补丁怎么带走，其余写入细节不展示
  dom.devHint.textContent = devNote(patchMode
    ? "导入命令：npm run engine -- import-patch <文件> --write（补丁按整段合并保存）"
    : "");
  dom.devHint.hidden = dom.devHint.textContent === "";
  dom.submit.textContent = patchMode ? COPY.editSubmitPatch : COPY.editSubmitServer;
}

function ensureDialog(): EditDialogDom {
  if (dom) return dom;
  if (!dialogHost) {
    dialogHost = document.createElement("edit-dialog");
    document.body.append(dialogHost);
  }
  for (const id of ["edit-dialog-template", "edit-revert-template", "edit-drop-template"] as const) {
    dialogHost.append(templates[id].content.cloneNode(true));
  }
  dom = createDom(dialogHost);
  const dialog = dom;

  dialog.cancel.addEventListener("click", () => closeEdit());
  dialog.dialog.addEventListener("close", () => {
    current = null;
    hideError();
  });
  dialog.after.addEventListener("input", () => {
    hideError();
    syncCompareHeight();
  });
  dialog.category.addEventListener("change", () => {
    if (vocabulary) populateSecondaries(vocabulary, dialog.category.value);
    hideError();
  });
  dialog.form.addEventListener("submit", (event) => {
    event.preventDefault();
    submit();
  });
  dialog.revertCancel.addEventListener("click", () => closeRevert());
  dialog.revertDialog.addEventListener("close", () => {
    revertPending = null;
  });
  dialog.revertForm.addEventListener("submit", (event) => {
    event.preventDefault();
    void submitRevert();
  });
  dialog.dropCancel.addEventListener("click", () => closeDrop());
  dialog.dropDialog.addEventListener("close", () => {
    dropPending = null;
    hideDropError();
  });
  dialog.dropForm.addEventListener("submit", (event) => {
    event.preventDefault();
    void submitDrop();
  });
  return dom;
}

// 改前、改后两栏用同一套高度规则：取两侧内容高度里更高的那个，再夹到 min/max 之间，一起设成同一个值
function syncCompareHeight(): void {
  const dialog = dom;
  if (!dialog) return;
  const { reference, after } = dialog;
  reference.style.height = "";
  after.style.height = "";
  const style = getComputedStyle(after);
  const min = Number.parseFloat(style.minHeight) || 0;
  const max = Number.parseFloat(style.maxHeight) || Number.POSITIVE_INFINITY;
  const content = Math.max(reference.scrollHeight, after.scrollHeight);
  const height = `${Math.round(Math.min(Math.max(content, min), max))}px`;
  reference.style.height = height;
  after.style.height = height;
}

export function editDialogOpen(): boolean {
  return Boolean(dom?.dialog.open);
}

export function closeEditDialogs(): void {
  closeEdit();
  closeRevert();
  closeDrop();
}

function openTarget(target: EditTarget, hooks: EditDialogHooks): void {
  const dialog = ensureDialog();
  if (dialog.dialog.open) return;
  if (!canWriteText()) {
    announce("当前不能改写正文");
    return;
  }
  mode = currentWriteCapabilities()?.mode === "server" ? "server" : "patch";
  current = target;
  if (!vocabulary) ensureVocabulary();
  setHintTexts(target);
  dialog.category.value = "";
  populateSecondaries(vocabulary ?? { version: 0, primaries: [], secondaries: [] }, "");
  dialog.description.value = "";
  dialog.reason.value = "";
  if (target.kind === "event") {
    const { change, problem } = target.event;
    dialog.reference.textContent = change.before || "（空）";
    dialog.after.value = change.after ?? "";
    dialog.description.value = problem.description;
    applyEventPrefill();
  } else {
    dialog.reference.textContent = target.range.before;
    dialog.after.value = target.range.before;
  }
  if (vocabularyError) showError(vocabularyError);
  else hideError();
  hooks.onBeforeOpen?.();
  dialog.dialog.showModal();
  syncCompareHeight();
  // 只把光标放到末尾，不整段选中：避免一打开就整块选中底色
  dialog.after.focus();
  const end = dialog.after.value.length;
  dialog.after.setSelectionRange(end, end);
}

export function openEditDialog(range: TextRange, hooks: EditDialogHooks = {}): void {
  openTarget({ kind: "text", range }, hooks);
}

export function openEventEditDialog(event: ProofEvent, hooks: EditDialogHooks = {}): void {
  openTarget({ kind: "event", event }, hooks);
}

export function openRevertDialog(event: ProofEvent, hooks: EditDialogHooks = {}): void {
  const dialog = ensureDialog();
  if (dialog.revertDialog.open) return;
  revertPending = event.eid;
  dialog.revertScope.textContent = `「${event.change.before || "（空）"}」→「${event.change.after || "（空）"}」`;
  hideRevertError();
  dialog.revertSubmit.disabled = false;
  dialog.revertSubmit.textContent = COPY.revertSubmit;
  hooks.onBeforeOpen?.();
  dialog.revertDialog.showModal();
}

function eventParagraphText(event: ProofEvent): string {
  const pid = event.location.pid ?? "";
  return state.chapterData?.text?.paragraphs.find((item) => item.pid === pid)?.text ?? "";
}

// 补丁存不进浏览器时退成下载文件，保证改动不丢
async function saveEventPatchOrDownload(event: ProofEvent, patch: ReturnType<typeof createUpdateEventPatch>): Promise<string | null> {
  const book = state.book;
  if (!book) throw new Error("没有可编辑的书籍");
  try {
    await savePatch(patch);
    return null;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    downloadPatchFile([patch], `proofread-update-event-${event.eid}.json`);
    return `存不进浏览器，已改成下载补丁文件，请手动保存${devSuffix(reason)}`;
  }
}

async function submit(): Promise<void> {
  const dialog = dom;
  if (!dialog || !current || busy) return;
  const input = inputOf();
  const book = state.book;
  if (!book) {
    showError("没有可编辑的书籍");
    return;
  }
  const target = current;
  const validation = target.kind === "event"
    ? validateEventUpdate(target.event, eventParagraphText(target.event), input, state.chapterData?.events ?? [])
    : validateTextInput(target.range, input, state.chapterData?.events ?? []);
  if (!validation.ok) {
    showError(validation.message);
    return;
  }
  busy = true;
  dialog.submit.disabled = true;
  dialog.submit.textContent = COPY.editBusy;
  try {
    if (mode === "patch") {
      const contentVersion = state.index?.content_version;
      if (!contentVersion) {
        showError(`缺少内容版本，存不了补丁${devSuffix("index.content_version 为空")}`);
        return;
      }
      if (target.kind === "event") {
        const event = target.event;
        const location = event.location;
        const patch = createUpdateEventPatch({
          book: book.slug,
          contentVersion,
          eventId: event.eid,
          chapterId: location.chapter_id ?? state.chapterRef?.id ?? "",
          paragraphId: location.pid ?? "",
          before: event.change.before ?? "",
          after: input.after,
          category: input.category,
          subcategory: input.subcategory,
          description: input.description,
          reason: input.reason,
        });
        const failed = await saveEventPatchOrDownload(event, patch);
        if (failed) {
          showError(failed);
          return;
        }
        closeEdit();
        window.getSelection()?.removeAllRanges();
        announce("已存为待导出补丁，正文没动");
        window.dispatchEvent(new CustomEvent("proofread:patch-added"));
      } else {
        const range = target.range;
        const chars = Array.from(range.paragraphText);
        const afterText = chars.slice(0, range.start).join("") + input.after + chars.slice(range.end).join("");
        const patch = createTextPatch({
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
          await savePatch(patch);
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error);
          downloadPatchFile([patch], `proofread-patch-${book.slug}-${range.paragraphId}.json`);
          showError(`存不进浏览器，已改成下载补丁文件，请手动保存${devSuffix(reason)}`);
          return;
        }
        closeEdit();
        window.getSelection()?.removeAllRanges();
        announce("已存为待导出补丁，正文没动");
        window.dispatchEvent(new CustomEvent("proofread:patch-added"));
      }
    } else if (target.kind === "event") {
      await updateEvent(book.slug, {
        event_id: target.event.eid,
        after: input.after,
        category: input.category,
        subcategory: input.subcategory,
        description: input.description,
        reason: input.reason,
      });
      closeEdit();
      window.getSelection()?.removeAllRanges();
      announce("已替换这条记录，数据已刷新");
      window.dispatchEvent(new CustomEvent("proofread:data-changed"));
    } else {
      await writeText(book.slug, buildTextChange(target.range, input));
      closeEdit();
      window.getSelection()?.removeAllRanges();
      announce("已写入改写，数据已刷新");
      window.dispatchEvent(new CustomEvent("proofread:data-changed"));
    }
  } catch (error) {
    showError(saveErrorCopy(error));
  } finally {
    busy = false;
    dialog.submit.disabled = false;
    dialog.submit.textContent = mode === "patch" ? COPY.editSubmitPatch : COPY.editSubmitServer;
  }
}

export function openDropDialog(event: ProofEvent, hooks: EditDialogHooks = {}): void {
  const dialog = ensureDialog();
  if (dialog.dropDialog.open) return;
  const readerEdit = event.problem.tags.includes("阅读页改写");
  const landed = event.execution.status === "applied" || event.execution.status === "verified";
  const patchMode = writeMode() === "patch";
  dropPending = event;
  dialog.dropNote.textContent = patchMode
    ? readerEdit || landed ? COPY.dropNotePatchRestore : COPY.dropNotePatch
    : readerEdit ? COPY.dropNoteRestore : landed ? COPY.dropNoteApplied : COPY.dropNote;
  dialog.dropScope.textContent = `「${eventTitle(event)}」·「${event.change.before || "（空）"}」→「${event.change.after || "（空）"}」`;
  hideDropError();
  dialog.dropSubmit.disabled = false;
  dialog.dropSubmit.textContent = patchMode ? COPY.dropSubmitPatch : COPY.dropSubmit;
  hooks.onBeforeOpen?.();
  dialog.dropDialog.showModal();
}

async function submitDrop(): Promise<void> {
  const dialog = dom;
  const event = dropPending;
  const book = state.book;
  if (!dialog || !event || !book || dropping) return;
  const eventId = event.eid;
  dropping = true;
  dialog.dropSubmit.disabled = true;
  dialog.dropSubmit.textContent = COPY.editBusy;
  hideDropError();
  try {
    if (writeMode() === "patch") {
      await saveDroppedPatch(event);
      dialog.dropDialog.close();
      announce("已存为待导出的一步，正文没动");
      window.dispatchEvent(new CustomEvent("proofread:patch-added"));
      return;
    }
    const result = await deleteEvent(book.slug, eventId);
    dialog.dropDialog.close();
    announce(result.applied > 0 ? "已删除这条记录，数据已刷新" : "没有改动");
    window.dispatchEvent(new CustomEvent("proofread:data-changed"));
  } catch (error) {
    showDropError(saveErrorCopy(error));
  } finally {
    dropping = false;
    dialog.dropSubmit.disabled = false;
    dialog.dropSubmit.textContent = writeMode() === "patch" ? COPY.dropSubmitPatch : COPY.dropSubmit;
  }
}

// patch 模式删除：把「删这条」存成待导出的一步，正文此刻不动，导入时由引擎执行同一套删除
async function saveDroppedPatch(event: ProofEvent): Promise<void> {
  const book = state.book;
  if (!book) throw new Error("没有可编辑的书籍");
  const contentVersion = state.index?.content_version;
  if (!contentVersion) throw new Error(`缺少内容版本，存不了补丁${devSuffix("index.content_version 为空")}`);
  const location = event.location;
  const paragraphId = location.kind === "single" || location.kind === "deletion"
    ? location.pid
    : location.kind === "multi"
      ? location.parts[0]?.pid ?? ""
      : "";
  const patch = createDeleteEventPatch({
    book: book.slug,
    contentVersion,
    eventId: event.eid,
    chapterId: state.chapterRef?.id ?? "",
    paragraphId,
    before: event.change.before ?? "",
    after: event.change.after ?? "",
  });
  try {
    await savePatch(patch);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    downloadPatchFile([patch], `proofread-drop-${event.eid}.json`);
    throw new Error(`存不进浏览器，已改成下载补丁文件，请手动保存${devSuffix(reason)}`);
  }
}

async function submitRevert(): Promise<void> {
  const dialog = dom;
  const eventId = revertPending;
  const book = state.book;
  if (!dialog || !eventId || !book || reverting) return;
  reverting = true;
  dialog.revertSubmit.disabled = true;
  dialog.revertSubmit.textContent = COPY.editBusy;
  hideRevertError();
  try {
    await restoreText(book.slug, eventId);
    dialog.revertDialog.close();
    announce("已撤销改写，数据已刷新");
    window.dispatchEvent(new CustomEvent("proofread:data-changed"));
  } catch (error) {
    showRevertError(saveErrorCopy(error));
  } finally {
    reverting = false;
    dialog.revertSubmit.disabled = false;
    dialog.revertSubmit.textContent = COPY.revertSubmit;
  }
}
