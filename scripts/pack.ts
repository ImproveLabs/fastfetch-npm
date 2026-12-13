import { createHash } from "node:crypto";
import { chmod, cp, mkdir, mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, relative } from "node:path";
import metadata from "../package.json";
import { cpu, machineCodes, packageName, targets, upstream, type Target } from "./targets";

const [tag] = Bun.argv.slice(2);
const root = join(import.meta.dir, "..");
const dist = join(root, "dist");
const downloads = join(dist, "assets");

type Asset = { name: string; digest: string | null; browser_download_url: string };
type Release = { tag_name: string; published_at: string; draft: boolean; prerelease: boolean; assets: Asset[] };
type Package = { name: string; version: string; filename: string; integrity: string };

function run(command: string[], cwd = root) {
  const result = Bun.spawnSync(command, { cwd, stdout: "pipe", stderr: "inherit" });
  if (result.exitCode !== 0) throw new Error(`${command.join(" ")} exited with ${result.exitCode}`);
  return result.stdout.toString();
}

async function github(path: string) {
  const token = process.env.GH_TOKEN;
  const response = await fetch(`https://api.github.com/repos/${upstream.repository}/${path}`, {
    headers: { Accept: "application/vnd.github+json", ...(token && { Authorization: `Bearer ${token}` }) },
  });
  if (!response.ok) throw new Error(`GitHub answered ${response.status} to ${path}`);
  return response.json();
}

/** The named release, or the newest one old enough for any problem with it to have come to light. */
async function findRelease(name?: string): Promise<Release> {
  if (name) return github(`releases/tags/${name}`);
  const before = Date.now() - upstream.settlingDays * 86_400_000;
  const releases = (await github("releases?per_page=30")) as Release[];
  const settled = releases
    .filter((release) => !release.draft && !release.prerelease)
    .sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at))
    .find((release) => Date.parse(release.published_at) < before);
  if (!settled) throw new Error(`No ${upstream.repository} release is ${upstream.settlingDays} days old yet`);
  return settled;
}

async function download(asset: Asset) {
  const path = join(downloads, asset.name);
  const digest = (bytes: Uint8Array) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
  if (!asset.digest) throw new Error(`GitHub recorded no digest for ${asset.name}`);
  const cached = await Bun.file(path).bytes().catch(() => undefined);
  if (cached && digest(cached) === asset.digest) return path;
  const response = await fetch(asset.browser_download_url);
  if (!response.ok) throw new Error(`Downloading ${asset.name} failed (HTTP ${response.status})`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  // GitHub records each asset's digest as it is uploaded. Nothing that differs from it is kept.
  if (digest(bytes) !== asset.digest) throw new Error(`${asset.name} does not match the digest GitHub recorded`);
  await Bun.write(path, bytes);
  return path;
}

/** Unpacks the executable, its presets and its license into a fresh directory. */
async function unpack(target: Target, archive: string) {
  const directory = await mkdtemp(join(tmpdir(), `fastfetch-${target.platform}-`));
  const windows = target.format === "zip";
  if (windows) {
    run(["unzip", "-q", "-o", archive, "fastfetch.exe", "lua55.dll", "LICENSE", "presets/*", "-d", directory]);
  } else {
    const members = ["usr/bin/fastfetch", "usr/share/fastfetch/presets", "usr/share/licenses/fastfetch/LICENSE"];
    run(["tar", "-xzf", archive, "-C", directory, ...members.map((member) => `${target.archive}/${member}`)]);
  }
  const at = (file: string) => join(directory, windows ? file : `${target.archive}/${file}`);
  return {
    binary: at(windows ? "fastfetch.exe" : "usr/bin/fastfetch"),
    presets: at(windows ? "presets" : "usr/share/fastfetch/presets"),
    license: at(windows ? "LICENSE" : "usr/share/licenses/fastfetch/LICENSE"),
    // The Windows executable loads Lua from the DLL next to it.
    libraries: windows ? [at("lua55.dll")] : [],
    directory,
  };
}

/** Fails unless the package directory holds everything its manifest says to publish. */
async function complete(directory: string, files: string[]) {
  for (const file of files) {
    if (!(await stat(join(directory, file)).catch(() => undefined))) {
      throw new Error(`${basename(directory)} is missing ${file}`);
    }
  }
}

/** The executable's format and the machine numbers in its header, one per slice of a universal file. */
async function machines(path: string): Promise<[string, number[]]> {
  const bytes = new Uint8Array(await Bun.file(path).arrayBuffer());
  const view = new DataView(bytes.buffer);
  if (bytes[0] === 0x7f && bytes[1] === 0x45 && bytes[2] === 0x4c && bytes[3] === 0x46) {
    // ELF header byte five records the byte order, which is big-endian on s390x.
    return ["elf", [view.getUint16(18, bytes[5] === 1)]];
  }
  if (view.getUint32(0) === 0xcafebabe || view.getUint32(0) === 0xcafebabf) {
    const slices = Array.from({ length: view.getUint32(4) }, (_, index) => view.getUint32(8 + index * 20));
    return ["macho", slices];
  }
  if (bytes[0] === 0x4d && bytes[1] === 0x5a) {
    return ["pe", [view.getUint16(view.getUint32(0x3c, true) + 4, true)]];
  }
  throw new Error(`${basename(path)} is not an executable`);
}

async function pack(directory: string): Promise<Package> {
  const [packed] = JSON.parse(
    run(["npm", "pack", "--json", "--ignore-scripts", "--pack-destination", dist], directory),
  );
  if (!packed) throw new Error(`npm pack wrote no archive for ${directory}`);
  return { name: packed.name, version: packed.version, filename: packed.filename, integrity: packed.integrity };
}

const release = await findRelease(tag);
const version = release.tag_name;
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`${version} is not a release version`);

