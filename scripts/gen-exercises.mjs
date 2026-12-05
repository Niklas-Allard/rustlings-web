// Reads vendor/rustlings (the Rustlings repository, MIT) and writes
// src/exercises.json: every exercise in order with its source, solution,
// hint, chapter README and input files.
import { readFileSync, existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parse } from "smol-toml";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../vendor/rustlings");
const info = parse(readFileSync(path.join(root, "info.toml"), "utf8"));
const read = (p) => (existsSync(p) ? readFileSync(p, "utf8") : null);

const chapters = {};
const exercises = info.exercises.map((e) => {
  const dir = e.dir ?? "";
  if (dir && !(dir in chapters)) chapters[dir] = read(path.join(root, "exercises", dir, "README.md"));
  const inputFiles = {};
  for (const f of e.input_files ?? []) inputFiles[f] = readFileSync(path.join(root, "exercises", dir, f), "utf8");
  return {
    name: e.name,
    dir,
    test: e.test ?? true,
    strictClippy: e.strict_clippy ?? false,
    skipCheckUnsolved: e.skip_check_unsolved ?? false,
    hint: e.hint.trim(),
    source: readFileSync(path.join(root, "exercises", dir, `${e.name}.rs`), "utf8"),
    solution: read(path.join(root, "solutions", dir, `${e.name}.rs`)),
    inputFiles,
  };
});

writeFileSync(
  path.resolve(root, "../../src/exercises.json"),
  JSON.stringify({ welcome: info.welcome_message, final: info.final_message, chapters, exercises }),
);
console.log(`${exercises.length} exercises in ${Object.keys(chapters).length} chapters`);
