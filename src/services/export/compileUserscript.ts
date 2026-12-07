import { getCompilerClient } from "../diagnostics/compilerRegistry";
import { UserscriptCompileError, type CompileFn } from "./UserscriptExporter";

/**
 * Compiles one file through the shared Compiler worker (`typescript` never loads on the main
 * thread). Syntax problems come back as `errors`; a missing or crashed worker throws.
 */
export const compileWithWorker: CompileFn = async (path, code) => {
  const client = getCompilerClient();
  if (client === null) throw new UserscriptCompileError("The compiler is not ready yet. Try again in a moment.");
  let result;
  try {
    result = await client.transpile([{ fileId: "userscript-export", path, content: code }], path);
  } catch (err) {
    throw new UserscriptCompileError(`The compiler failed: ${err instanceof Error ? err.message : String(err)}`);
  }
  const errors = result.diagnostics.filter((d) => d.category === "error").map((d) => `${d.code}: ${d.message}`);
  const module = result.modules.find((m) => m.path === path);
  if (module === undefined && errors.length === 0) throw new UserscriptCompileError("The compiler returned no output.");
  return { code: module?.code ?? "", errors };
};
