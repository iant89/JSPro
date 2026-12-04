import { afterEach, vi } from "vitest";
import { ConfirmationGate, type ConfirmRequest } from "../../src/services/files/confirm";
import { FileService } from "../../src/services/files/FileService";
import { IndexedDBService } from "../../src/services/files/IndexedDBService";
import { ProjectService, type ProjectServiceOptions } from "../../src/services/files/ProjectService";

let n = 0;
const opened: IndexedDBService[] = [];
afterEach(() => {
  opened.splice(0).forEach((d) => d.close());
});

/** A fresh database plus services, with a confirmation handler that records requests. */
export function makeServices(options: { answer?: boolean; project?: Partial<ProjectServiceOptions> } = {}) {
  const name = `jspro-int-${++n}`;
  const db = new IndexedDBService({ name });
  opened.push(db);
  const requests: ConfirmRequest[] = [];
  const gate = new ConfirmationGate();
  const answer = vi.fn(async (r: ConfirmRequest) => {
    requests.push(r);
    return options.answer ?? true;
  });
  gate.setHandler(answer);
  let tick = 1000;
  const now = () => ++tick;
  let idn = 0;
  const newId = () => `id${++idn}`;
  const files = new FileService(db, { confirm: gate.confirm, now, newId });
  const projects = new ProjectService(db, files, { confirm: gate.confirm, now, newId, ...options.project });
  /** A second set of services over the same database, as after a reload. */
  const reopen = () => {
    const db2 = new IndexedDBService({ name });
    opened.push(db2);
    const files2 = new FileService(db2, { confirm: gate.confirm });
    const projects2 = new ProjectService(db2, files2, { confirm: gate.confirm });
    return { db: db2, files: files2, projects: projects2 };
  };
  return { name, db, gate, files, projects, requests, answer, reopen };
}
