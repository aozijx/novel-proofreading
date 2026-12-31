// 事件定位：章 → 段 → 区间三级落位，以及区间收窄、纯删字标记
// 所有偏移都按 Unicode 码点计算，文本统一转成码点数组再操作
import { splitSegments } from "../text/parse.ts";
import { listText, quoteText, displayText } from "../common/display.ts";
import { isOpener, trimPunct, trimSpace } from "../text/textunits.ts";
import {
  codePointArray,
  codePointLength,
  countCodePoints,
  includesCodePoints,
  indexOfCodePoints,
} from "../text/unicode.ts";
import { SequenceMatcher } from "./match.ts";
import type { LocationPart, WireProofEvent } from "../../../contracts/index.ts";
import type { ParsedChapter, ParsedParagraph } from "../text/parse.ts";

type Span = [number, number];

export type AddIssue = (event: WireProofEvent, field: string, reason: string) => void;

// span 与 anchor 对不上时，只在标注段里找唯一位置，不猜、不跨段。
// 出现多次就用事件自带的 occurrence 消歧；两样都定不下来才返回 null
function relocateSpan(event: WireProofEvent, text: readonly string[]): Span | null {
  const anchor = event.location.anchor || "";
  if (!anchor) return null;
  const anchorChars = codePointArray(anchor);
  const hits: number[] = [];
  let cursor = 0;
  while (cursor <= text.length - anchorChars.length) {
    const index = indexOfCodePoints(text, anchorChars, cursor);
    if (index < 0) break;
    hits.push(index);
    cursor = index + anchorChars.length;
  }
  if (hits.length === 1) {
    const at = hits[0] as number;
    return [at, at + anchorChars.length];
  }
  const occurrence = event.location.occurrence;
  if (
    hits.length > 1 &&
    typeof occurrence === "number" &&
    Number.isInteger(occurrence) &&
    occurrence >= 1 &&
    occurrence <= hits.length
  ) {
    const at = hits[occurrence - 1] as number;
    return [at, at + anchorChars.length];
  }
  return null;
}

// 把 span 从「整段短语」收窄到真正改动的那几个字，只框改动本身
function narrowSpan(event: WireProofEvent, text: readonly string[], span: Span, fragment: string): void {
  const change = event.change;
  const fragmentChars = codePointArray(fragment);
  if (change.action === "retain") {
    // 保留类没有改动可框：拿 CSV 的短语跟改前/改后原文对齐，框住两边共有的那段
    const note = change.before || change.after || "";
    if (!note) return;
    const matcher = new SequenceMatcher(codePointArray(note), fragmentChars);
    const blocks = matcher.getMatchingBlocks().filter((block) => block.size > 0);
    if (blocks.length === 0) return;
    let best = blocks[0] as { a: number; b: number; size: number };
    for (const block of blocks) {
      if (block.size > best.size) best = block;
    }
    const start = span[0] + best.b;
    const end = Math.min(start + best.size, text.length);
    event.location.span = [start, end];
    event.location.occurrence = countCodePoints(text.slice(0, start), text.slice(start, end)) + 1;
    return;
  }
  if (!change.after || !change.before) {
    // 单侧（纯删 / 纯补）：高亮落在改动发生的那一个字上
    const other = change.after || "";
    const anchorText = change.before || other;
    let narrowed: number | null = null;
    if (other) {
      const otherChars = codePointArray(other);
      if (includesCodePoints(fragmentChars, otherChars)) {
        narrowed = span[0] + indexOfCodePoints(fragmentChars, otherChars);
      }
    }
    if (narrowed === null && anchorText) {
      const matcher = new SequenceMatcher(codePointArray(anchorText), fragmentChars);
      const point = matcher.getOpcodes().find((opcode) => opcode.tag !== "equal");
      if (point) narrowed = span[0] + point.j1;
    }
    if (narrowed === null) return;
    narrowed = Math.max(0, Math.min(narrowed, text.length - 1));
    event.location.span = [narrowed, narrowed + 1];
    const marker = text.slice(narrowed, narrowed + 1);
    event.location.occurrence = countCodePoints(text.slice(0, narrowed), marker) + 1;
    return;
  }
  for (const rawSide of [change.after || "", change.before || ""]) {
    // 词级窗口可能把句末标点带进来（「半晌，」），高亮只框真正的字
    const trimmed = trimPunct(rawSide);
    const side = trimmed || rawSide;
    if (!side) continue;
    const sideChars = codePointArray(side);
    if (includesCodePoints(fragmentChars, sideChars)) {
      const offset = indexOfCodePoints(fragmentChars, sideChars);
      if (offset || sideChars.length < fragmentChars.length) {
        const newStart = span[0] + offset;
        event.location.span = [newStart, newStart + sideChars.length];
        // 收窄后片段变短，重复次数会变：按新片段重算 occurrence
        event.location.occurrence = countCodePoints(text.slice(0, newStart), sideChars) + 1;
      }
      break;
    }
  }
}

