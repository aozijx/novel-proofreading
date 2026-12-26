// 修改冲突：同一段落内事件区间重叠时分组互指；与 engine/lib/conflicts.py 对齐
import { canonicalHash } from "../io/json.ts";
import { compareCodePoints } from "../text/unicode.ts";
import type { AddIssue } from "./locate.ts";
import type { WireProofEvent } from "../shared/contracts/index.ts";

export function markConflicts(events: WireProofEvent[], addIssue: AddIssue): void {
  const byParagraph = new Map<string, WireProofEvent[]>();
  for (const event of events) {
    const location = event.location;
    // 保留类不改字，跟谁重叠都不构成「谁先改」的问题，不参与冲突
    if (event.change.action !== "replace" && event.change.action !== "insert") continue;
    if (location.pid && location.span) {
      const key = JSON.stringify([location.chapter_id, location.pid]);
      const group = byParagraph.get(key);
      if (group) group.push(event);
      else byParagraph.set(key, [event]);
    }
  }

  for (const group of byParagraph.values()) {
    const parent = group.map((_, index) => index);
    const find = (index: number): number => {
      let current = index;
      while (parent[current] !== current) {
        parent[current] = parent[parent[current] as number] as number;
        current = parent[current] as number;
      }
      return current;
    };
    const union = (left: number, right: number): void => {
      const leftRoot = find(left);
      const rightRoot = find(right);
      if (leftRoot !== rightRoot) parent[rightRoot] = leftRoot;
    };

    for (let leftIndex = 0; leftIndex < group.length; leftIndex += 1) {
      const leftSpan = (group[leftIndex] as WireProofEvent).location.span as [number, number];
      for (let rightIndex = leftIndex + 1; rightIndex < group.length; rightIndex += 1) {
        const rightSpan = (group[rightIndex] as WireProofEvent).location.span as [number, number];
        if (leftSpan[0] < rightSpan[1] && rightSpan[0] < leftSpan[1]) {
          union(leftIndex, rightIndex);
        }
      }
    }

    const components = new Map<number, WireProofEvent[]>();
    for (let index = 0; index < group.length; index += 1) {
      const root = find(index);
      const component = components.get(root);
      if (component) component.push(group[index] as WireProofEvent);
      else components.set(root, [group[index] as WireProofEvent]);
    }
    for (const component of components.values()) {
      if (component.length < 2) continue;
      const eids = component.map((event) => event.eid).sort(compareCodePoints);
      const conflictId = `conflict-${canonicalHash(eids).slice(0, 10)}`;
      for (const event of component) {
        event.conflict = {
          id: conflictId,
          status: "unresolved",
          related_event_ids: eids.filter((eid) => eid !== event.eid),
        };
        addIssue(event, "conflict", "与同一段落内其他事件的 span 重叠，需确认修改顺序");
      }
    }
  }
}
