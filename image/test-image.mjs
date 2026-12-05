// Boots public/distros/rustlings.erofs under Node and checks some exercises'
// solutions with the same script the website uses.
import { createKernel } from "unkernel/node";
import { readFileSync } from "node:fs";
const { exercises } = JSON.parse(readFileSync(new URL("../src/exercises.json", import.meta.url)));
const { checkScript, writeExercise } = await import("../src/check.ts");
const vm = await createKernel({ distro: new URL("../public/distros/rustlings.erofs", import.meta.url).pathname });
console.log((await vm.exec("sh", ["-c", "cat /usr/lib/kw-distro; id; ls /tmp; rustc -V"])).stdout);
const names = process.argv.slice(2);
let fails = 0;
for (const ex of exercises.filter((e) => names.length === 0 || names.includes(e.name))) {
  for (const [label, code, want] of [["solution", ex.solution, 0], ["exercise", ex.source, null]]) {
    if (!code) continue;
    await writeExercise(vm, ex, code);
    const t = Date.now();
    const r = await vm.exec("sh", ["-c", checkScript(ex)], { timeout: 600000 });
    const ok = want === null ? true : r.exitCode === want;
    if (!ok) fails++;
    console.log(`${ok ? "ok  " : "FAIL"} ${ex.name} ${label}: exit ${r.exitCode} (${((Date.now() - t) / 1000).toFixed(1)} s)`);
    if (!ok) console.log(r.stdout.slice(-1500), r.stderr.slice(-1500));
  }
}
await vm.exec("poweroff", [], { user: "root" }).catch(() => {});
process.exit(fails ? 1 : 0);
