// 引擎测试入口：按业务拆分在 scripts/tests/ 下
// unit/ 为纯逻辑与固定样本（不依赖 dist/data）；integration/ 读取真实仓库数据、完整产物或执行构建
import "./tests/unit/json.test.mjs";
import "./tests/unit/hash.test.mjs";
import "./tests/unit/csv.test.mjs";
import "./tests/unit/config.test.mjs";
import "./tests/unit/meta.test.mjs";
import "./tests/unit/cli.test.mjs";
import "./tests/unit/fetch-qidian.test.mjs";
import "./tests/unit/paths.test.mjs";
import "./tests/unit/unicode.test.mjs";
import "./tests/unit/rows.test.mjs";
import "./tests/unit/schemas.test.mjs";
import "./tests/unit/locating.test.mjs";
import "./tests/unit/ops.test.mjs";
import "./tests/unit/edit.test.mjs";
import "./tests/integration/ledger.test.mjs";
import "./tests/integration/artifacts.test.mjs";
import "./tests/integration/build.test.mjs";
import "./tests/integration/edit.test.mjs";
import "./tests/integration/server.test.mjs";
import "./tests/integration/patch.test.mjs";
import "./tests/integration/trim.test.mjs";