// 纯删字：正文里那个字已经没了，记下删除点，前端在那里落一个空格子
function markDeletion(event: WireProofEvent, text: readonly string[], span: Span): void {
  const change = event.change;
  if (change.after || change.action !== "replace") return; // 保留类不算：它没删任何东西
  const deleted = change.before || "";
  let point = Math.max(0, Math.min(span[0], text.length));
  // 删除点正好落在引号 / 括号上时往后挪，免得空格子标在标点前面
  while (point < text.length && isOpener(text[point] as string)) point += 1;
  event.location.deletion = { at: point, text: deleted };
  if (point < text.length) {
    event.location.span = [point, Math.min(point + 1, text.length)];
    event.location.occurrence = countCodePoints(text.slice(0, point), text.slice(point, point + 1)) + 1;
  }
}

// 跨段事件：每段在相邻段落里各命中一次才认，段落必须连号
function locateParts(event: WireProofEvent, paragraphs: ReadonlyArray<ParsedParagraph>): LocationPart[] | null {
  const after = splitSegments(event.change.after);
  const before = splitSegments(event.change.before);
  const segments = after.length >= 2 ? after : before;
  if (segments.length < 2) return null;
  const haystack = paragraphs.map((paragraph) => paragraph.text);
  const candidates = segments.map((segment) =>
    haystack.flatMap((text, index) => (text.includes(segment) ? [index] : [])),
  );
  if (candidates.some((hits) => hits.length === 0)) return null;
  const chains: number[][] = [];
  const walk = (prefix: number[]): void => {
    if (prefix.length === segments.length) {
      chains.push(prefix);
      return;
    }
    const last = prefix.length > 0 ? (prefix[prefix.length - 1] as number) : -1;
    for (const index of candidates[prefix.length] as number[]) {
      if (prefix.length === 0 || index > last) walk([...prefix, index]);
    }
  };
  walk([]);
  if (chains.length === 0) return null;
  // 连号优先：⏎ 连接的是原文相邻段落；实在不相邻（补入分散几处）才接受递增
  const adjacent = chains.filter((chain) =>
    chain.every((value, index) => index === 0 || value - (chain[index - 1] as number) === 1),
  );
  const picked = adjacent.length > 0 ? adjacent : chains;
  if (picked.length !== 1) return null;
  const parts: LocationPart[] = [];
  const chain = picked[0] as number[];
  for (let index = 0; index < chain.length; index += 1) {
    const paragraph = paragraphs[chain[index] as number] as ParsedParagraph;
    const segment = segments[index] as string;
    const at = indexOfCodePoints(codePointArray(paragraph.text), codePointArray(segment));
    parts.push({ pid: paragraph.pid, span: [at, at + codePointLength(segment)] });
  }
  return parts;
}

// 逐段收窄：段数对得上就按各段的 before/after 差收缩，段数变了（拆分/合并）留整段
function narrowParts(event: WireProofEvent): void {
  const parts = event.location.parts ?? [];
  const before = splitSegments(event.change.before);
  const after = splitSegments(event.change.after);
  if (parts.length === 0 || !(before.length === after.length && after.length === parts.length)) return;
  for (let index = 0; index < parts.length; index += 1) {
    if (before[index] === after[index]) continue;
    const matcher = new SequenceMatcher(
      codePointArray(before[index] as string),
      codePointArray(after[index] as string),
    );
    const blocks = matcher
      .getOpcodes()
      .filter((opcode) => opcode.tag !== "equal" && opcode.j2 > opcode.j1)
      .map((opcode) => [opcode.j1, opcode.j2] as const);
    if (blocks.length === 0) continue;
    const part = parts[index] as LocationPart;
    const start = part.span[0];
    const first = blocks[0] as readonly [number, number];
    const last = blocks[blocks.length - 1] as readonly [number, number];
    part.span = [start + first[0], start + last[1]];
  }
  const firstPart = parts[0] as LocationPart;
  event.location.span = [firstPart.span[0], firstPart.span[1]];
}

// 章内找这条事件的文本落在哪一段：只用来抓「有正文却漏标区间」，命中多处不算数
function findParagraphOf(
  event: WireProofEvent,
  paragraphs: ReadonlyArray<ParsedParagraph>,
): [number, string] | null {
  const raw = [event.change.before || "", event.change.after || ""];
  const texts = raw
    .map((text) => trimSpace(text))
    .filter((text) => text !== "" && codePointLength(text) >= 6);
  if (texts.length === 0) return null;
  for (const text of texts) {
    const needle = codePointArray(text);
    const hits: Array<[number, string]> = [];
    for (let index = 0; index < paragraphs.length; index += 1) {
      const paragraph = paragraphs[index] as ParsedParagraph;
      if (countCodePoints(codePointArray(paragraph.text), needle) === 1) {
        hits.push([index + 1, paragraph.pid]);
      }
    }
    if (hits.length === 1) return hits[0] as [number, string];
  }
  return null;
}

