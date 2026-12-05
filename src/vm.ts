// The Linux VM: unkernel booting our rustlings.erofs (Alpine + Rust) in a
// Web Worker. Everything below runs in the browser; there is no server.
import { checkSupport, createKernel, opfsAvailable, type KernelHandle, type BootProgress } from "unkernel";
export { HOME, checkScript, exerciseDir, writeExercise } from "./check.ts";

export type Vm = KernelHandle;

const DISTRO_URL = new URL(`${import.meta.env.BASE_URL}distros/rustlings.erofs`, location.href).href;

export async function supportProblems(): Promise<string[]> {
  const s = await checkSupport();
  return s.ok ? [] : s.problems;
}

export async function bootVm(onProgress: (text: string) => void, log: (line: string) => void): Promise<Vm> {
  const isolated = globalThis.crossOriginIsolated === true;
  const persistent = await opfsAvailable().catch(() => false);
  const base = {
    worker: true as const,
    distro: DISTRO_URL,
    cpus: isolated ? Math.min(4, Math.max(1, Math.floor((navigator.hardwareConcurrency || 2) / 2))) : 1,
    // rustc (LLVM) needs about 1 GiB; with 512 MiB it cannot even load
    // ("Error loading shared library libscudo.so: Out of memory"). unkernel's
    // automatic size gives only 512 MiB where the browser reports <= 4 GB of
    // device memory, so ask for 2 GiB explicitly. The browser commits the
    // pages only as the guest touches them. ?mem=N overrides it.
    memoryMiB: Number(new URLSearchParams(location.search).get("mem")) || 2048,
    memoryFallbackMiB: [1536, 1024],
    log: (line: string) => log(line),
    onProgress: (p: BootProgress) => onProgress(describe(p)),
  };
  try {
    // A persistent data disk keeps the guest's files (the terminal's work,
    // compiler caches) between visits; OPFS where the browser has it.
    return await createKernel({
      ...base,
      disks: [{ kind: "data", template: "bundled", ...(persistent ? { backend: "opfs" as const } : {}) }],
    });
  } catch (e) {
    log(`boot with a data disk failed (${(e as Error).message}); booting without one`);
    return await createKernel(base);
  }
}

function describe(p: BootProgress): string {
  const any = p as unknown as Record<string, unknown>;
  const stage = String(any.stage ?? "booting");
  const loaded = typeof any.loaded === "number" ? any.loaded : undefined;
  const total = typeof any.total === "number" ? any.total : undefined;
  if (loaded !== undefined && total) return `${stage} ${Math.round((loaded / total) * 100)}%`;
  if (loaded !== undefined) return `${stage} ${(loaded / 1048576).toFixed(1)} MB`;
  return stage;
}

/** Runs a script on a pty, streaming its output; resolves with its exit code. */
export async function runOnPty(
  vm: Vm,
  script: string,
  cols: number,
  rows: number,
  onBytes: (b: Uint8Array) => void,
): Promise<number> {
  const pty = await vm.spawn("sh", ["-c", script], { cols, rows });
  const reading = pty.output.pipeTo(new WritableStream({ write: (b) => onBytes(b) })).catch(() => {});
  const end = await pty.ended;
  await reading;
  return end.type === "exit" ? end.code : end.type === "signal" ? 128 + end.signal : 255;
}
