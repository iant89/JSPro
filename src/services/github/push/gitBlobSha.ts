import { encodeSource } from "../../export/sourceCodec";

const hex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");

/** Git blob object id of UTF-8 text: SHA-1 of `blob <byte length>\0` followed by the bytes. A BOM is kept. */
export async function gitBlobSha(content: string): Promise<string> {
  const body = encodeSource(content);
  const head = new TextEncoder().encode(`blob ${body.length}\0`);
  const all = new Uint8Array(head.length + body.length);
  all.set(head, 0);
  all.set(body, head.length);
  return hex(await crypto.subtle.digest("SHA-1", all));
}
