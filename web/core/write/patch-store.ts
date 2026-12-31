// 待导出补丁的 IndexedDB 存储：键为书籍 slug + 段落 pid，同段再写入覆盖合并
import type { PatchEntry, PatchStatus, StoredPatch } from "../../../contracts/write.ts";
import { devSuffix } from "../../shared/dev-detail.js";

const DB_NAME = "proofread-patches";
const STORE_NAME = "patches";
const DB_VERSION = 1;

interface PatchRecord extends StoredPatch {
  key: string;
}

export function patchKey(patch: PatchEntry): string {
  // 删除记录、替换记录补丁一条记录一条，不能和同段的文本改动补丁互相覆盖
  if (patch.kind === "delete-event") return `${patch.book}:delete-event:${patch.event_id}`;
  if (patch.kind === "update-event") return `${patch.book}:update-event:${patch.event_id}`;
  return `${patch.base.book}:${patch.base.chapter_id}:${patch.base.paragraph_id}`;
}

// 同段多次改动合并为一条整段文本改动：before 永远保持第一次的原段，after 取最新整段
export function mergePatch(existing: PatchEntry | null, next: PatchEntry): PatchEntry {
  if (!existing) return next;
  // 删除记录、替换记录补丁不参与整段合并：键已按事件区分，同一条再改就替换
  if (next.kind !== "text" || existing.kind !== "text") return next;
  // 原段已变（例如数据已重建）：旧补丁不再是同一基线，直接用新补丁替换
  if (existing.base.paragraph_text !== next.base.paragraph_text) return next;
  return {
    ...next,
    id: existing.id,
    created_at: existing.created_at,
    base: { ...next.base, paragraph_text: existing.base.paragraph_text },
    change: {
      ...next.change,
      paragraph_text: existing.base.paragraph_text,
      before: existing.base.paragraph_text,
    },
  };
}

function openDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("当前浏览器不支持本地补丁存储"));
  }
  return new Promise((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (error) {
      reject(new Error(`无法打开本地补丁存储：${error instanceof Error ? error.message : String(error)}`));
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME, { keyPath: "key" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error("无法打开本地补丁存储（可能处于隐私模式）"));
  });
}

function failure(error: unknown, fallback: string): Error {
  if (error instanceof Error) return error;
  return new Error(fallback);
}

async function getAllRecords(): Promise<PatchRecord[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      const request = tx.objectStore(STORE_NAME).getAll();
      request.onsuccess = () => {
        resolve(request.result as PatchRecord[]);
        db.close();
      };
      request.onerror = () => {
        reject(failure(request.error, `读不到待导出的改动${devSuffix(request.error)}`));
        db.close();
      };
    } catch (error) {
      db.close();
      reject(failure(error, `读不到待导出的改动${devSuffix(error)}`));
    }
  });
}

async function getRecord(key: string): Promise<PatchRecord | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      const request = tx.objectStore(STORE_NAME).get(key);
      request.onsuccess = () => {
        resolve((request.result as PatchRecord | undefined) ?? null);
        db.close();
      };
      request.onerror = () => {
        reject(failure(request.error, `读不到待导出的改动${devSuffix(request.error)}`));
        db.close();
      };
    } catch (error) {
      db.close();
      reject(failure(error, `读不到待导出的改动${devSuffix(error)}`));
    }
  });
}

async function putRecord(record: PatchRecord): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.oncomplete = () => {
        resolve();
        db.close();
      };
      tx.onerror = () => {
        reject(failure(tx.error, "存不进浏览器，可能是隐私模式或空间满了"));
        db.close();
      };
      tx.onabort = () => {
        reject(failure(tx.error, "存不进浏览器，可能是隐私模式或空间满了"));
        db.close();
      };
      tx.objectStore(STORE_NAME).put(record);
    } catch (error) {
      db.close();
      reject(failure(error, "存不进浏览器，可能是隐私模式或空间满了"));
    }
  });
}

export async function saveStoredPatch(patch: PatchEntry): Promise<PatchEntry> {
  const key = patchKey(patch);
  const existing = await getRecord(key);
  const merged = mergePatch(existing?.patch ?? null, patch);
  await putRecord({ key, patch: merged, status: "pending" });
  return merged;
}

function patchBook(patch: PatchEntry): string {
  return patch.kind === "text" ? patch.base.book : patch.book;
}

export async function listStoredPatches(book?: string): Promise<StoredPatch[]> {
  const records = await getAllRecords();
  return records
    .filter((record) => !book || patchBook(record.patch) === book)
    .toSorted((left, right) => left.patch.created_at.localeCompare(right.patch.created_at))
    .map((record) => ({ patch: record.patch, status: record.status }));
}

export async function deleteStoredPatch(key: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.oncomplete = () => {
        resolve();
        db.close();
      };
      tx.onerror = () => {
        reject(failure(tx.error, `删不掉这条改动${devSuffix(tx.error)}`));
        db.close();
      };
      tx.objectStore(STORE_NAME).delete(key);
    } catch (error) {
      db.close();
      reject(failure(error, `删不掉这条改动${devSuffix(error)}`));
    }
  });
}

export async function markStoredPatchExported(key: string): Promise<void> {
  const existing = await getRecord(key);
  if (!existing) return;
  const status: PatchStatus = "exported";
  await putRecord({ ...existing, status });
}
