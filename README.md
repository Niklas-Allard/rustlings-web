# Rustlings in the browser

**Live: https://niklas-allard.github.io/rustlings-web/**

Learn Rust with the [Rustlings](https://github.com/rust-lang/rustlings) exercises. The site has no backend.
Your code is compiled by the **real `rustc`**, running in a real Linux kernel compiled to WebAssembly by
[unkernel](https://docs.unkernel.dev/sdk). That Linux runs in a Web Worker in your browser tab.

- 95 exercises in 26 chapters, each with its hint, chapter introduction and official solution.
- **Check** (Ctrl+Enter) works the way Rustlings checks an exercise:
  - Exercises with tests are compiled with `rustc --test`, and the tests must pass.
  - Other exercises must compile, and the program must run without error.
  - The Clippy chapter is checked with `clippy-driver -D warnings`.
  - The async exercise links a copy of `tokio` that is prebuilt in the image.
- The **Terminal** tab opens a real shell in the VM, with `rustc`, `cargo` and `clippy-driver` available.
- Your progress and code are saved in `localStorage`. The VM's files are saved on a data disk in OPFS (or in IndexedDB if OPFS is missing).

## How it works

| Part | What it is |
| --- | --- |
| `unkernel` (npm) | A Linux kernel and emulator compiled to WebAssembly. It boots an aarch64 Linux userland in the page. |
| `public/distros/rustlings.erofs` | Our distro image: unkernel's Alpine image plus `rust`, `cargo`, `rust-clippy` and a prebuilt tokio. It is read lazily with HTTP range requests, so only the blocks rustc needs are downloaded. |
| `src/vm.ts` | Boots the VM (`createKernel({ worker: true, distro, disks })`), writes exercise files (`exec` + stdin) and runs the check script on a pty (`spawn`). |
| `src/main.ts` | The UI: CodeMirror editor, xterm.js output and shell, the exercise list. |
| `public/coi-serviceworker.js` | Adds COOP/COEP on static hosts. The page then becomes cross-origin isolated, and the guest can use several CPUs. |

### Why the toolchain is baked into the image

unkernel.dev installs packages at runtime with `apk` through its own Wisp proxy. That proxy is a server, and
it only accepts unkernel's own origins. A page without a backend has no network in the guest, so this site
puts Rust into the distro image ahead of time. unkernel's own distro builds do the same.

## Build

```bash
npm install
npm run exercises      # vendor/rustlings → src/exercises.json
npm run image          # → public/distros/rustlings.erofs (needs Node 24+ and mkfs.erofs from erofs-utils)
npm run test:image     # checks all 95 exercises (solution passes, unsolved fails) under Node
npm run dev            # or: npm run build && npm run preview
```

`image/build.mjs` uses unkernel itself to build the image:

1. Boot the released `alpine.erofs` under Node with a network.
2. Run `apk add rust cargo rust-clippy musl-dev` in the guest, and build tokio.
3. Stream the distro layer out as a tar. This is the image plus our changes, without unkernel's own layer.
4. Pack the tar with `mkfs.erofs -L kwroot`.

Behind an HTTPS-intercepting proxy, pass its CA with `BUILD_CA_FILE=/path/ca.pem npm run image`.

## Deploy (GitHub Pages)

`.github/workflows/pages.yml` runs on every push to `main`:

1. It builds the distro image with `npm run image`. The image is cached until `image/build.mjs` or the lockfile changes.
2. It checks a few exercises against the image as a smoke test.
3. It builds the site and deploys `dist/` to GitHub Pages.

One-time setup: **Settings → Pages → Build and deployment → Source: GitHub Actions**.

## Hosting

The output in `dist/` is static. The host must answer **HTTP range requests** for the `.erofs` image. GitHub
Pages, Netlify, Cloudflare Pages and nginx all do. If the host can also send these headers, the service
worker is not needed:

```
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

Browser requirements (JSPI): Chrome or Edge 137+, Firefox 153+, Safari 27+.

## Licenses

- Rustlings exercises, hints and solutions: MIT (`vendor/rustlings/LICENSE`).
- unkernel: MIT, with the kernel under GPL-2.0.
- The image holds Alpine Linux packages under their own licenses, among them Rust (MIT/Apache-2.0) and tokio (MIT).
