import "@xterm/xterm/css/xterm.css";
import "./style.css";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { EditorView, basicSetup } from "codemirror";
import { EditorState } from "@codemirror/state";
import { keymap } from "@codemirror/view";
import { indentWithTab } from "@codemirror/commands";
import { StreamLanguage, indentUnit } from "@codemirror/language";
import { rust } from "@codemirror/legacy-modes/mode/rust";
import { oneDark } from "@codemirror/theme-one-dark";
import { chapters, chapterTitle, exercises, finalMessage, welcome, type Exercise } from "./exercises";
import { renderMarkdown, escapeHtml } from "./markdown";
import { HOME, bootVm, checkScript, runOnPty, supportProblems, writeExercise, type Vm } from "./vm";


const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

// ---------- saved state (localStorage) ----------
const store = {
  code: (name: string) => localStorage.getItem(`rustlings:code:${name}`),
  setCode: (name: string, code: string | null) =>
    code === null ? localStorage.removeItem(`rustlings:code:${name}`) : localStorage.setItem(`rustlings:code:${name}`, code),
  done: new Set<string>(JSON.parse(localStorage.getItem("rustlings:done") ?? "[]")),
  saveDone() { localStorage.setItem("rustlings:done", JSON.stringify([...this.done])); },
  get current() { return localStorage.getItem("rustlings:current") ?? exercises[0].name; },
  set current(name: string) { localStorage.setItem("rustlings:current", name); },
};

let current: Exercise = exercises.find((e) => e.name === store.current) ?? exercises[0];
let vm: Vm | null = null;
let busy = false;

// ---------- terminals ----------
const termTheme = { background: "#0f1115", foreground: "#e3e6eb", cursor: "#f0743e", selectionBackground: "#3a3f4b" };
const termOpts = { fontFamily: 'ui-monospace, "JetBrains Mono", Menlo, Consolas, monospace', fontSize: 13, theme: termTheme, convertEol: true, scrollback: 5000 };
const outTerm = new Terminal({ ...termOpts, disableStdin: true, cursorBlink: false });
const outFit = new FitAddon();
outTerm.loadAddon(outFit);
outTerm.open($("out-term"));
const shellTerm = new Terminal({ ...termOpts, convertEol: false, cursorBlink: true });
const shellFit = new FitAddon();
shellTerm.loadAddon(shellFit);
shellTerm.open($("shell-term"));
const fitAll = () => { try { outFit.fit(); shellFit.fit(); } catch { /* hidden */ } };
new ResizeObserver(fitAll).observe($("split"));

outTerm.writeln("\x1b[1;38;5;209mWelcome to Rustlings, running in your browser.\x1b[0m");
outTerm.writeln("\x1b[2m" + welcome.split("\n").slice(0, 2).join(" ") + "\x1b[0m");
outTerm.writeln("");
outTerm.writeln("Fix the code above, then press \x1b[1m▶ Check\x1b[0m (Ctrl+Enter). The code is compiled with the real");
outTerm.writeln("rustc inside a Linux VM in this tab. No server involved.");
outTerm.writeln("");

// ---------- tabs ----------
function showTab(name: string) {
  document.querySelectorAll<HTMLElement>(".tab").forEach((t) => t.classList.toggle("active", t.dataset.tab === name));
  document.querySelectorAll<HTMLElement>(".tab-body").forEach((b) => (b.hidden = b.dataset.body !== name));
  fitAll();
  if (name === "terminal") { void startShell(); shellTerm.focus(); }
}
document.querySelectorAll<HTMLElement>(".tab").forEach((t) => t.addEventListener("click", () => showTab(t.dataset.tab!)));

// ---------- editor ----------
const editor = new EditorView({
  parent: $("editor"),
  state: EditorState.create({ doc: "", extensions: editorExtensions() }),
});
function editorExtensions() {
  return [
    basicSetup,
    StreamLanguage.define(rust),
    indentUnit.of("    "),
    oneDark,
    keymap.of([
      indentWithTab,
      { key: "Mod-Enter", run: () => (void check(), true) },
      { key: "Mod-s", run: () => (void check(), true), preventDefault: true },
    ]),
    EditorView.updateListener.of((u) => {
      if (u.docChanged) store.setCode(current.name, u.state.doc.toString());
    }),
  ];
}
function setDoc(text: string) {
  editor.setState(EditorState.create({ doc: text, extensions: editorExtensions() }));
}

