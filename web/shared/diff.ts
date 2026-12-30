// 逐字 diff：Myers 最短编辑路径，超长差异退化为整段替换
import type { DiffOperation } from "../types.js";

interface EditStep {
  type: DiffOperation["type"];
  value: string;
}

function pushOperation(operations: DiffOperation[], type: DiffOperation["type"], text: string): void {
  if (!text) return;
  const previous = operations[operations.length - 1];
  if (previous?.type === type) previous.text += text;
  else operations.push({ type, text });
}

export interface DiffTextsResult {
  operations: DiffOperation[];
  // 差异距离超过计算上限时为 false，operations 退化为整段删除 + 整段插入
  complete: boolean;
}

export function diffTextsDetailed(leftText?: string | null, rightText?: string | null): DiffTextsResult {
  const left = Array.from(leftText || "");
  const right = Array.from(rightText || "");
  let prefixLength = 0;
  while (prefixLength < left.length && prefixLength < right.length && left[prefixLength] === right[prefixLength]) prefixLength += 1;

  let suffixLength = 0;
  while (
    suffixLength < left.length - prefixLength
    && suffixLength < right.length - prefixLength
    && left[left.length - 1 - suffixLength] === right[right.length - 1 - suffixLength]
  ) suffixLength += 1;

  const operations: DiffOperation[] = [];
  let complete = true;
  pushOperation(operations, "equal", left.slice(0, prefixLength).join(""));
  const leftMiddle = left.slice(prefixLength, left.length - suffixLength);
  const rightMiddle = right.slice(prefixLength, right.length - suffixLength);
  const script = shortestEditScript(leftMiddle, rightMiddle);
  if (script) {
    for (const operation of script) pushOperation(operations, operation.type, operation.value);
  } else {
    complete = false;
    pushOperation(operations, "delete", leftMiddle.join(""));
    pushOperation(operations, "insert", rightMiddle.join(""));
  }
  if (suffixLength) pushOperation(operations, "equal", left.slice(left.length - suffixLength).join(""));
  return { operations, complete };
}

export function diffTexts(leftText?: string | null, rightText?: string | null): DiffOperation[] {
  return diffTextsDetailed(leftText, rightText).operations;
}

// Myers 最短编辑路径；差异过大时由调用方退化为整段替换，避免长章消耗过多内存。
function shortestEditScript(left: string[], right: string[]): EditStep[] | null {
  if (left.length === 0 && right.length === 0) return [];
  const max = left.length + right.length;
  const trace: Map<number, number>[] = [];
  const vector = new Map<number, number>([[1, 0]]);
  let finalX = -1;
  let finalY = -1;

  outer: for (let distance = 0; distance <= max; distance += 1) {
    trace.push(new Map(vector));
    for (let diagonal = -distance; diagonal <= distance; diagonal += 2) {
      const down = diagonal === -distance
        || (diagonal !== distance && (vector.get(diagonal - 1) ?? -Infinity) < (vector.get(diagonal + 1) ?? -Infinity));
      let x = down ? (vector.get(diagonal + 1) ?? 0) : (vector.get(diagonal - 1) ?? 0) + 1;
      let y = x - diagonal;
      while (x < left.length && y < right.length && left[x] === right[y]) {
        x += 1;
        y += 1;
      }
      vector.set(diagonal, x);
      if (x >= left.length && y >= right.length) {
        finalX = x;
        finalY = y;
        break outer;
      }
    }
    if (distance >= 400) return null;
  }
  if (finalX < 0) return null;

  const reversed: EditStep[] = [];
  let x = finalX;
  let y = finalY;
  for (let distance = trace.length - 1; distance > 0; distance -= 1) {
    const vectorBefore = trace[distance];
    if (!vectorBefore) return null;
    const diagonal = x - y;
    const down = diagonal === -distance
      || (diagonal !== distance && (vectorBefore.get(diagonal - 1) ?? -Infinity) < (vectorBefore.get(diagonal + 1) ?? -Infinity));
    const previousDiagonal = down ? diagonal + 1 : diagonal - 1;
    const previousX = vectorBefore.get(previousDiagonal) ?? 0;
    const previousY = previousX - previousDiagonal;
    while (x > previousX && y > previousY) {
      reversed.push({ type: "equal", value: left[x - 1] ?? "" });
      x -= 1;
      y -= 1;
    }
    if (x === previousX) {
      reversed.push({ type: "insert", value: right[previousY] ?? "" });
      y = previousY;
    } else {
      reversed.push({ type: "delete", value: left[previousX] ?? "" });
      x = previousX;
    }
  }
  while (x > 0 && y > 0) {
    reversed.push({ type: "equal", value: left[x - 1] ?? "" });
    x -= 1;
    y -= 1;
  }
  while (x > 0) {
    reversed.push({ type: "delete", value: left[x - 1] ?? "" });
    x -= 1;
  }
  while (y > 0) {
    reversed.push({ type: "insert", value: right[y - 1] ?? "" });
    y -= 1;
  }
  return reversed.reverse();
}
