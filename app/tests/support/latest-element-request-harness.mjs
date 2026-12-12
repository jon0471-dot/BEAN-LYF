import { readFileSync } from "node:fs";
import ts from "typescript";

const source = readFileSync(new URL("../../src/latest-element-request.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const helperModule = { exports: {} };
new Function("module", "exports", javascript)(helperModule, helperModule.exports);

const createGuard = helperModule.exports.createLatestElementRequestGuard;
if (typeof createGuard !== "function") {
  throw new Error("latest-element request guard test helper could not be loaded");
}

/** Install the imported main-module helper in JSDOM before evaluating stripped main.ts. */
export function installLatestElementRequestGuard(targetWindow) {
  targetWindow.__createLatestElementRequestGuard = createGuard;
  return "const createLatestElementRequestGuard = window.__createLatestElementRequestGuard;";
}
