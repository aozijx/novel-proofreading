// 表行的内存索引：整表读入内存后按主键与分组列各建一张 Map，按 ID 或按组取行不再全表扫描。
// 索引是一次加载的只读快照：行增删或改主键后按新的行数组重建；不做跨请求缓存，
// 长驻的 serve 与 vite dev 每次写入都从当前文件重建，外部改表立刻生效。

export type Row = Readonly<Record<string, string | null | undefined>>;

export interface RowKeys {
  id: string;
  group?: string;
}

export interface RowIndex<T extends Row> {
  readonly rows: readonly T[];
  // 主键取行；主键重复时取首次出现（重复由 check tables 报错）
  find(id: string): T | undefined;
  // 主键所在行号；没有为 -1
  indexOf(id: string): number;
  // 分组列取该组的全部行，保持表内顺序；未配置分组列时恒为空
  group(key: string): T[];
}

export function indexRows<T extends Row>(rows: readonly T[], keys: RowKeys): RowIndex<T> {
  const ids = new Map<string, number>();
  const groupColumn = keys.group;
  const groups = groupColumn === undefined ? undefined : new Map<string, T[]>();
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index] as T;
    const id = row[keys.id] ?? "";
    if (!ids.has(id)) ids.set(id, index);
    if (groupColumn !== undefined && groups !== undefined) {
      const group = row[groupColumn] ?? "";
      const list = groups.get(group);
      if (list === undefined) groups.set(group, [row]);
      else list.push(row);
    }
  }
  return {
    rows,
    find(id: string): T | undefined {
      const at = ids.get(id);
      return at === undefined ? undefined : rows[at];
    },
    indexOf(id: string): number {
      return ids.get(id) ?? -1;
    },
    group(key: string): T[] {
      return groups?.get(key) ?? [];
    },
  };
}
