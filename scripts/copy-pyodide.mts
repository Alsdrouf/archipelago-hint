/**
 * Copies Pyodide (Python for the browser) from node_modules to public/, where
 * the tracker loads it from. Runs by itself before "npm run dev" and "build".
 */
import { copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const FILES: readonly string[] = [
  "pyodide.mjs",
  "pyodide.asm.mjs",
  "pyodide.asm.wasm",
  "python_stdlib.zip",
  "pyodide-lock.json",
];

const root: string = join(import.meta.dirname, "..");
const target: string = join(root, "public", "python", "pyodide");
mkdirSync(target, { recursive: true });
for (const file of FILES) {
  copyFileSync(join(root, "node_modules", "pyodide", file), join(target, file));
}
