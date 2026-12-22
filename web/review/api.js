// 审阅页数据访问：缓存由页面状态持有，取数规则走 core/data-client.js
import { state } from "./state.js";
import { createDataClient } from "../core/data-client.js";
import { parseRoute } from "../core/route.js";

const client = createDataClient(state.cache);

export const fetchJSON = (path) => client.get(path);
export const fetchJSONFresh = (path) => client.fresh(path);
export { parseRoute };
