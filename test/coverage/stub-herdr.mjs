// Coverage only (npm run coverage): lets Node import the mod's Herdr glue
// (main.js, ui.js, store.js, updater.js), so the report counts those files
// instead of leaving them out. Node lists only files a test loads, and they
// import Herdr's modules, which exist only inside Herdr.
//
// This is not a mock: nothing here behaves like Herdr, and no test asserts
// through it. Each name the mod imports from "herdr", "gpui-kit" or
// "gpui-base" is a stub that throws if it's called, so loading a file runs
// only its top level, and its functions count as untested.
import { register } from "node:module";

register(new URL("./stub-hooks.mjs", import.meta.url));
