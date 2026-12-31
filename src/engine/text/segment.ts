// jieba 分词：懒加载单实例、码点坐标 token 与词边界候选查询
// 分词只当尺子，不当裁判；wordLike 是词典启发式，不是完整词判定
import { createRequire } from "node:module";
import { codePointLength } from "./unicode.ts";

export interface TokenSpan {
  start: number;
  end: number;
  word: string;
  wordLike: boolean;
}

interface JiebaInstance {
  cut(sentence: string, hmm?: boolean): string[];
  cutAll(sentence: string): string[];
}

let jiebaInstance: JiebaInstance | null = null;

function jieba(): JiebaInstance {
  if (jiebaInstance === null) {
    const require = createRequire(import.meta.url);
    const { Jieba } = require("@node-rs/jieba") as {
      Jieba: { withDict(dict: Uint8Array): JiebaInstance };
    };
    const { dict } = require("@node-rs/jieba/dict") as { dict: Uint8Array };
    jiebaInstance = Jieba.withDict(dict);
  }
  return jiebaInstance;
}

// 按 Unicode 码点记 token 边界，与正文偏移口径一致。
// 切分开启 HMM 识别新词，但只把词典里能拼出的词当作词：词频为 0 的未登录词跳过。
// 例：「脱掉鞋靠」切成「脱掉 / 鞋靠」，其中「鞋靠」不在词典里，wordLike=false；
// 「给顾楠立过一个」里的未登录词同样不当作完整词。
export function tokens(text: string): TokenSpan[] {
  const engine = jieba();
  const words = engine.cut(text, true);
  // cutAll 只列词典里能拼出的词，据此跳过词频为 0 的未登录词
  const dictionary = new Set(engine.cutAll(text));
  const spans: TokenSpan[] = [];
  let cursor = 0;
  for (const word of words) {
    const length = codePointLength(word);
    spans.push({
      start: cursor,
      end: cursor + length,
      word,
      // 纯标点/字母词频为 0，HMM 发现的未登录词不在词典里，对齐时跳过
      wordLike: /[\u4e00-\u9fff]/u.test(word) && dictionary.has(word),
    });
    cursor += length;
  }
  return spans;
}

// 单个 wordLike token 完整覆盖区间且长度不超过 6 时，返回该 token
function coveringToken(spans: readonly TokenSpan[], span: [number, number]): TokenSpan | null {
  const matches = spans.filter(
    (item) => item.wordLike && item.start <= span[0] && span[1] <= item.end,
  );
  if (matches.length !== 1) return null;
  const token = matches[0] as TokenSpan;
  if (token.end - token.start > 6) return null;
  return token;
}

export function covers(text: string, span: [number, number]): TokenSpan | null {
  return coveringToken(tokens(text), span);
}

// 区间切断正文里的一个词时，把候选词范围交给人工判断；条件不满足返回 null
export function grow(text: string, span: [number, number], core: [number, number]): [number, number] | null {
  const spans = tokens(text);
  const [start, end] = span;
  if (!spans.some((item) => (item.start < start && start < item.end) || (item.start < end && end < item.end))) {
    return null;
  }
  const token = coveringToken(spans, core);
  if (!token) return null;
  if (token.start === start && token.end === end) return null;
  return [token.start, token.end];
}
