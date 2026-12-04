import { describe, expect, it } from "vitest";

// Confirms the fake-indexeddb test environment works; IndexedDBService tests (P3-01) build on it.
describe("test environment: IndexedDB", () => {
  it("can open a database, write and read back", async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("jspro-env-check", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("kv");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("kv", "readwrite");
      tx.objectStore("kv").put("hello", "greeting");
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    const value = await new Promise<unknown>((resolve, reject) => {
      const request = db.transaction("kv").objectStore("kv").get("greeting");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    expect(value).toBe("hello");
    db.close();
  });
});
