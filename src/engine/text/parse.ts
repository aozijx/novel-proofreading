// 正文解析：分卷分章分段、章内行号偏移
import { CHAPTER_RE, PARA_BREAK, VOLUME_RE } from "../shared/constants/index.ts";
import { compileConfigMatch, compileConfigPattern } from "../shared/regex.ts";
import { codePointLength, stripUnicodeSpace, splitLines } from "../text/unicode.ts";
import type { BookConfig, WireProofEvent } from "../../../shared/contracts/index.ts";

// 解析结果只在引擎内部流转：章节带正文段落与待挂事件，卷带章节引用
export interface ParsedParagraph {
  pid: string;
  text: string;
  source_line: number;
}

export interface ParsedChapter {
  id: string;
  title: string;
  volume_id: string;
  source_line: number;
  paragraphs: ParsedParagraph[];
  events: WireProofEvent[];
  character_count: number;
  chapter_no?: string;
}

export interface ParsedVolume {
  id: string;
  title: string;
  chapters: ParsedChapter[];
  explicit: boolean;
}

export interface ParseMainTextResult {
  volumes: ParsedVolume[];
  chapters: ParsedChapter[];
}

// 段落行号默认是「章起始行 + 序号 + 1」，个别段之间夹了空行才会偏。
// 只把偏掉的那几段落成 [段落下标, 累计偏移]，前端拿它算行号
export function lineGaps(chapter: {
  source_line: number;
  paragraphs: ReadonlyArray<{ source_line?: number }>;
}): Array<[number, number]> {
  const base = chapter.source_line;
  const gaps: Array<[number, number]> = [];
  let shifted = 0;
  for (let index = 0; index < chapter.paragraphs.length; index += 1) {
    const actual = chapter.paragraphs[index]?.source_line;
    if (typeof actual !== "number" || !Number.isInteger(actual)) continue;
    const delta = actual - (base + index + 1);
    if (delta !== shifted) {
      gaps.push([index, delta]);
      shifted = delta;
    }
  }
  return gaps;
}

export function parseMainText(book: BookConfig, text: string): ParseMainTextResult {
  const extraRe = book.extra_chapter_pattern ? compileConfigPattern(book.extra_chapter_pattern) : null;
  const volumeRe = book.volume_pattern ? compileConfigMatch(book.volume_pattern) : VOLUME_RE;
  const virtualConfig = book.virtual_volume ?? { max_chapters: 50, max_characters: 100000 };
  const maxChapters = virtualConfig.max_chapters ?? 50;
  const maxCharacters = virtualConfig.max_characters ?? 100000;
  const volumes: ParsedVolume[] = [];
  const chapters: ParsedChapter[] = [];
  let currentVolume: ParsedVolume | null = null;
  let currentChapter: ParsedChapter | null = null;

  const newVolume = (title: string): ParsedVolume => {
    const volume: ParsedVolume = {
      id: `vol${String(volumes.length + 1).padStart(2, "0")}`,
      title,
      chapters: [],
      explicit: title !== "自动分卷",
    };
    volumes.push(volume);
    return volume;
  };

  const lines = splitLines(text);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] as string;
    const lineNumber = index + 1;
    if (volumeRe.test(line)) {
      currentVolume = newVolume(line);
      currentChapter = null;
      continue;
    }
    if (CHAPTER_RE.test(line) || (extraRe !== null && extraRe.test(line))) {
      if (currentVolume === null) currentVolume = newVolume("自动分卷");
      if (!currentVolume.explicit) {
        const chapterCount = currentVolume.chapters.length;
        const characterCount = currentVolume.chapters.reduce((sum, entry) => sum + entry.character_count, 0);
        if (chapterCount >= maxChapters || characterCount >= maxCharacters) {
          currentVolume = newVolume("自动分卷");
        }
      }
      const chapter: ParsedChapter = {
        id: `ch${String(chapters.length + 1).padStart(3, "0")}`,
        title: line,
        volume_id: currentVolume.id,
        source_line: lineNumber,
        paragraphs: [],
        events: [],
        character_count: 0,
      };
      currentChapter = chapter;
      chapters.push(chapter);
      currentVolume.chapters.push(chapter);
      continue;
    }
    if (currentChapter !== null && stripUnicodeSpace(line) !== "") {
      const paragraph: ParsedParagraph = {
        pid: `${currentChapter.id}-p${String(currentChapter.paragraphs.length + 1).padStart(3, "0")}`,
        text: line,
        source_line: lineNumber,
      };
      currentChapter.paragraphs.push(paragraph);
      currentChapter.character_count += codePointLength(line);
    }
  }

  if (chapters.length === 0) throw new Error("正文未解析出任何章节");
  if (volumes.some((volume) => volume.chapters.length === 0)) {
    throw new Error("存在没有章节的卷，请检查卷标题位置");
  }
  return { volumes, chapters };
}

// 按 ⏎ 切段：CSV 里用它表示「这几句分别落在相邻的几段」
export function splitSegments(text: string | null | undefined): string[] {
  return (text || "")
    .split(PARA_BREAK)
    .map((segment) => stripUnicodeSpace(segment))
    .filter((segment) => segment !== "");
}
