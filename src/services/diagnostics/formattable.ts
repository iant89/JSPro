import { languageForFileName } from "../../utils/fileLanguage";

/** Files the TypeScript formatter handles. Kept free of `typescript` so the main thread can import it. */
export function isFormattable(fileName: string): boolean {
  const language = languageForFileName(fileName);
  return language === "javascript" || language === "jsx" || language === "typescript" || language === "tsx";
}
