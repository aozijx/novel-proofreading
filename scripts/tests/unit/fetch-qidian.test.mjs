// 外部脚本：起点抓取脚本的纯函数（不触网）
import test from "node:test";
import assert from "node:assert/strict";
import { bookIdOf, cleanName, formatTimestamp, pageData, paragraphs } from "../../../scripts/fetch_qidian.mjs";

test("fetch_qidian：书号、文件名清洗、段落切分与时间格式", () => {
  assert.equal(bookIdOf(1010696881), 1010696881);
  assert.equal(bookIdOf("https://m.qidian.com/book/1010696881/catalog/"), 1010696881);
  assert.throws(() => bookIdOf("abc"), /认不出起点书号/);

  assert.equal(cleanName(" 第一章: 风/起? "), "第一章_风_起");
  assert.equal(cleanName("///"), "无题");

  assert.deepEqual(
    paragraphs("<p>　　甲<p> 乙 <p><p>丙"),
    ["\u3000\u3000甲", "\u3000\u3000乙", "\u3000\u3000丙"],
  );

  const html = '<script id="vite-plugin-ssr_pageContext" type="application/json">'
    + '{"pageContext":{"pageProps":{"pageData":{"chapterInfo":{"content":"<p>甲"}}}}}</script>';
  assert.equal(pageData(html).chapterInfo.content, "<p>甲");
  assert.throws(() => pageData("<html></html>"), /页面里没有 pageContext/);

  assert.equal(formatTimestamp(new Date(2026, 11, 27, 9, 5, 3)), "2026-12-27 09:05:03");
});
