// difflib.SequenceMatcher（isjunk=None, autojunk=False）口径的实现：
// 收窄区间与跨段收窄依赖 get_matching_blocks / get_opcodes 的结果保持稳定
// 输入为码点数组，序列下标即码点位置

export interface MatchBlock {
  a: number;
  b: number;
  size: number;
}

export type OpcodeTag = "replace" | "delete" | "insert" | "equal";

export interface Opcode {
  tag: OpcodeTag;
  i1: number;
  i2: number;
  j1: number;
  j2: number;
}

export class SequenceMatcher {
  private readonly a: readonly string[];
  private readonly b: readonly string[];
  private readonly b2j: Map<string, number[]>;
  private matchingBlocks: MatchBlock[] | null = null;
  private opcodes: Opcode[] | null = null;

  constructor(a: readonly string[], b: readonly string[]) {
    this.a = a;
    this.b = b;
    const b2j = new Map<string, number[]>();
    for (let index = 0; index < b.length; index += 1) {
      const element = b[index] as string;
      const positions = b2j.get(element);
      if (positions) positions.push(index);
      else b2j.set(element, [index]);
    }
    this.b2j = b2j;
  }

  private findLongestMatch(alo: number, ahi: number, blo: number, bhi: number): MatchBlock {
    const { a, b, b2j } = this;
    let besti = alo;
    let bestj = blo;
    let bestsize = 0;
    let j2len = new Map<number, number>();
    for (let i = alo; i < ahi; i += 1) {
      const newj2len = new Map<number, number>();
      const positions = b2j.get(a[i] as string);
      if (positions) {
        for (const j of positions) {
          if (j < blo) continue;
          if (j >= bhi) break;
          const k = (j2len.get(j - 1) ?? 0) + 1;
          newj2len.set(j, k);
          if (k > bestsize) {
            besti = i - k + 1;
            bestj = j - k + 1;
            bestsize = k;
          }
        }
      }
      j2len = newj2len;
    }
    while (besti > alo && bestj > blo && a[besti - 1] === b[bestj - 1]) {
      besti -= 1;
      bestj -= 1;
      bestsize += 1;
    }
    while (
      besti + bestsize < ahi &&
      bestj + bestsize < bhi &&
      a[besti + bestsize] === b[bestj + bestsize]
    ) {
      bestsize += 1;
    }
    return { a: besti, b: bestj, size: bestsize };
  }

  getMatchingBlocks(): MatchBlock[] {
    if (this.matchingBlocks) return this.matchingBlocks;
    const la = this.a.length;
    const lb = this.b.length;
    const queue: Array<[number, number, number, number]> = [[0, la, 0, lb]];
    const found: MatchBlock[] = [];
    while (queue.length > 0) {
      const [alo, ahi, blo, bhi] = queue.pop() as [number, number, number, number];
      const match = this.findLongestMatch(alo, ahi, blo, bhi);
      if (match.size > 0) {
        found.push(match);
        if (alo < match.a && blo < match.b) queue.push([alo, match.a, blo, match.b]);
        if (match.a + match.size < ahi && match.b + match.size < bhi) {
          queue.push([match.a + match.size, ahi, match.b + match.size, bhi]);
        }
      }
    }
    const ordered = found.toSorted(
      (left, right) => left.a - right.a || left.b - right.b || left.size - right.size,
    );
    const blocks: MatchBlock[] = [];
    let i1 = 0;
    let j1 = 0;
    let k1 = 0;
    for (const block of ordered) {
      if (i1 + k1 === block.a && j1 + k1 === block.b) {
        k1 += block.size;
      } else {
        if (k1 > 0) blocks.push({ a: i1, b: j1, size: k1 });
        i1 = block.a;
        j1 = block.b;
        k1 = block.size;
      }
    }
    if (k1 > 0) blocks.push({ a: i1, b: j1, size: k1 });
    blocks.push({ a: la, b: lb, size: 0 });
    this.matchingBlocks = blocks;
    return blocks;
  }

  // 与 difflib.SequenceMatcher.ratio() 一致：2 * 匹配字数 / 两串总长
  ratio(): number {
    let matches = 0;
    for (const block of this.getMatchingBlocks()) matches += block.size;
    const length = this.a.length + this.b.length;
    return length === 0 ? 1 : (2 * matches) / length;
  }

  getOpcodes(): Opcode[] {
    if (this.opcodes) return this.opcodes;
    let i = 0;
    let j = 0;
    const answer: Opcode[] = [];
    for (const block of this.getMatchingBlocks()) {
      let tag: OpcodeTag | null = null;
      if (i < block.a && j < block.b) tag = "replace";
      else if (i < block.a) tag = "delete";
      else if (j < block.b) tag = "insert";
      if (tag !== null) answer.push({ tag, i1: i, i2: block.a, j1: j, j2: block.b });
      i = block.a + block.size;
      j = block.b + block.size;
      if (block.size > 0) {
        answer.push({ tag: "equal", i1: block.a, i2: block.a + block.size, j1: block.b, j2: block.b + block.size });
      }
    }
    this.opcodes = answer;
    return answer;
  }
}
