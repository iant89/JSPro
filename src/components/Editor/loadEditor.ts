/** Dynamic import of the editor chunk. Its own module so tests can make it fail. */
export function loadCodeMirrorEditor() {
  return import("./CodeMirrorEditor").then((m) => ({ default: m.CodeMirrorEditor }));
}
