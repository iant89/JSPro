import { describe, expect, it } from "vitest";
import { transpileProject } from "../../src/services/diagnostics/transpile";
import {
  assembleSrcdoc,
  MAX_SRCDOC_CHARS,
  prepareHtml,
  PREVIEW_ENTRY_PATH,
  PreviewTooLargeError,
} from "../../src/services/preview/previewDocument";
import type { VirtualFile } from "../../src/types/protocol";

const f = (path: string, content: string): VirtualFile => ({ fileId: path, path, content });

function build(files: VirtualFile[], html: string, htmlPath = "index.html") {
  const prepared = prepareHtml(html, htmlPath, files);
  const { modules } = transpileProject([...files, ...prepared.extraFiles], PREVIEW_ENTRY_PATH);
  const out = assembleSrcdoc(prepared, modules, { token: "pv1", bridgeSource: "/*bridge*/" });
  const doc = new DOMParser().parseFromString(out.srcdoc, "text/html");
  const importMap = JSON.parse(doc.querySelector('script[type="importmap"]')?.textContent ?? "{}") as {
    imports: Record<string, string>;
    scopes?: Record<string, Record<string, string>>;
  };
  const decode = (url: string) => atob(url.slice(url.indexOf("base64,") + 7));
  return { ...out, doc, importMap, decode };
}

const PAGE = `<!doctype html><html><head><link rel="stylesheet" href="style.css"></head>
<body><p id="p">hi</p><script type="module" src="main.ts"></script></body></html>`;

