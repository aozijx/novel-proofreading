"""抓起点手机版免费章，按目录序号逐章落盘。

仓库里不再保存这批正文（176 章、1.5 MB）：只留目录索引与抓取说明，需要原文时现场重抓。

**书的信息只写在 `book.json` 里**，不散落在命令行和本文件：

    "qidian": {
      "book_id": 1010696881,          # 必填：起点书号，也可以写整条链接
      "source_dir": "reference/qidian", # 落盘目录，相对书目录；默认 reference/qidian
      "free_only": true,              # 默认 true：只抓 sS=1 的免费章
      "delay": 1.2                    # 每章间隔秒数
    }

用法（按书抓，读 `book.json`）：

    python3 scripts/fetch_qidian.py 穷鬼的上下两千年
    python3 scripts/fetch_qidian.py qiong-gui --limit 3     # 也可用 slug
    python3 scripts/fetch_qidian.py --all-books            # 所有配了 qidian 的书

临时抓某本没进配置的书（书号或链接都行）：

    python3 scripts/fetch_qidian.py 1010696881 /tmp/qd --limit 3

落盘格式（与 2026-12-19 那批逐字节一致）：
    <序号:03d>_<章名>.txt   首行章名，空一行，之后每段一行、段首两个全角空格
    index.csv              序号,卷,章名,章id,免费,字数,发布
    manifest.json          书号/书名/章数/免费数/成功数/抓取时间

默认只取 `sS=1`（免费、正文完整）；VIP 章正文被截断，一律跳过，不留半截文本——
`--all` 只是给「想看看截断成什么样」的人用，别拿它做校勘。抓出来的 `*.txt` 在 .gitignore 里。
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import time
import urllib.request
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
UA = ("Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) "
      "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.0 Mobile/15E148 Safari/604.1")
CATALOG = "https://m.qidian.com/book/{book_id}/catalog/"
CHAPTER = "https://m.qidian.com/chapter/{book_id}/{chapter_id}/"
CONTEXT_RE = re.compile(
    r'<script id="vite-plugin-ssr_pageContext" type="application/json">(.*?)</script>', re.S)


def fetch(url: str, retries: int = 3, pause: float = 1.0) -> str:
    last = None
    for attempt in range(retries):
        try:
            request = urllib.request.Request(url, headers={
                "User-Agent": UA,
                "Accept-Language": "zh-CN,zh;q=0.9",
                "Referer": "https://m.qidian.com/",
            })
            with urllib.request.urlopen(request, timeout=20) as response:
                return response.read().decode("utf-8", "ignore")
        except Exception as error:  # noqa: BLE001 - 网络错误一律重试
            last = error
            time.sleep(pause * (attempt + 1))
    raise SystemExit(f"抓取失败：{url}（{last}）")


def page_data(html: str, depth: int = 3) -> dict:
    matched = CONTEXT_RE.search(html)
    if not matched:
        raise SystemExit("页面里没有 pageContext，站点结构可能变了")
    node = json.loads(matched.group(1))["pageContext"]
    for _ in range(depth):
        node = node.get("pageProps") or node
        node = node.get("pageData") or node
    return node


def clean_name(name: str) -> str:
    return re.sub(r'[\\/:*?"<>|\s]+', "_", name).strip("_") or "无题"


def paragraphs(content: str) -> list[str]:
    """把 <p>　　xxx<p>　　yyy 拆成段：去标签、去首尾空白，再统一补两个全角空格。

    起点个别段落段首多一个半角空格（`　　”` 前多一空格），属落盘噪声，一概抹平；
    文字、标点一字不动，与 2026-12-19 那批逐字节一致。
    """
    pieces = (re.sub(r"<[^>]+>", "", piece).strip() for piece in content.split("<p>"))
    return ["\u3000\u3000" + piece for piece in pieces if piece]


def book_id_of(value) -> int:
    """书号可以是 1010696881、也可以是网页链接，统一取其中的数字串。"""
    matched = re.search(r"(\d{6,})", str(value))
    if not matched:
        raise SystemExit(f"认不出起点书号：{value!r}（写书号或书籍链接都行）")
    return int(matched.group(1))


def load_books() -> list[tuple[Path, dict]]:
    """仓库里所有带 qidian 配置的 book.json。"""
    books = []
    for path in sorted(REPO.glob("*/book.json")):
        config = json.loads(path.read_text(encoding="utf-8"))
        if config.get("qidian"):
            books.append((path.parent, config))
    return books


def resolve_book(name: str) -> tuple[Path, dict, dict]:
    """按目录名、书名或 slug 找书。"""
    books = load_books()
    for directory, config in books:
        if name in (directory.name, config.get("title"), config.get("slug")):
            qidian = config["qidian"]
            if qidian.get("note"):
                raise SystemExit(f"{config.get('title')}：{qidian['note']}")
            return directory, config, qidian
    known = "、".join((config.get("title") or directory.name) for directory, config in books)
    raise SystemExit(f"没有这本书的 qidian 配置：{name}（已配置：{known or '无'}）")


def crawl(book_id: int, out: Path, *, free_only: bool, limit: int, delay: float,
          skip_existing: bool) -> None:
    out.mkdir(parents=True, exist_ok=True)

    catalog = page_data(fetch(CATALOG.format(book_id=book_id)))
    book_name = catalog.get("bookName", "")
    rows: list[dict] = []
    chapters: list[tuple[int, str, dict]] = []
    order = 0
    for volume in catalog.get("vs", []):
        for chapter in volume.get("cs", []):
            order += 1
            rows.append({
                "序号": order,
                "卷": volume.get("vN", ""),
                "章名": chapter.get("cN", ""),
                "章id": chapter.get("id", ""),
                "免费": chapter.get("sS", 0),
                "字数": chapter.get("cnt", 0),
                "发布": chapter.get("uT", ""),
            })
            if not free_only or chapter.get("sS") == 1:
                chapters.append((order, chapter.get("cN", ""), chapter))

    if limit:
        chapters = chapters[:limit]

    ok, failed = 0, []
    for index, (order, name, chapter) in enumerate(chapters, start=1):
        target = out / f"{order:03d}_{clean_name(name)}.txt"
        if skip_existing and target.exists():
            ok += 1
            continue
        try:
            data = page_data(fetch(CHAPTER.format(book_id=book_id, chapter_id=chapter["id"])))
        except SystemExit as error:
            failed.append({"序号": order, "章名": name, "原因": str(error)})
            print(f"[失败] {order:03d} {name}", file=sys.stderr)
            continue
        body = paragraphs((data.get("chapterInfo") or {}).get("content", ""))
        if not body:
            failed.append({"序号": order, "章名": name, "原因": "正文为空或需订阅"})
            print(f"[空]   {order:03d} {name}", file=sys.stderr)
            continue
        target.write_text(name + "\n\n" + "\n".join(body) + "\n", encoding="utf-8")
        ok += 1
        print(f"[{index}/{len(chapters)}] {target.name}")
        time.sleep(delay)

    if limit:
        # 试跑别覆盖正式索引：只抓前几章时直接不写 index.csv / manifest.json
        print(f"试跑模式（--limit {limit}）：不写 index.csv 与 manifest.json")
        return

    with (out / "index.csv").open("w", encoding="utf-8-sig", newline="") as handle:
        handle.write("序号,卷,章名,章id,免费,字数,发布\n")
        for row in rows:
            handle.write(",".join(str(row[key]).replace(",", "，") for key in
                                  ("序号", "卷", "章名", "章id", "免费", "字数", "发布")) + "\n")

    summary = {
        "书号": book_id,
        "书名": book_name,
        "目录章数": len(rows),
        "标免费": sum(1 for row in rows if str(row["免费"]) == "1"),
        "成功": ok,
        "失败": failed,
        "抓取时间": time.strftime("%Y-%m-%d %H:%M:%S"),
    }
    (out / "manifest.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"完成：{ok} 章成功，{len(failed)} 章失败，目录 {len(rows)} 条 → {out}")


def main() -> None:
    parser = argparse.ArgumentParser(
        description="抓起点免费章并落盘；带书名时读该书的 book.json 里的 qidian 配置")
    parser.add_argument("book", nargs="?", help="书名 / 目录名 / slug，或直接给起点书号")
    parser.add_argument("out_dir", nargs="?", help="给书号时才要：落盘目录")
    parser.add_argument("--all-books", action="store_true", help="抓所有配了 qidian 的书")
    parser.add_argument("--all", action="store_true", help="连 VIP 章一起抓（正文截断，仅调试用）")
    parser.add_argument("--limit", type=int, default=0, help="每本只抓前 N 章，试跑用")
    parser.add_argument("--delay", type=float, default=None, help="每章间隔秒数，覆盖配置")
    parser.add_argument("--skip-existing", action="store_true", help="已存在的章文件跳过不重抓")
    args = parser.parse_args()

    if args.all_books:
        books = load_books()
        if not books:
            raise SystemExit("没有任何 book.json 配了 qidian")
        for directory, config in books:
            qidian = config["qidian"]
            if qidian.get("note"):
                print(f"跳过 {config.get('title')}：{qidian['note']}")
                continue
            delay = args.delay if args.delay is not None else qidian.get("delay", 1.2)
            print(f"== {config.get('title')} → {directory / qidian.get('source_dir', 'reference/qidian')}")
            crawl(book_id_of(qidian["book_id"]), directory / qidian.get("source_dir", "reference/qidian"),
                  free_only=not args.all and qidian.get("free_only", True),
                  limit=args.limit, delay=delay, skip_existing=args.skip_existing)
        return

    if not args.book:
        parser.error("给个书名（如 穷鬼的上下两千年）、书号，或 --all-books")

    if args.book.isdigit() or "qidian.com" in args.book or "/" in args.book:
        if not args.out_dir:
            parser.error("直接给书号或链接时，还要给落盘目录")
        crawl(book_id_of(args.book), Path(args.out_dir), free_only=not args.all,
              limit=args.limit, delay=args.delay if args.delay is not None else 1.2,
              skip_existing=args.skip_existing)
        return

    directory, config, qidian = resolve_book(args.book)
    delay = args.delay if args.delay is not None else qidian.get("delay", 1.2)
    crawl(book_id_of(qidian["book_id"]), directory / qidian.get("source_dir", "reference/qidian"),
          free_only=not args.all and qidian.get("free_only", True),
          limit=args.limit, delay=delay, skip_existing=args.skip_existing)


if __name__ == "__main__":
    main()


if __name__ == "__main__":
    main()
