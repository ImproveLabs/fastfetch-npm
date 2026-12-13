# @improvelabs/fastfetch

[fastfetch](https://github.com/fastfetch-cli/fastfetch), the system information tool, as an npm
package. It carries the executables from fastfetch's own releases, unchanged.

```sh
npx @improvelabs/fastfetch
npm install -g @improvelabs/fastfetch
```

`fastfetch -c neofetch.jsonc` and the other [presets](https://github.com/fastfetch-cli/fastfetch/tree/dev/presets)
work as they do for a system install.

## How it is put together

The main package holds a small launcher. Each platform is its own package, listed as an optional
dependency with `os` and `cpu` set, so npm, pnpm, Yarn and Bun install only the one for the machine.
A platform package holds the executable, the presets and the licenses.

| Package suffix | Machine | fastfetch release archive |
| --- | --- | --- |
| `darwin-arm64` | Apple Silicon Mac | `fastfetch-macos-universal` |
| `darwin-x64` | Intel Mac | `fastfetch-macos-universal` |
| `linux-x64-gnu` | x86-64 Linux | `fastfetch-linux-amd64-polyfilled` |
| `linux-x64-musl` | x86-64 Linux on musl, such as Alpine | `fastfetch-musl-amd64` |
| `linux-arm64-gnu` | ARM64 Linux | `fastfetch-linux-aarch64-polyfilled` |
| `linux-arm-gnueabihf` | 32-bit ARM Linux | `fastfetch-linux-armv7l` |
| `linux-ia32-gnu` | 32-bit x86 Linux | `fastfetch-linux-i686` |
| `linux-riscv64-gnu` | RISC-V Linux | `fastfetch-linux-riscv64` |
| `linux-ppc64-gnu` | little-endian PowerPC Linux | `fastfetch-linux-ppc64le` |
| `linux-s390x-gnu` | IBM Z Linux | `fastfetch-linux-s390x` |
| `win32-x64-msvc` | x86-64 Windows | `fastfetch-windows-amd64` |
| `win32-arm64-msvc` | ARM64 Windows | `fastfetch-windows-aarch64` |
| `freebsd-x64` | x86-64 FreeBSD | `fastfetch-freebsd-amd64` |

On Linux the executable needs the C library it was built against. The x64 and arm64 packages use
fastfetch's `polyfilled` builds, which reference no glibc newer than 2.17 in 2.72.0. The other Linux
packages need a newer one.

## Releases

A workflow runs daily and whenever `trunk` changes. It packs a release in four steps, and publishes
only from `trunk`:

1. **Pack.** Downloads each archive from fastfetch's release, checks it against the SHA-256 that
   GitHub recorded for the asset and against the release attestation, and packs one npm archive per
   platform.
2. **Smoke test.** Installs the packed archives with npm on six GitHub-hosted machines and in an
   Alpine container, and runs fastfetch in each.
3. **Publish.** Publishes the platform packages and then the main one, each with provenance. A
   version already on npm with the same contents is left alone.
4. **Verify.** Installs the published package from npm in the same machines and container and runs it.

The schedule packages the newest release that is at least 14 days old, which gives a bad release time
to be withdrawn before it reaches npm. To package another one, run the workflow by hand and give its
tag. The schedule always publishes; a manual run publishes only when its `publish` switch is on.

## Publishing

Publishing needs the repository secret `NPM_TOKEN`: an npm automation token, or a granular token that
bypasses 2FA, allowed to publish to the `@improvelabs` scope. Without it every run still packs and
smoke tests, and the publish step reports that it published nothing.

## Working on this repository

Install Node.js 24 and Bun 1.4.5.

```sh
npm ci --ignore-scripts
npm run check
npm run pack -- 2.72.0                     # dist/*.tgz and dist/manifest.json
npm run smoke -- packed dist darwin-arm64  # the suffix of a package for this machine
```

The napi-rs CLI writes the platform manifests from the `napi.targets` list in `package.json`.
`scripts/targets.ts` names the release archive that fills each one, and `scripts/pack.ts` fills it.

This project is not affiliated with fastfetch-cli. fastfetch is MIT licensed, Copyright (c) 2021-2023
Linus Dierheimer and Copyright (c) 2022-2026 Carter Li, and each platform package carries its license.
