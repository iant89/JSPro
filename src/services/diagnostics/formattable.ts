/** Files the TypeScript formatter handles. Kept free of `typescript` so the main thread can import it. */
const FORMATTABLE = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"] as const;

export function isFormattable(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return FORMATTABLE.some((ext) => lower.endsWith(ext));
}
