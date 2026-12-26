// 路由类型：四选一的显式形态，避免「字段都可选」带来的猜测
export type ReviewScope = "chapter" | "unassigned";

export type RouteInfo =
  | { kind: "root"; slug: null; chapterId: null; unassigned: false; eventId: null }
  | { kind: "book"; slug: string; chapterId: null; unassigned: false; eventId: null }
  | { kind: "chapter"; slug: string; chapterId: string; unassigned: false; eventId: string | null }
  | { kind: "unassigned"; slug: string; chapterId: null; unassigned: true; eventId: string | null };
