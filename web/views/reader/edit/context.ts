// 阅读页改写的共享会话状态：一个阅读视图一份，模块之间只通过这个对象传递
import type { CategoryVocabulary } from "../../../../contracts/edit.ts";
import type { EditRange } from "../../../core/edit/edit-model.js";
import type { ReaderDom } from "../dom.js";

export type EditMode = "server" | "patch" | "off";

export interface EditSession {
  dom: ReaderDom;
  signal: AbortSignal;
  enabled: boolean;
  disposed: boolean;
  mode: EditMode;
  // 分类词表：成功缓存、失败保留原因，下次打开对话框再试
  vocabulary: CategoryVocabulary | null;
  vocabularyPromise: Promise<CategoryVocabulary> | null;
  vocabularyError: string | null;
  // 当前正在编辑的选区或整段
  current: EditRange | null;
  busy: boolean;
  selectionFrame: number;
}

export function createSession(dom: ReaderDom, signal: AbortSignal): EditSession {
  return {
    dom,
    signal,
    enabled: false,
    disposed: false,
    mode: "off",
    vocabulary: null,
    vocabularyPromise: null,
    vocabularyError: null,
    current: null,
    busy: false,
    selectionFrame: 0,
  };
}
