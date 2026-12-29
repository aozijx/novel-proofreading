// 路由类型：统一应用下阅读/审阅两种模式与未分章范围
export type ViewMode = "read" | "review";
export type ReviewScope = "chapter" | "unassigned";

export type RouteInfo =
  | { kind: "root"; slug: null; chapterId: null; unassigned: false; eventId: null; mode: "review" }
  | { kind: "book"; slug: string; chapterId: null; unassigned: false; eventId: null; mode: ViewMode }
  | { kind: "chapter"; slug: string; chapterId: string; unassigned: false; eventId: string | null; mode: ViewMode }
  | { kind: "unassigned"; slug: string; chapterId: null; unassigned: true; eventId: string | null; mode: "review" };