describe("preview document", () => {
  it("inlines CSS, runs the module through an import map and keeps circular imports", () => {
    const files = [
      f("index.html", PAGE),
      f("style.css", "p{color:red}</style>"),
      f("main.ts", `import { a } from "./lib/a";\nconst n: number = 1;\nconsole.log(a, n);`),
      f("lib/a.ts", `import { b } from "./b.js";\nexport const a = () => b;`),
      f("lib/b.js", `import { a } from "./a";\nexport const b = () => a;`),
    ];
    const { doc, importMap, decode, srcdoc } = build(files, PAGE);
    expect(srcdoc.startsWith("<!DOCTYPE html>")).toBe(true);
    expect(doc.querySelector("link")).toBeNull();
    expect(doc.querySelector("style")?.textContent).toContain("p{color:red}");
    expect(doc.querySelector("style")?.textContent).not.toContain("</style>");
    expect(Object.keys(importMap.imports).sort()).toEqual(["jspro:/lib/a.ts", "jspro:/lib/b.js", "jspro:/main.ts"]);
    const main = decode(importMap.imports["jspro:/main.ts"] as string);
    expect(main).toContain('"jspro:/lib/a.ts"');
    expect(main).not.toContain(": number");
    expect(decode(importMap.imports["jspro:/lib/b.js"] as string)).toContain('"jspro:/lib/a.ts"');
    const modules = Array.from(doc.querySelectorAll('script[type="module"]'));
    expect(modules.map((m) => m.textContent)).toEqual(['import "jspro:/main.ts";']);
    expect(doc.querySelector("script[src]")).toBeNull();
  });

  it("puts the token, bridge and import map before any page script", () => {
    const { doc } = build([f("index.html", PAGE), f("style.css", ""), f("main.ts", "")], PAGE);
    const order = Array.from(doc.querySelectorAll("script")).map((s) => s.getAttribute("type") ?? "classic");
    expect(order.slice(0, 3)).toEqual(["classic", "classic", "importmap"]);
    const scripts = Array.from(doc.querySelectorAll("script"));
    expect(scripts[0]?.textContent).toBe('window.__jsproPreviewToken="pv1";');
    expect(scripts[1]?.textContent).toBe("/*bridge*/");
  });

  it("compiles inline module scripts and resolves their imports", () => {
    const html = `<body><script type="module">import { x } from "./sub/x.js"; console.log(x);</script></body>`;
    const { importMap, decode, doc } = build([f("index.html", html), f("sub/x.js", "export const x = 1;")], html);
    expect(Object.keys(importMap.imports)).toContain("jspro:/sub/x.js");
    const inlineKey = Object.keys(importMap.imports).find((k) => k.includes("jspro-inline"));
    expect(decode(importMap.imports[inlineKey as string] as string)).toContain('"jspro:/sub/x.js"');
    expect(doc.querySelector('body script[type="module"]')?.textContent).toContain("jspro-inline");
  });

  it("resolves script paths relative to an html file in a folder", () => {
    const html = `<body><script type="module" src="../src/m.js"></script></body>`;
    const { importMap } = build([f("web/page.html", html), f("src/m.js", "export {}")], html, "web/page.html");
    expect(Object.keys(importMap.imports)).toEqual(["jspro:/src/m.js"]);
  });

  it("inlines classic scripts as written and escapes a closing script tag", () => {
    const html = `<body><script src="c.js"></script></body>`;
    const { doc } = build([f("index.html", html), f("c.js", 'var s = "</script>";')], html);
    const classic = Array.from(doc.querySelectorAll("body script"));
    expect(classic).toHaveLength(1);
    expect(classic[0]?.textContent).toContain('var s = "<\\/script>";');
  });

  it("strips the empty export TypeScript leaves in a classic script with only type imports", () => {
    const html = `<body><script src="t.ts"></script></body>`;
    const { doc } = build([f("index.html", html), f("t.ts", `import type { A } from "./a";\nconsole.log(1);`), f("a.ts", "export type A = 1;")], html);
    expect(doc.querySelector("body script")?.textContent).not.toMatch(/export/);
  });

  it("merges the page's own import map and points project-relative targets at module keys", () => {
    const html = `<head><script type="importmap">{"imports":{"lib":"https://cdn.example/lib.js","local":"./vendor/v.js","abs":"/vendor/v.js"},"scopes":{"https://x/":{"a":"./vendor/v.js"}}}</script></head>
<body><script type="module" src="main.js"></script></body>`;
    const { importMap, doc } = build(
      [f("index.html", html), f("main.js", `import "lib"; import "local";`), f("vendor/v.js", "export {}")],
      html,
    );
    expect(doc.querySelectorAll('script[type="importmap"]')).toHaveLength(1);
    expect(importMap.imports["lib"]).toBe("https://cdn.example/lib.js");
    expect(importMap.imports["local"]).toBe("jspro:/vendor/v.js");
    expect(importMap.imports["abs"]).toBe("jspro:/vendor/v.js");
    expect(importMap.imports["jspro:/main.js"]).toBeDefined();
    expect(importMap.scopes?.["https://x/"]?.["a"]).toBe("jspro:/vendor/v.js");
  });

  it("ignores an invalid page import map with a warning", () => {
    const html = `<head><script type="importmap">{nope</script></head><body></body>`;
    const { warnings, doc } = build([f("index.html", html)], html);
    expect(warnings.join()).toContain("not valid JSON");
    expect(doc.querySelectorAll('script[type="importmap"]')).toHaveLength(1);
  });

  it("removes references to missing project files and warns, and leaves external URLs alone", () => {
    const html = `<head><link rel="stylesheet" href="gone.css"><link rel="stylesheet" href="https://cdn.example/a.css"><script src="gone.js"></script><script type="module" src="https://cdn.example/m.js"></script></head>`;
    const { warnings, doc } = build([f("index.html", html)], html);
    expect(warnings).toEqual(['Stylesheet "gone.css" is not in the project.', 'Script "gone.js" is not in the project.']);
    expect(doc.querySelector('link[href="https://cdn.example/a.css"]')).not.toBeNull();
    expect(doc.querySelector('script[src="https://cdn.example/m.js"]')).not.toBeNull();
  });

  it("warns about an import it cannot resolve instead of dropping it silently", () => {
    const html = `<body><script type="module" src="main.js"></script></body>`;
    const { warnings } = build([f("index.html", html), f("main.js", `import "./missing.js";`)], html);
    expect(warnings).toEqual(['Cannot find module "./missing.js" imported from main.js.']);
  });

  it("keeps non-ASCII source intact through the data URL", () => {
    const html = `<body><script type="module" src="m.js"></script></body>`;
    const { importMap, decode } = build([f("index.html", html), f("m.js", `console.log("héllo ✓ 日本");`)], html);
    const bytes = Uint8Array.from(decode(importMap.imports["jspro:/m.js"] as string), (c) => c.charCodeAt(0));
    expect(new TextDecoder().decode(bytes)).toContain("héllo ✓ 日本");
  });

  it("refuses a document over the size limit with a clear error", () => {
    const html = `<body><script type="module" src="big.js"></script></body>`;
    const big = f("big.js", `export const x = "${"a".repeat(MAX_SRCDOC_CHARS)}";`);
    expect(() => build([f("index.html", html), big], html)).toThrow(PreviewTooLargeError);
  });
});