await mkdir(downloads, { recursive: true });
for (const file of await readdir(dist)) {
  if (file.endsWith(".tgz") || file === "manifest.json") await rm(join(dist, file));
}

// The napi-rs CLI writes one package directory per target, with the os, cpu and libc it selects by.
const staging = await mkdtemp(join(dist, "npm-"));
try {
  run([join(root, "node_modules/.bin/napi"), "create-npm-dirs", "--npm-dir", staging]);
  const created = (await readdir(staging)).sort();
  const expected = targets.map((target) => target.platform).sort();
  if (created.join() !== expected.join()) {
    throw new Error(`The napi-rs CLI created ${created.join(", ") || "no directories"}`);
  }

  // Both macOS packages come from one universal archive, so each archive is fetched once.
  const archives: Record<string, Promise<string>> = {};
  const packages: Package[] = [];
  for (const target of targets) {
    const assetName = `${target.archive}.${target.format}`;
    const asset = release.assets.find((asset) => asset.name === assetName);
    if (!asset) throw new Error(`Release ${version} has no ${assetName}`);

    const files = await unpack(target, await (archives[assetName] ??= download(asset)));
    const directory = join(staging, target.platform);
    try {
      const [format, found] = await machines(files.binary);
      const machine = machineCodes[format]?.[cpu(target.platform)];
      if (!machine || !found.includes(machine)) {
        throw new Error(`${assetName} holds no ${format} executable for ${cpu(target.platform)}`);
      }

      const generated = JSON.parse(await readFile(join(directory, "package.json"), "utf8"));
      await rm(join(directory, "README.md"));
      await chmod(files.binary, 0o755);
      await cp(files.binary, join(directory, basename(files.binary)));
      for (const library of files.libraries) await cp(library, join(directory, basename(library)));
      await cp(files.presets, join(directory, "presets"), { recursive: true });
      await cp(files.license, join(directory, "LICENSE"));
      await cp(join(root, "licenses"), join(directory, "licenses"), {
        recursive: true,
        filter: (path) => basename(path) !== "README.md",
      });
      const contents = [basename(files.binary), ...files.libraries.map((library) => basename(library))];
      await complete(directory, [...contents, "presets", "licenses"]);
      await Bun.write(
        join(directory, "package.json"),
        `${JSON.stringify(
          {
            name: generated.name,
            version,
            description: `The ${target.triple} build of fastfetch ${version}`,
            license: metadata.license,
            repository: metadata.repository,
            os: generated.os,
            cpu: generated.cpu,
            ...(generated.libc && { libc: generated.libc }),
            files: [...contents, "presets", "licenses"],
          },
          null,
          2,
        )}\n`,
      );
      const repository = `https://github.com/${upstream.repository}`;
      await Bun.write(
        join(directory, "README.md"),
        `# \`${generated.name}\`\n\nThis package holds the fastfetch ${version} executable for ${
          target.triple
        }, taken unchanged from [fastfetch's ${version} release](${repository}/releases/tag/${version}). \`[${packageName()}]\`(https://www.npmjs.com/package/${packageName()}) installs it and runs it.\n`,
      );
      packages.push(await pack(directory));
    } finally {
      await rm(files.directory, { recursive: true, force: true });
    }
  }

  const main = join(staging, "main");
  await mkdir(join(main, "bin"), { recursive: true });
  await cp(join(root, "bin/fastfetch.js"), join(main, "bin/fastfetch.js"));
  for (const file of ["README.md", "LICENSE"]) await cp(join(root, file), join(main, file));
  await complete(main, ["bin"]);
  await Bun.write(
    join(main, "package.json"),
    `${JSON.stringify(
      {
        name: metadata.name,
        version,
        description: metadata.description,
        keywords: metadata.keywords,
        license: metadata.license,
        homepage: metadata.homepage,
        repository: metadata.repository,
        bin: metadata.bin,
        files: ["bin"],
        optionalDependencies: Object.fromEntries(packages.map((pkg) => [pkg.name, version])),
      },
      null,
      2,
    )}\n`,
  );
  packages.push(await pack(main));

  await Bun.write(
    join(dist, "manifest.json"),
    `${JSON.stringify(
      { repository: upstream.repository, tag: version, publishedAt: release.published_at, packages },
      null,
      2,
    )}\n`,
  );
  console.log(`fastfetch ${version}: ${packages.length} packages in ${relative(root, dist)}`);
} finally {
  await rm(staging, { recursive: true, force: true });
}
