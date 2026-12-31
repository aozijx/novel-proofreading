// 阅读视图 DOM 引用
import { requireElements } from "../../shared/dom.js";

export interface ReaderDom {
  view: HTMLElement;
  main: HTMLElement;
  chapterKicker: HTMLElement;
  chapterTitle: HTMLElement;
  chapterPager: HTMLElement;
  tools: HTMLElement;
  chapterPagerEnd: HTMLElement;
  content: HTMLElement;
  issues: HTMLElement;
  issuesView: HTMLElement;
  chapterEventCount: HTMLElement;
  chapterEvents: HTMLElement;
  inspector: HTMLElement;
  settingsPanel: HTMLElement;
  settingsBody: HTMLElement;
  editTools: HTMLElement;
  editDialog: HTMLDialogElement;
  editForm: HTMLFormElement;
  editTitle: HTMLElement;
  editModeHint: HTMLElement;
  editDevHint: HTMLElement;
  editScopeHint: HTMLElement;
  editReference: HTMLElement;
  editAfter: HTMLTextAreaElement;
  editCategory: HTMLSelectElement;
  editSubcategory: HTMLSelectElement;
  editDescription: HTMLTextAreaElement;
  editReason: HTMLInputElement;
  editError: HTMLElement;
  editSubmit: HTMLButtonElement;
  editCancel: HTMLButtonElement;
  revertDialog: HTMLDialogElement;
  revertForm: HTMLFormElement;
  revertScope: HTMLElement;
  revertDevHint: HTMLElement;
  revertError: HTMLElement;
  revertSubmit: HTMLButtonElement;
  revertCancel: HTMLButtonElement;
}

export function queryReaderDom(): ReaderDom {
  return requireElements<ReaderDom>({
    view: ".reader-view",
    main: "#reader-main",
    chapterKicker: "#chapter-kicker",
    chapterTitle: "#chapter-title",
    chapterPager: "#chapter-pager",
    tools: "#reader-tools",
    chapterPagerEnd: "#chapter-pager-end",
    content: "#reader-content",
    issues: "#issues-panel",
    issuesView: "#issues-view",
    chapterEventCount: "#chapter-event-count",
    chapterEvents: "#chapter-events",
    inspector: "#event-inspector",
    settingsPanel: "#reader-settings",
    settingsBody: "#reader-settings-body",
    editTools: "#reader-edit-tools",
    editDialog: "#edit-dialog",
    editForm: "#edit-form",
    editTitle: "#edit-title",
    editModeHint: "#edit-mode-hint",
    editDevHint: "#edit-dev-hint",
    editScopeHint: "#edit-scope-hint",
    editReference: "#edit-reference",
    editAfter: "#edit-after",
    editCategory: "#edit-category",
    editSubcategory: "#edit-subcategory",
    editDescription: "#edit-description",
    editReason: "#edit-reason",
    editError: "#edit-error",
    editSubmit: "#edit-submit",
    editCancel: "#edit-cancel",
    revertDialog: "#revert-dialog",
    revertForm: "#revert-form",
    revertScope: "#revert-scope",
    revertDevHint: "#revert-dev-hint",
    revertError: "#revert-error",
    revertSubmit: "#revert-submit",
    revertCancel: "#revert-cancel",
  });
}
