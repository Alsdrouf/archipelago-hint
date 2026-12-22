/**
 * Rebuilds public/python/archipelago.zip: the part of Archipelago that a
 * world's rules need, and the Python libraries that part needs. Only needed to
 * move to another version: change ARCHIPELAGO, then "npm run python:archipelago".
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { unzipSync, zipSync, type Unzipped } from "fflate";

const ARCHIPELAGO: string = "0.6.8";

/** Libraries as wheels. Their compiled parts are optional and left out. */
const WHEELS: readonly string[] = [
  "https://cdn.jsdelivr.net/pyodide/v314.0.8/full/pyyaml-6.0.3-cp314-cp314-pyemscripten_2026_0_wasm32.whl",
  "https://cdn.jsdelivr.net/pyodide/v314.0.8/full/typing_extensions-4.15.0-py3-none-any.whl",
  "https://cdn.jsdelivr.net/pyodide/v314.0.8/full/jinja2-3.1.6-py3-none-any.whl",
  "https://cdn.jsdelivr.net/pyodide/v314.0.8/full/markupsafe-3.0.3-cp314-cp314-pyemscripten_2026_0_wasm32.whl",
  "https://cdn.jsdelivr.net/pyodide/v314.0.8/full/platformdirs-4.9.4-py3-none-any.whl",
];
const PYPI: readonly [name: string, version: string][] = [
  ["schema", "0.7.8"],
  ["pathspec", "1.1.1"],
];

const CORE_FILE: RegExp =
  /^(LICENSE|(BaseClasses|CommonClient|Fill|ModuleUpdate|NetUtils|Options|Patch|Utils|entrance_rando|settings)\.py|rule_builder\/[^/]+\.py|worlds\/[^/]+\.py|worlds\/generic\/[^/]+\.py)$/;

type PypiRelease = { urls: { filename: string; url: string }[] };

async function download(url: string): Promise<Uint8Array> {
  const response: Response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${String(response.status)}`);
  return new Uint8Array(await response.arrayBuffer());
}

async function pypiWheel(name: string, version: string): Promise<string> {
  const response: Response = await fetch(`https://pypi.org/pypi/${name}/${version}/json`);
  const { urls } = (await response.json()) as PypiRelease;
  const wheel: string | undefined = urls.find(({ filename }: { filename: string }): boolean =>
    filename.endsWith("-none-any.whl"),
  )?.url;
  if (wheel === undefined) throw new Error(`${name} ${version} has no plain wheel.`);
  return wheel;
}

const out: Unzipped = {};

const source: Unzipped = unzipSync(
  await download(
    `https://github.com/ArchipelagoMW/Archipelago/archive/refs/tags/${ARCHIPELAGO}.zip`,
  ),
);
for (const [path, data] of Object.entries(source)) {
  const inside: string = path.slice(path.indexOf("/") + 1);
  if (CORE_FILE.test(inside)) out[inside] = data;
}

const wheels: string[] = [
  ...WHEELS,
  ...(await Promise.all(
    PYPI.map(([name, version]: [string, string]): Promise<string> => pypiWheel(name, version)),
  )),
];
for (const files of await Promise.all(
  wheels.map(async (url: string): Promise<Unzipped> => unzipSync(await download(url))),
)) {
  for (const [path, data] of Object.entries(files)) {
    // Keeps the licenses.
    if (path.endsWith(".py") || /licen[sc]e/i.test(path)) out[path] = data;
  }
}

const target: string = join(import.meta.dirname, "..", "public", "python", "archipelago.zip");
writeFileSync(target, zipSync(out, { level: 9, mtime: new Date(2026, 0, 1) }));
console.log(`${String(Object.keys(out).length)} files in ${target}`);
