// Module hooks for stub-herdr.mjs: resolve Herdr's modules to stubs that
// export every name the mod's files import from them.
import { readFileSync, readdirSync } from "node:fs";

const STUBBED = ["herdr", "gpui-kit", "gpui-base"];
const modDir = new URL("../../mods/kessel/", import.meta.url);

/** Every name the mod imports from `spec`, read from its own sources. @param {string} spec */
function namesFrom(spec) {
  const names = new Set();
  const re = new RegExp(`import\\s*\\{([^}]*)\\}\\s*from\\s*"${spec}"`, "g");
  for (const f of readdirSync(modDir).filter((n) => n.endsWith(".js"))) {
    for (const m of readFileSync(new URL(f, modDir), "utf8").matchAll(re)) {
      for (const n of m[1].split(",")) if (n.trim()) names.add(n.trim().split(/\s+as\s+/)[0]);
    }
  }
  return [...names];
}

export async function resolve(specifier, context, next) {
  if (STUBBED.includes(specifier)) return { url: `kessel-stub:${specifier}`, shortCircuit: true };
  return next(specifier, context);
}

export async function load(url, context, next) {
  if (!url.startsWith("kessel-stub:")) return next(url, context);
  const spec = url.slice("kessel-stub:".length);
  const lines = namesFrom(spec).map((n) =>
    n === "View"
      ? "export class View {}"
      : `export function ${n}() { throw new Error("${spec}.${n} is Herdr's: not callable outside it"); }`);
  return { format: "module", source: lines.join("\n"), shortCircuit: true };
}
