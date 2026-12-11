export const TS_MARKERS: string[];
export function entryAssets(html: string): string[];
export function staticImports(code: string): string[];
export function bootChunks(entries: string[], read: (file: string) => string | null): string[];
export function findTsLeaks(chunks: string[], read: (file: string) => string | null): { file: string; marker: string }[];
export function checkDist(dist: string): { entries: string[]; chunks: string[]; leaks: { file: string; marker: string }[] };
