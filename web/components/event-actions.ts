// 事件行动区：阅读视图与审阅视图同一套按钮、同一套顺序与文案，差异只在跳转目标
import { element } from "../shared/dom.js";
import { chapterHash } from "../app/router.js";
import { isSensitiveHidden, state } from "../app/store.js";
import { isLocated } from "../core/event-model.js";
import { canWriteText, canDeleteEvent, canRestoreText, writeMode } from "../core/write.js";
import type { ProofEvent } from "../types.js";

export type EventActionsMode = "read" | "review";

function actionButton(label: string, action: string, event: ProofEvent, className = "button secondary"): HTMLButtonElement {
  const button = element("button", className, label);
  button.type = "button";
  button.dataset.action = action;
  button.dataset.eid = event.eid;
  return button;
}

export function renderEventActions(event: ProofEvent, mode: EventActionsMode): HTMLElement {
  const actions = element("div", "event-actions");
  const located = isLocated(event);
  const readerEdit = event.problem.tags.includes("阅读页改写");
  const hidden = isSensitiveHidden(event);
  const editable = canWriteText();

  // 改写过的条目只给撤销，不再给编辑：避免同一条事件被改写两次
  if (!readerEdit) {
    const edit = actionButton("编辑", "edit-event", event, "button");
    if (!located) {
      edit.disabled = true;
      edit.title = "这一条没有可唯一定位的正文，改不了";
    } else if (event.location.kind === "deletion") {
      edit.disabled = true;
      edit.title = "这条记录是删字，改不了；先删掉这条再改写";
    } else if (event.location.kind === "multi") {
      edit.disabled = true;
      edit.title = "跨段记录暂时改不了";
    } else if (!editable) {
      edit.disabled = true;
      edit.title = "当前是只读模式，不能改写正文";
    }
    actions.append(edit);
  }

  // 审阅视图不给「定位正文」：这里点它也只是跳去阅读视图同一处，和下面的换视图入口重复
  if (mode === "read" && located) {
    const locate = actionButton("定位正文", "locate-event", event);
    locate.title = "在正文里跳到这一处";
    actions.append(locate);
  }

  if (readerEdit && canRestoreText()) {
    const revert = actionButton("撤销改写", "revert-edit", event);
    revert.title = "把正文改回原文，并删掉这条改写记录与它的审阅状态";
    actions.append(revert);
  }

  // 存错的记录可以直接删掉：已经落到正文的改动会先改回原文，不留半截
  if (canDeleteEvent()) {
    const landed = event.execution.status === "applied" || event.execution.status === "verified";
    const patchMode = writeMode() === "patch";
    const drop = actionButton("删除这条", "drop-event", event, "button danger");
    // 没有写服务时删除只能存成待导出的一步，提示要说清此刻正文不动
    drop.title = patchMode
      ? readerEdit || landed
        ? "存成待导出的一步，导入时把正文改回原文并删掉这条记录"
        : "存成待导出的一步，导入时删掉这条记录与它的审阅状态"
      : readerEdit || landed
        ? "把正文改回原文，并删掉这条记录与它的审阅状态"
        : "删掉这条记录与它的审阅状态，正文不再标出这一处";
    actions.append(drop);
  }

  if (event.compliance) {
    actions.append(actionButton(hidden ? "查看敏感原文" : "重新隐藏", hidden ? "request-sensitive" : "hide-sensitive", event,
      hidden ? "button danger" : "button secondary"));
  }

  const book = state.book;
  const chapterId = state.chapterRef?.id;
  if (book && chapterId) {
    const cross = element("a", "button secondary", mode === "read" ? "在审阅视图打开" : "在阅读页打开");
    cross.href = chapterHash(book.slug, chapterId, mode === "read" ? "review" : "read", event.eid);
    actions.append(cross);
  }

  return actions;
}
