// Builds public/distros/rustlings.erofs: the official unkernel Alpine image
// plus Rust (rustc, cargo, clippy) and a prebuilt tokio for the async exercise.
//
// It uses unkernel itself: boot the released alpine.erofs under Node with a
// network, install the packages inside the guest, then stream the guest's
// distro layer (the read-only image + everything we changed, without the kw
// layer that unkernel lays over every distro) out as a tar, and pack that
// tar with mkfs.erofs (label kwroot).
//
//   node build.mjs            (Node 24+, mkfs.erofs from erofs-utils on PATH)
import { createKernel, directBackend } from "unkernel/node";
import { createHash } from "node:crypto";
import { createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { Writable } from "node:stream";
import path from "node:path";

const VERSION = "0.3.0-261202-b033dc7";
const BASE_URL = `https://github.com/pithings/unkernel/releases/download/v${VERSION}/`;
const here = path.dirname(new URL(import.meta.url).pathname);
const work = path.join(here, ".work");
const out = path.resolve(here, "../public/distros/rustlings.erofs");
mkdirSync(work, { recursive: true });
mkdirSync(path.dirname(out), { recursive: true });

// 1. The released Alpine image, checked against the release's distros.json.
const base = path.join(work, "alpine.erofs");
const index = await (await fetch(BASE_URL + "distros.json")).json();
const alpine = index.distros.find((d) => d.name === "alpine");
const sha = (f) => createHash("sha256").update(readFileSync(f)).digest("hex");
if (!existsSync(base) || sha(base) !== alpine.sha256) {
  console.log("downloading alpine.erofs");
  const res = await fetch(BASE_URL + alpine.file);
  await writeFile(base, Buffer.from(await res.arrayBuffer()));
  if (sha(base) !== alpine.sha256) throw new Error("alpine.erofs: SHA-256 mismatch");
}

// 2. Boot it with a network and enough memory for the toolchain in tmpfs.
const vm = await createKernel({ distro: base, net: directBackend(), memoryMiB: 4000 });
const run = async (script, opts = {}) => {
  const t = Date.now();
  const r = await vm.exec("sh", ["-c", `set -e\n${script}`], { timeout: 3_600_000, ...opts });
  console.log(`$ ${script.trim().split("\n")[0]} … (${((Date.now() - t) / 1000).toFixed(1)} s, exit ${r.exitCode})`);
  if (r.exitCode !== 0) {
    console.error(r.stdout, r.stderr);
    throw new Error("guest command failed");
  }
  return r.stdout;
};
const root = { user: "root" };

// Build-host specifics: BUILD_CA_FILE adds a CA (e.g. an intercepting proxy's)
// for cargo only; apk fetches over http (it checks package signatures anyway).
const ca = process.env.BUILD_CA_FILE ? readFileSync(process.env.BUILD_CA_FILE, "utf8") : "";
if (ca) await run("cat > /tmp/build-ca.pem", { ...root, input: ca });
const cargoEnv = ca ? "CARGO_HTTP_CAINFO=/tmp/build-ca.pem " : "";
await run(`
grep -q '/community$' /etc/apk/repositories || cat /etc/kw-apk-lazy >> /etc/apk/repositories
cp /etc/apk/repositories /tmp/repositories.orig
sed -i 's|^https://|http://|' /etc/apk/repositories
apk add --no-cache rust cargo rust-clippy musl-dev
cp /tmp/repositories.orig /etc/apk/repositories
`, root);
console.log(await run("rustc --version; cargo --version; clippy-driver --version"));

// tokio for exercises/24_async: built once here, linked with --extern later.
await run(`
mkdir -p /opt/rustlings/deps/src
cd /opt/rustlings/deps
cat > Cargo.toml <<'EOF'
[package]
name = "deps"
version = "0.0.0"
edition = "2024"
[lib]
path = "src/lib.rs"
[dependencies]
tokio = { version = "1", features = ["fs", "macros", "rt-multi-thread"] }
[profile.dev]
debug = 0
EOF
echo 'pub use tokio;' > src/lib.rs
${cargoEnv}CARGO_HOME=/tmp/cargo-home cargo build --quiet
rm -rf /tmp/cargo-home target/debug/incremental target/debug/build target/debug/.fingerprint
ls target/debug/deps | grep -E '^libtokio(_macros)?-'
`, root);

// A first compile, to see that the toolchain links, and how long it takes.
await run(`
cd /tmp && printf 'fn main() { println!("hello from rustc"); }\\n' > h.rs
time rustc --edition 2024 -C debuginfo=0 h.rs -o h && ./h
`);

const imageId = `rustlings-${Date.now().toString(36)}`;
await run(`
echo rustlings > /usr/lib/kw-distro
echo ${imageId} > /usr/lib/kw-image
rm -rf /var/cache/apk/* /root/.cargo /home/user/.cargo /tmp/* 2>/dev/null || true
# The distro layer alone (image + our changes), without unkernel's kw layer.
mkdir -p /mnt/img
mount -t overlay overlay -o ro,lowerdir=/run/kw-lower/kw/tmp/upper:/run/kw-lower/kw/distro /mnt/img
du -sh /mnt/img
`, root);

// 3. Stream the tree out as tar.
const tarFile = path.join(work, "root.tar");
const tar = await vm.spawn("sh", ["-c", "cd /mnt/img && tar -cf - ."], { pty: false, user: "root" });
tar.stderr.pipeTo(new WritableStream({ write: (b) => process.stderr.write(b) }));
const file = createWriteStream(tarFile);
await tar.stdout.pipeTo(Writable.toWeb(file));
console.log("tar:", (statSync(tarFile).size / 1e6).toFixed(0), "MB");
await vm.exec("poweroff", [], root).catch(() => {});
await Promise.race([vm.exited, new Promise((r) => setTimeout(r, 5000))]);

// 4. Pack it: erofs labelled kwroot.
rmSync(out, { force: true });
// Uncompressed: the guest kernel reads zstd and plain erofs (not lz4), and
// the browser fetches only the blocks it reads anyway.
execFileSync("mkfs.erofs", ["--quiet", "--tar=f", "-L", "kwroot", "-T0", out, tarFile], { stdio: "inherit" });
rmSync(tarFile, { force: true });
console.log("wrote", out, (statSync(out).size / 1e6).toFixed(0), "MB");
process.exit(0);
