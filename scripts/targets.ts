import metadata from "../package.json";

export const upstream = {
  repository: "fastfetch-cli/fastfetch",
  /** A scheduled run packages the newest release this many days after it was published. */
  settlingDays: 14,
} as const;

type Release = {
  /** The directory the napi-rs CLI creates, named by platform, architecture and ABI. */
  platform: string;
  /** The archive's name on the release, which is also the directory inside it. */
  archive: string;
  format: "tar.gz" | "zip";
};

/** The release archive that fills each target `napi.targets` lists. */
const releases = {
  "aarch64-apple-darwin": { platform: "darwin-arm64", archive: "fastfetch-macos-universal", format: "tar.gz" },
  "x86_64-apple-darwin": { platform: "darwin-x64", archive: "fastfetch-macos-universal", format: "tar.gz" },
  "x86_64-unknown-linux-gnu": {
    platform: "linux-x64-gnu",
    archive: "fastfetch-linux-amd64-polyfilled",
    format: "tar.gz",
  },
  "x86_64-unknown-linux-musl": { platform: "linux-x64-musl", archive: "fastfetch-musl-amd64", format: "tar.gz" },
  "aarch64-unknown-linux-gnu": {
    platform: "linux-arm64-gnu",
    archive: "fastfetch-linux-aarch64-polyfilled",
    format: "tar.gz",
  },
  "armv7-unknown-linux-gnueabihf": {
    platform: "linux-arm-gnueabihf",
    archive: "fastfetch-linux-armv7l",
    format: "tar.gz",
  },
  "i686-unknown-linux-gnu": { platform: "linux-ia32-gnu", archive: "fastfetch-linux-i686", format: "tar.gz" },
  "riscv64gc-unknown-linux-gnu": {
    platform: "linux-riscv64-gnu",
    archive: "fastfetch-linux-riscv64",
    format: "tar.gz",
  },
  "powerpc64le-unknown-linux-gnu": {
    platform: "linux-ppc64-gnu",
    archive: "fastfetch-linux-ppc64le",
    format: "tar.gz",
  },
  "s390x-unknown-linux-gnu": { platform: "linux-s390x-gnu", archive: "fastfetch-linux-s390x", format: "tar.gz" },
  "x86_64-pc-windows-msvc": { platform: "win32-x64-msvc", archive: "fastfetch-windows-amd64", format: "zip" },
  "aarch64-pc-windows-msvc": { platform: "win32-arm64-msvc", archive: "fastfetch-windows-aarch64", format: "zip" },
  "x86_64-unknown-freebsd": { platform: "freebsd-x64", archive: "fastfetch-freebsd-amd64", format: "tar.gz" },
} as const satisfies Record<string, Release>;

export type Target = Release & { triple: string };

export const targets: Target[] = metadata.napi.targets.map((triple) => {
  const release = (releases as Record<string, Release>)[triple];
  if (!release) throw new Error(`No release archive is named for ${triple}`);
  return { triple, ...release };
});

/** The main package, or one of its platform packages when a suffix is given. */
export function packageName(platform = "") {
  return `${metadata.name}${platform && `-${platform}`}`;
}

/** The `cpu` a platform package selects, which is the second part of its suffix. */
export function cpu(platform: string) {
  return platform.split("-")[1] || "";
}

/** Machine numbers by executable format and `cpu`, as the file headers record them. */
export const machineCodes: Record<string, Record<string, number>> = {
  elf: { x64: 62, arm64: 183, arm: 40, ia32: 3, riscv64: 243, ppc64: 21, s390x: 22 },
  macho: { x64: 0x01000007, arm64: 0x0100000c },
  pe: { x64: 0x8664, arm64: 0xaa64 },
};
