import type { PickedFile } from "./ImportService";
import { IMPORT_ACCEPT } from "./ImportService";

/**
 * Opens the system file picker (multiple selection) and reads the chosen files as bytes.
 * Must be called synchronously from a user gesture (iOS Safari refuses otherwise).
 * Resolves to [] when the picker is cancelled.
 */
export function pickFiles(): Promise<PickedFile[]> {
  return new Promise((resolve, reject) => {
    // Clean up an input left behind by a cancelled picker on browsers without the cancel event.
    document.querySelectorAll("input[data-jspro-import]").forEach((el) => el.remove());
    const input = document.createElement("input");
    input.setAttribute("data-jspro-import", "");
    input.type = "file";
    input.multiple = true;
    input.accept = IMPORT_ACCEPT;
    input.hidden = true;
    input.setAttribute("aria-hidden", "true");
    input.tabIndex = -1;
    document.body.appendChild(input);
    const done = () => input.remove();
    input.addEventListener("cancel", () => {
      done();
      resolve([]);
    });
    input.addEventListener("change", () => {
      const chosen = [...(input.files ?? [])];
      done();
      Promise.all(chosen.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })))
        .then(resolve, reject);
    });
    input.click();
  });
}
