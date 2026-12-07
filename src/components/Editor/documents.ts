import type { FileId } from "../../types/ids";

export interface EditorDocument {
  id: FileId;
  name: string;
  content: string;
}

/**
 * What the editor needs from a file store. It is synchronous on purpose:
 * `FileService` implements it over an in-memory cache in front of IndexedDB.
 * `createInMemoryDocuments` is for tests.
 */
export interface DocumentSource {
  list(): EditorDocument[];
  get(id: FileId): EditorDocument | undefined;
  /** Project-relative path of a file, when known. Lets the compiler resolve relative imports for completion. */
  pathOf?(id: FileId): string | undefined;
  /** Called with the full text whenever the user edits a document. */
  update(id: FileId, content: string): void;
}

export function createInMemoryDocuments(seed: readonly EditorDocument[]): DocumentSource {
  const docs = new Map<FileId, EditorDocument>(seed.map((d) => [d.id, { ...d }]));
  return {
    list: () => [...docs.values()],
    get: (id) => docs.get(id),
    update(id, content) {
      const doc = docs.get(id);
      if (doc !== undefined) doc.content = content;
    },
  };
}
