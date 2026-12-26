// 用 Vite 把审阅页入口打成单文件脚本，供 engine/build/single_page.py 内联。
// 直接复用 Vite 的 TS 编译、?raw 模板导入与模块打包，避免 Python 侧再维护一套模块顺序。
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { build } from "vite";

const projectRoot = fileURLToPath(new URL("..", import.meta.url));
const webRoot = resolve(projectRoot, "web");

const result = await build({
  configFile: false,
  root: webRoot,
  logLevel: "silent",
  build: {
    write: false,
    target: "baseline-widely-available",
    minify: false,
    rollupOptions: {
      input: resolve(webRoot, "review/app.ts"),
      output: {
        format: "es",
        inlineDynamicImports: true,
      },
    },
  },
});

const output = Array.isArray(result) ? result[0] : result;
const chunk = output.output.find((item) => item.type === "chunk");
if (!chunk) throw new Error("Vite 未生成审阅页脚本块");
process.stdout.write(chunk.code);