// 单条事件的区间判定：先认 span，认不出再试唯一重定位，都不行才算待确认
function placeOne(event: WireProofEvent, text: string, initialSpan: Span, addIssue: AddIssue): void {
  const chars = codePointArray(text);
  let span: Span = initialSpan;
  const valid = 0 <= span[0] && span[0] < span[1] && span[1] <= chars.length;
  let fragmentChars = valid ? chars.slice(span[0], span[1]) : [];
  let fragment = fragmentChars.join("");
  if (fragment !== (event.location.anchor ?? null)) {
    const relocated = relocateSpan(event, chars);
    if (relocated === null) {
      event.location.status = "unresolved";
      addIssue(
        event,
        "anchor",
        `span ${listText(span)} 取到 ${quoteText(fragmentChars.slice(0, 12).join(""))}，与 anchor 不一致且无法唯一定位`,
      );
      return;
    }
    // 正文改过、偏移随之位移：anchor 在段里唯一（或 occurrence 可消歧）才自动挪
    span = relocated;
    event.location.span = [span[0], span[1]];
    event.location.relocated = true;
    fragmentChars = chars.slice(span[0], span[1]);
    fragment = fragmentChars.join("");
    const occurrence = event.location.occurrence;
    if (typeof occurrence === "number" && Number.isInteger(occurrence)) {
      event.location.occurrence = countCodePoints(chars.slice(0, span[0]), fragmentChars) + 1;
    }
  }
  event.location.status = "located";
  narrowSpan(event, chars, span, fragment);
  markDeletion(event, chars, event.location.span ?? span);
}

// 把事件挂到章节/段落上；span 与 anchor 对不上就降级为待确认，不猜
export function placeEvents(
  events: WireProofEvent[],
  chapters: Map<string, ParsedChapter>,
  addIssue: AddIssue,
): WireProofEvent[] {
  const unassigned: WireProofEvent[] = [];
  const paragraphTextsByChapter = new Map<string, Map<string, string>>();
  const paragraphTextsOf = (chapter: ParsedChapter): Map<string, string> => {
    let texts = paragraphTextsByChapter.get(chapter.id);
    if (texts === undefined) {
      texts = new Map(chapter.paragraphs.map((paragraph) => [paragraph.pid, paragraph.text]));
      paragraphTextsByChapter.set(chapter.id, texts);
    }
    return texts;
  };
  for (const event of events) {
    const chapterId = event.location.chapter_id;
    const chapter = chapterId === null ? undefined : chapters.get(chapterId);
    if (chapter === undefined) {
      unassigned.push(event);
      continue;
    }
    const pid = event.location.pid;
    const span = event.location.span;
    if (!pid && (span === null || span === undefined)) {
      const parts = locateParts(event, chapter.paragraphs);
      if (parts !== null) {
        const first = parts[0] as LocationPart;
        event.location.parts = parts;
        event.location.pid = first.pid;
        event.location.span = [first.span[0], first.span[1]];
        event.location.anchor = splitSegments(event.change.after || event.change.before).join("\n");
        event.location.occurrence = null;
        event.location.status = "located";
        narrowParts(event);
        chapter.events.push(event);
        continue;
      }
      // 版式类改动（补空行、分场符）落到章、没有正文区间。
      // 但正文改动不该混进来：文本在本章段落里能唯一找到，就说明只是漏标了区间
      const found = findParagraphOf(event, chapter.paragraphs);
      if (found !== null) {
        throw new Error(
          `${event.eid}：${chapter.title} 第 ${found[0]} 段（${found[1]}）里能找到这句，` +
            "却没记段落与区间；补 paragraph_id/start_offset/anchor_text 或者改掉文本",
        );
      }
      event.location.status = "chapter_only";
    }
    const paragraphs = paragraphTextsOf(chapter);
    if (pid && !paragraphs.has(pid)) {
      // 段落标注指向了别的章或已不存在的段：这是标注错，不是「正文里找不到」
      event.location.status = "unresolved";
      addIssue(event, "paragraph_id", `段落 ${pid} 不在标注章「${chapter.title}」内，未跨章检索`);
      chapter.events.push(event);
      continue;
    }
    if (span !== null && span !== undefined) {
      if (pid) {
        placeOne(event, paragraphs.get(pid) as string, span, addIssue);
      } else {
        event.location.status = "unresolved";
        addIssue(event, "paragraph_id", `段落 ${displayText(pid)} 不在章节 ${chapter.title} 内`);
      }
    }
    chapter.events.push(event);
  }
  for (const event of events) {
    // 作者改稿：改前文本只存在于旧稿，正文已是改稿后的样子，不该记成「没定位到」
    if (
      event.change.origin === "author_revision" &&
      (event.location.status === "chapter_only" || event.location.status === "unassigned")
    ) {
      event.location.status = "revised";
    }
  }
  return unassigned;
}
