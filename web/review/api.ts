// 数据访问：缓存由页面状态持有，取数规则走 core/data-client.js；返回值由 core/validate.js 校验
import { state } from "./state.js";
import { createDataClient } from "../core/data-client.js";
import { parseRoute } from "../core/route.js";

const client = createDataClient(state.cache);

export const fetchJSON = (path: string, signal?: AbortSignal): Promise<unknown> => (
  signal ? client.get(path, { signal }) : client.get(path)
);
export const fetchJSONFresh = (path: string, signal?: AbortSignal): Promise<unknown> => (
  signal ? client.fresh(path, { signal }) : client.fresh(path)
);
export { parseRoute };
