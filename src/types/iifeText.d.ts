/** `import code from "./x.ts?iife-text"`: the file bundled to a minified IIFE, as a string (see vite.config.ts). */
declare module "*?iife-text" {
  const code: string;
  export default code;
}
