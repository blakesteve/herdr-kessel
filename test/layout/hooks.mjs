// Module hooks for test/layout.test.mjs: Herdr's UI modules resolve to the
// element recorder in gpui.mjs.
const recorder = new URL("./gpui.mjs", import.meta.url).href;

export async function resolve(specifier, context, next) {
  if (specifier === "gpui-kit" || specifier === "gpui-base") return { url: recorder, shortCircuit: true };
  return next(specifier, context);
}
