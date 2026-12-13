import type { NewFileEntry } from "../files/FileService";
import type { ProjectTemplate } from "./types";

/**
 * The built-in test suite project (Help > Load Test Suite). The scripts are plain text assets, loaded
 * on demand so they stay out of the startup bundle. They are `.txt` so the app's own type check and
 * linter never treat them as app code; the project gets them under their real names.
 */

export const TEST_SUITE_PROJECT_NAME = "JSPro Test Suite";
/** The file Run starts from. */
export const TEST_SUITE_ENTRY = "jspro-test-suite.js";

const SOURCES: ReadonlyArray<readonly [path: string, load: () => Promise<string>]> = [
  [TEST_SUITE_ENTRY, async () => (await import("./testSuite/jspro-test-suite.js.txt?raw")).default],
  ["jspro-test-suite.ts", async () => (await import("./testSuite/jspro-test-suite.ts.txt?raw")).default],
  ["trace-demo.js", async () => (await import("./testSuite/trace-demo.js.txt?raw")).default],
  ["problems-demo.js", async () => (await import("./testSuite/problems-demo.js.txt?raw")).default],
  ["runtime-errors.js", async () => (await import("./testSuite/runtime-errors.js.txt?raw")).default],
];

/** Paths of the suite's files, in creation order. */
export const TEST_SUITE_PATHS: readonly string[] = SOURCES.map(([path]) => path);

export async function loadTestSuiteTemplate(): Promise<ProjectTemplate> {
  const entries: NewFileEntry[] = await Promise.all(
    SOURCES.map(async ([path, load]) => ({ path, content: await load() })),
  );
  return {
    id: "test-suite",
    title: TEST_SUITE_PROJECT_NAME,
    description: "A self-checking test suite, a trace demo, a Problems demo and a runtime error demo.",
    entryPath: TEST_SUITE_ENTRY,
    files: () => entries.map((e) => ({ ...e })),
  };
}
