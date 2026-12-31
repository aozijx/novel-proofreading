// 事件行动区：阅读视图与审阅视图同一套按钮、同一套顺序与文案，差异只在跳转目标
import { element } from "../shared/dom.js";
import { chapterHash } from "../app/router.js";
import { isSensitiveHidden, state } from "../app/store.js";
import { isLocated } from "../core/event-model.js";
import { canApplyEdit, canRevertEdit } from "../core/edit.js";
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
  const editable = canApplyEdit();

  // 改写过的条目只给撤销，不再给编辑：避免同一条事件被改写两次
  if (!readerEdit) {
    const edit = actionButton("编辑", "edit-event", event, "button");
    if (!located) {
      edit.disabled = true;
      edit.title = "这一条没有可唯一定位的正文，改不了";
    } else if (!editable) {
      edit.disabled = true;
      edit.title = "当前是只读模式，不能改写正文";
    }
    actions.append(edit);
  }

  if (located) {
    const locate = actionButton("定位正文", "locate-event", event);
    locate.title = mode === "review" ? "到阅读页跳到这一处" : "在正文里跳到这一处";
    actions.append(locate);
  }

  if (readerEdit && canRevertEdit()) actions.append(actionButton("撤销改写", "revert-edit", event));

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
