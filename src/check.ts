// How an exercise is written into the guest and checked. No browser APIs
// here, so image/test-image.mjs can use it under Node too.
import type { Exercise } from "./exercises";

/** The subset of unkernel's KernelHandle used here. */
interface Execer {
  exec(file: string, args: string[], opts: { input: string }): Promise<{ exitCode: number | null; stderr: string }>;
}

export const HOME = "/home/user/rustlings";
// tokio, prebuilt in the image for exercises/24_async (image/build.mjs).
const DEPS = "/opt/rustlings/deps/target/debug/deps";

const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

export function exerciseDir(ex: Exercise) {
  return ex.dir ? `${HOME}/exercises/${ex.dir}` : `${HOME}/exercises`;
}

/** Writes the exercise and its input files into the guest. */
export async function writeExercise(vm: Execer, ex: Exercise, code: string) {
  const dir = exerciseDir(ex);
  const files: Record<string, string> = { ...ex.inputFiles, [`${ex.name}.rs`]: code };
  for (const [name, content] of Object.entries(files)) {
    const r = await vm.exec("sh", ["-c", `mkdir -p ${q(dir)} && cat > ${q(`${dir}/${name}`)}`], { input: content });
    if (r.exitCode !== 0) throw new Error(`writing ${name}: ${r.stderr}`);
  }
}

/**
 * The shell script that checks an exercise the way Rustlings does: it must
 * compile (with Clippy's lints as errors where the exercise asks for it),
 * its tests must pass, or its program must run successfully.
 * Exit status 0 means the exercise is solved.
 */
export function checkScript(ex: Exercise): string {
  const dir = exerciseDir(ex);
  const out = `/tmp/rustlings/${ex.name}`;
  const compiler = ex.strictClippy ? "clippy-driver" : "rustc";
  const flags = ["--edition 2024", "--color always", "-C debuginfo=0", `--crate-name ${ex.name}`];
  if (ex.strictClippy) flags.push("-D warnings");
  if (ex.dir === "24_async") flags.push(`-L dependency=${DEPS}`, `--extern tokio=$(ls ${DEPS}/libtokio-*.rlib | head -n1)`);
  const say = (s: string) => `printf '\\033[2m$ %s\\033[0m\\n' ${q(s)}`;
  const lines = [
    `cd ${q(dir)} || exit 90`,
    `mkdir -p /tmp/rustlings`,
  ];
  if (ex.test) {
    lines.push(
      say(`${compiler} --test ${ex.name}.rs`),
      `${compiler} ${flags.join(" ")} --test ${ex.name}.rs -o ${out}-test || exit 1`,
      say(`./${ex.name} (tests)`),
      `${out}-test --color always || exit 2`,
    );
  } else {
    lines.push(
      say(`${compiler} ${ex.name}.rs`),
      `${compiler} ${flags.join(" ")} ${ex.name}.rs -o ${out} || exit 1`,
      say(`./${ex.name}`),
      `${out} || exit 2`,
    );
  }
  return lines.join("\n");
}

