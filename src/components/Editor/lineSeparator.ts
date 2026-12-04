/**
 * Picks the line separator CodeMirror should use for a document so that saving writes back exactly
 * what was loaded. Without an explicit separator CodeMirror treats CRLF, CR and LF all as breaks
 * and serialises with LF, which would silently rewrite the file.
 * - every break is CRLF -> "\r\n"
 * - only lone CR breaks  -> "\r"
 * - anything else       -> "\n" (explicit, so any stray "\r" stays an ordinary character)
 */
export function detectLineSeparator(text: string): "\n" | "\r\n" | "\r" {
  let lf = 0;
  let crlf = 0;
  let cr = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 10) lf++;
    else if (c === 13) {
      if (text.charCodeAt(i + 1) === 10) {
        crlf++;
        i++;
      } else cr++;
    }
  }
  if (crlf > 0 && lf === 0 && cr === 0) return "\r\n";
  if (cr > 0 && lf === 0 && crlf === 0) return "\r";
  return "\n";
}
