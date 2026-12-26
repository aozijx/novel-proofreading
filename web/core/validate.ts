// 运行时数据校验统一入口：载入 dist/data 的 JSON 时在边界检查结构并归一化可选字段
export { parseCatalog, parseIndex } from "./validate/catalog.js";
export { parseChapterData, parseTextPayload, parseVolume } from "./validate/chapter.js";
export { parseEvent, parseEvents } from "./validate/event.js";
export type { JsonObject } from "./validate/shared.js";