// ---------- sidebar ----------
function renderSidebar() {
  const nav = $("sidebar");
  nav.innerHTML = "";
  const byDir = new Map<string, Exercise[]>();
  for (const ex of exercises) {
    if (!byDir.has(ex.dir)) byDir.set(ex.dir, []);
    byDir.get(ex.dir)!.push(ex);
  }
  for (const [dir, list] of byDir) {
    const solved = list.filter((e) => store.done.has(e.name)).length;
    const det = document.createElement("details");
    det.className = "chapter" + (solved === list.length ? " complete" : "");
    det.open = list.includes(current);
    det.innerHTML = `<summary>${escapeHtml(chapterTitle(dir))}<span class="count">${solved}/${list.length}</span></summary>`;
    for (const ex of list) {
      const b = document.createElement("button");
      b.className = "ex-link" + (ex === current ? " current" : "") + (store.done.has(ex.name) ? " done" : "");
      b.innerHTML = `<span class="mark">${store.done.has(ex.name) ? "✓" : "·"}</span>${escapeHtml(ex.name)}`;
      b.addEventListener("click", () => select(ex));
      det.append(b);
    }
    nav.append(det);
  }
  nav.querySelector(".current")?.scrollIntoView({ block: "nearest" });
  const n = store.done.size;
  $("progress-text").textContent = `${n} / ${exercises.length}`;
  $("progress-fill").style.width = `${(n / exercises.length) * 100}%`;
}

// ---------- exercise view ----------
function select(ex: Exercise) {
  current = ex;
  store.current = ex.name;
  setDoc(store.code(ex.name) ?? ex.source);
  const idx = exercises.indexOf(ex);
  $("crumbs").textContent = `${chapterTitle(ex.dir)} · exercise ${idx + 1} of ${exercises.length}`;
  const done = store.done.has(ex.name);
  $("ex-title").innerHTML = `${escapeHtml(ex.name)}.rs <span class="badge${done ? " done" : ""}">${done ? "solved" : ex.test ? "make the tests pass" : "make it compile and run"}</span>`;
  const readme = chapters[ex.dir];
  $("readme").hidden = !readme;
  $("readme-body").innerHTML = readme ? renderMarkdown(readme) : "";
  $("hint").hidden = true;
  $("btn-solution").hidden = !ex.solution;
  $("btn-next").toggleAttribute("disabled", idx === exercises.length - 1);
  setResult("", "");
  renderSidebar();
}

function setResult(text: string, cls: string) {
  const r = $("result");
  r.textContent = text;
  r.className = "result " + cls;
}

// ---------- check ----------
async function check() {
  if (!vm || busy) return;
  busy = true;
  $("btn-check").setAttribute("disabled", "");
  showTab("output");
  outTerm.reset();
  setResult("compiling…", "busy");
  const ex = current;
  const code = editor.state.doc.toString();
  const t0 = performance.now();
  try {
    await writeExercise(vm, ex, code);
    const status = await runOnPty(vm, checkScript(ex), outTerm.cols, outTerm.rows, (b) => outTerm.write(b));
    const secs = ((performance.now() - t0) / 1000).toFixed(1);
    if (status === 0) {
      const first = !store.done.has(ex.name);
      store.done.add(ex.name);
      store.saveDone();
      outTerm.writeln(`\r\n\x1b[1;32m✓ ${ex.name} is solved!\x1b[0m \x1b[2m(${secs} s)\x1b[0m`);
      if (store.done.size === exercises.length && first) outTerm.writeln("\r\n\x1b[1;38;5;209m" + finalMessage + "\x1b[0m");
      else outTerm.writeln("Press \x1b[1mNext →\x1b[0m to continue.");
      setResult("✓ solved", "ok");
      select(ex);
      setResult("✓ solved", "ok");
    } else {
      const what = status === 1 ? "does not compile" : status === 2 ? (ex.test ? "tests failed" : "the program failed") : `failed (exit ${status})`;
      outTerm.writeln(`\r\n\x1b[1;31m✗ ${ex.name}: ${what}\x1b[0m \x1b[2m(${secs} s)\x1b[0m`);
      setResult(`✗ ${what}`, "bad");
    }
  } catch (e) {
    outTerm.writeln(`\r\n\x1b[31m${(e as Error).message}\x1b[0m`);
    setResult("✗ error", "bad");
  } finally {
    busy = false;
    $("btn-check").removeAttribute("disabled");
  }
}

