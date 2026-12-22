"""铸事件 ID、加一条事件（含决策）、整表重铸。

ID 规则（确定性，只有一条）：
    event_id    = "ev_" + sha256(规范化 JSON{chapter_id, paragraph_id,
                  start_offset, end_offset, before_text, after_text,
                  subcategory, dup_index}) 的前 8 位十六进制
    decision_id = "dec_" + event_id 的后 8 位

`dup_index` 是「同一份 payload 在本表里第几次出现」（0 起），只用来区分同章两处
「同一段 → 断为两段」这类版式事件；不写进 CSV，重算时按文件行序现数。
所以：位置和改动不变 → ID 不变；描述改字 → ID 不变；只有增删同 payload 的兄弟行
才可能让后面那条的 dup_index 挪位。

用法：
    python3 engine/cli.py event id 夜明珠 --pid ch_be87d227-p003 --span 12:14 \
        --before 好象 --after 好像 --subcategory homophone
    python3 engine/cli.py event add 夜明珠 --json '{"paragraph_id": ..., ...}'
    python3 engine/cli.py event regen 夜明珠            # 干跑，只打印会怎么变
    python3 engine/cli.py event regen 夜明珠 --apply    # 真正重写两张表

注意：改前改后以连字符开头时（如 `--` → `——`），必须写成 `--before='--'` 的等号形式，
否则 argparse 会把它当成选项截断；或者干脆用 `add --json` 传整行。
"""

from __future__ import annotations

from pathlib import Path
import argparse
import csv
import hashlib
import json

REPO = Path(__file__).resolve().parents[2]

IDENTITY_FIELDS = (
    "chapter_id", "paragraph_id", "start_offset", "end_offset",
    "before_text", "after_text", "subcategory",
)


def canonical(value) -> str:
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def payload_of(row: dict, dup_index: int = 0) -> dict:
    out = {key: (row.get(key) or "") for key in IDENTITY_FIELDS}
    out["dup_index"] = dup_index
    return out


def ids_for(rows: list[dict]) -> list[tuple[str, str]]:
    """按行序给整表铸 ID，同 payload 自动递增 dup_index。"""
    seen: dict[str, int] = {}
    result = []
    for row in rows:
        base = canonical(payload_of(row, 0))
        index = seen.get(base, 0)
        seen[base] = index + 1
        digest = hashlib.sha256(canonical(payload_of(row, index)).encode("utf-8")).hexdigest()[:8]
        eid = f"ev_{digest}"
        result.append((eid, f"dec_{digest}"))
    return result


def book_paths(book: str) -> tuple[Path, Path]:
    book_dir = REPO / book
    meta = json.loads((book_dir / "book.json").read_text(encoding="utf-8"))
    return book_dir / meta["sources"]["events_csv"], book_dir / meta["sources"]["review_csv"]


