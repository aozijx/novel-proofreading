# 扩展指南

## 新增校对类型

一级分类已定为 9 类，新增类型通常在已有的一级分类下增加二级分类。只需修改 `src/engine/ledger/category_map.json`：

```json
"labels": {
  "secondary": { "platform_ban": "平台禁词" }
},
"secondary_parent": {
  "platform_ban": "sensitive"
}
```

随后在 `events.csv` 中填写 `sensitive,platform_ban`。构建与校验会自动识别，无需修改代码；`node src/engine/cli/main.ts check tables` 会自检词表并核对二级码的一级归属，归属错误时直接报错。

## 新增列

向 CSV 增加列不会中断构建（表头检查只要求字段齐备，允许多出列）。若该列需要输出到 JSON，则需在 `src/engine/proofread/events.ts` 的 `makeEvent` 中添加映射，并同步 `src/engine/validate/schemas/event.schema.json`（对象一律 `additionalProperties: false`，多一个键即报错）。

## 新增书目

新建 `<书名>/`，放入正文、`book.json`、`ledger/`、`review/`（有参照本时再加 `reference/`），执行 `npm run build:data`（或 `node src/engine/cli/main.ts build <书名>`）。`books.json` 会自动收录（扫描 `*/book.json`）。书目配置字段见 `src/engine/validate/schemas/book.schema.json`，参照来源写在 `book.json` 的 `reference_sources`。`volume_pattern` 与 `extra_chapter_pattern` 按 JS RegExp 语法书写，不支持 `(?i)` 等行首内联标志（忽略大小写用 `[Aa]` 这类字符类）；`volume_pattern` 只匹配行首（match 语义），`extra_chapter_pattern` 按任意位置匹配。

## 新增参照来源

在 `book.json` 的 `reference_sources` 中添加 `"qidian_x": {"label": "起点新版", "official": false}`，事件中的 `reference_source` 填写该键即可；参照本原件放于 `reference/qidian_x/`（目录名使用同一键），只读，不参与构建。网文正版与实体出版版可以并存，两者均可标注 `official: true`，通过 `label` 区分。