// ---------- buttons ----------
$("btn-check").addEventListener("click", () => void check());
$("btn-hint").addEventListener("click", () => {
  const h = $("hint");
  h.hidden = !h.hidden;
  h.innerHTML = `<strong>Hint:</strong> ${escapeHtml(current.hint)}`;
});
$("btn-reset").addEventListener("click", () => {
  if (!confirm(`Reset ${current.name}.rs to the original exercise? Your changes are lost.`)) return;
  store.setCode(current.name, null);
  setDoc(current.source);
});
$("btn-solution").addEventListener("click", () => {
  if (!current.solution) return;
  if (!confirm("Replace your code with the official solution? Try a bit longer first, maybe with the hint!")) return;
  setDoc(current.solution);
  store.setCode(current.name, current.solution);
});
$("btn-next").addEventListener("click", () => {
  const i = exercises.indexOf(current);
  if (i < exercises.length - 1) select(exercises[i + 1]);
});

// Resizable editor/output split.
{
  const divider = $("divider"), panel = document.querySelector<HTMLElement>(".panel")!, split = $("split");
  divider.addEventListener("pointerdown", (e) => {
    divider.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const r = split.getBoundingClientRect();
      const h = Math.min(r.height - 120, Math.max(100, r.bottom - ev.clientY));
      panel.style.flex = `0 0 ${h}px`;
    };
    divider.addEventListener("pointermove", move);
    divider.addEventListener("pointerup", () => divider.removeEventListener("pointermove", move), { once: true });
  });
}

// ---------- interactive shell ----------
let shellStarted = false;
async function startShell() {
  if (shellStarted || !vm) return;
  shellStarted = true;
  shellFit.fit();
  const pty = await vm.spawn(undefined, undefined, { cols: shellTerm.cols, rows: shellTerm.rows, cwd: HOME });
  shellTerm.onData((d) => void pty.write(d));
  shellTerm.onResize(({ cols, rows }) => void pty.resize(cols, rows));
  void pty.output.pipeTo(new WritableStream({ write: (b) => shellTerm.write(b) }));
  void pty.ended.then(() => {
    shellTerm.writeln("\r\n\x1b[2m[shell exited, switch tabs to start a new one]\x1b[0m");
    shellStarted = false;
  });
}

// ---------- VM status & boot ----------
function vmStatus(text: string, cls = "") {
  $("vm-status-text").textContent = text;
  $("vm-status").className = "vm-status " + cls;
}

async function boot() {
  const problems = await supportProblems();
  if (problems.length) {
    $("unsupported").hidden = false;
    $("unsupported-why").textContent = problems.join("\n");
    vmStatus("Not supported in this browser", "error");
    return;
  }
  const t0 = performance.now();
  try {
    vm = await bootVm((s) => vmStatus(`Starting Linux: ${s}`), (l) => console.debug("[unkernel]", l));
    vmStatus("Preparing the Rust compiler…");
    await vm.exec("mkdir", ["-p", `${HOME}/exercises`]);
    // Touch the toolchain once, so its files are fetched before the first Check.
    const r = await vm.exec("sh", ["-c", "rustc --version && cd /tmp && echo 'fn main(){}' > warm.rs && rustc -C debuginfo=0 warm.rs -o warm"], { timeout: 600_000 });
    const memMiB = Number((await vm.exec("sh", ["-c", "free -m | awk '/^Mem:/{print $2}'"])).stdout.trim()) || 0;
    if (r.exitCode !== 0) {
      const why = (r.stderr || r.stdout).trim().split("\n").pop() ?? "";
      outTerm.writeln(`\x1b[31mThe Rust compiler could not run in the VM (${memMiB} MB RAM):\x1b[0m ${why}`);
      if (/out of memory/i.test(why)) outTerm.writeln("Your browser gave the VM too little memory. Close other tabs and reload, or try ?mem=1536 in the address bar.");
      vmStatus(`rustc failed to start (${memMiB} MB RAM)`, "error");
      $("btn-check").removeAttribute("disabled");
      return;
    }
    const version = r.stdout.trim().split("\n")[0].replace(/ \(.*$/, "") || "rustc";
    vmStatus(`Ready · ${version} · ${memMiB} MB RAM · booted in ${((performance.now() - t0) / 1000).toFixed(0)} s`, "ready");
    $("btn-check").removeAttribute("disabled");
    void vm.exited.then(({ code }) => vmStatus(`Linux stopped (code ${code}); reload the page`, "error"));
  } catch (e) {
    console.error(e);
    vmStatus(`Could not start Linux: ${(e as Error).message}`, "error");
  }
}

select(current);
fitAll();
void boot();
