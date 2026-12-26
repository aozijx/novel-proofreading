// 阅读页 · 敏感内容确认弹窗的入口
import { dom, setReaderPendingSensitive } from "./store.js";

export function requestSensitive(eid?: string | null): void {
  setReaderPendingSensitive(eid || null);
  dom.sensitiveDialog.returnValue = "cancel";
  dom.sensitiveDialog.showModal();
}