def read_csv(path: Path) -> tuple[list[str], list[dict]]:
    with path.open(encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        return list(reader.fieldnames or []), list(reader)


def write_csv(path: Path, fields: list[str], rows: list[dict]) -> None:
    with path.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields, lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def parse_span(text: str) -> tuple[int, int]:
    """解析 `开始:结束`，半开区间，偏移从段落首字算 0。

    只收冒号：区间是半开的，`12-14` 容易被读成「12 到 14 都含」，与产物里
    `[start, end)` 的表达也不一致。
    """
    if ":" not in text:
        raise SystemExit(f"区间写成 开始:结束（如 12:14，半开不含 end），收到 {text!r}")
    start_text, _, end_text = text.partition(":")
    try:
        start, end = int(start_text), int(end_text)
    except ValueError:
        raise SystemExit(f"区间两端都应是整数，收到 {text!r}") from None
    if start < 0 or end <= start:
        raise SystemExit(f"区间需满足 0 <= start < end，收到 {text!r}")
    return start, end


def cmd_id(args) -> None:
    row = {"chapter_id": args.chapter or (args.pid or "").rsplit("-p", 1)[0],
           "paragraph_id": args.pid or "", "before_text": args.before or "",
           "after_text": args.after or "", "subcategory": args.subcategory or ""}
    if args.span:
        start, end = parse_span(args.span)
        row["start_offset"], row["end_offset"] = start, end
    eid, did = ids_for([row])[0]
    print(f"{eid}\t{did}\t{canonical(payload_of(row, 0))}")


def cmd_add(args) -> None:
    events_path, review_path = book_paths(args.book)
    fields, rows = read_csv(events_path)
    _, decisions = read_csv(review_path)
    new_row = {key: "" for key in fields}
    new_row.update(json.loads(args.json))
    new_row["event_id"] = ""
    rows.append(new_row)
    ids = ids_for(rows)
    eid, did = ids[-1]
    new_row["event_id"] = eid
    fields_r, decisions = read_csv(review_path)
    decisions.append({"decision_id": did, "event_id": eid, "status": args.status or "approved",
                      "action_override": "", "final_text": "", "reviewer": "", "decided_at": "",
                      "note": "", "priority": "normal",
                      "execution_status": "applied" if (args.status or "approved") == "approved" else "pending",
                      "applied_at": ""})
    if args.apply:
        write_csv(events_path, fields, rows)
        write_csv(review_path, fields_r, decisions)
        print(f"已写入 {eid} / {did}")
    else:
        print(f"干跑：会写入 {eid} / {did}（加 --apply 落盘）")


def cmd_regen(args) -> None:
    for book in ([args.book] if args.book else [path.name for path in discover_books()]):
        events_path, review_path = book_paths(book)
        fields, rows = read_csv(events_path)
        fields_r, decisions = read_csv(review_path)
        ids = ids_for(rows)
        mapping = {}
        changed = 0
        for row, (eid, did) in zip(rows, ids):
            if row["event_id"] != eid:
                changed += 1
            mapping[row["event_id"]] = (eid, did)
            row["event_id"] = eid
        for decision in decisions:
            eid, did = mapping.get(decision["event_id"], (None, None))
            if eid is None:
                raise SystemExit(f"{book}: 决策 {decision['event_id']} 找不到事件")
            decision["event_id"], decision["decision_id"] = eid, did
        unique = len({row['event_id'] for row in rows})
        print(f"[{book}] {len(rows)} 条，ID 变化 {changed} 条，去重后 {unique} 个"
              f"{'' if unique == len(rows) else '  ← 有碰撞，先别写'}")
        if args.apply:
            write_csv(events_path, fields, rows)
            write_csv(review_path, fields_r, decisions)
            print(f"[{book}] 已重写两表")


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="铸事件 ID / 加事件 / 整表重铸")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_id = sub.add_parser("id", help="算一条的 ID，不写文件")
    p_id.add_argument("book")
    p_id.add_argument("--chapter", default="")
    p_id.add_argument("--pid", default="")
    p_id.add_argument("--span", default="", help="改动区间，写成 开始:结束（半开，如 12:14）")
    p_id.add_argument("--before", default="")
    p_id.add_argument("--after", default="")
    p_id.add_argument("--subcategory", default="")
    p_id.set_defaults(func=cmd_id)

    p_add = sub.add_parser("add", help="追加一条事件和它的决策")
    p_add.add_argument("book")
    p_add.add_argument("--json", required=True, help="事件各列，JSON 字符串")
    p_add.add_argument("--status", default="approved")
    p_add.add_argument("--apply", action="store_true")
    p_add.set_defaults(func=cmd_add)

    p_regen = sub.add_parser("regen", help="按统一规则重铸整表 ID")
    p_regen.add_argument("book", nargs="?", default="")
    p_regen.add_argument("--apply", action="store_true")
    p_regen.set_defaults(func=cmd_regen)

    args = parser.parse_args(argv)
    args.func(args)


if __name__ == "__main__":  # python3 -m engine.ops.event
    import sys as _sys

    _sys.exit(main())
