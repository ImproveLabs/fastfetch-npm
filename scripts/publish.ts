import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { basename, resolve } from "node:path";

const [directory = "dist"] = Bun.argv.slice(2);
if (!process.env.NODE_AUTH_TOKEN) {
  console.log("NPM_TOKEN is not set on this repository, so nothing was published.");
  process.exit(0);
}

type Package = { name: string; version: string; filename: string; integrity: string };
const manifest = JSON.parse(await readFile(resolve(directory, "manifest.json"), "utf8"));
const packages: Package[] = manifest.packages;

/** The integrity npm records for a published version, or nothing when that version is not there. */
function integrityOnNpm(pkg: Package) {
  const result = Bun.spawnSync(["npm", "view", `${pkg.name}@${pkg.version}`, "dist.integrity", "--json"], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const integrity = result.stdout.toString().trim();
  if (result.exitCode === 0 && integrity) return JSON.parse(integrity);
  if (result.exitCode !== 0 && !result.stderr.toString().includes("E404")) {
    throw new Error(result.stderr.toString().trim());
  }
  return undefined;
}

// The manifest lists the platform packages first, so each exists by the time the main package does.
for (const pkg of packages) {
  const path = resolve(directory, pkg.filename);
  const packed = "sha512-" + createHash("sha512").update(await readFile(path)).digest("base64");
  if (packed !== pkg.integrity) throw new Error(`${basename(path)} changed since it was packed`);
  const published = integrityOnNpm(pkg);
  if (published) {
    if (published !== pkg.integrity) {
      throw new Error(`${pkg.name}@${pkg.version} is already published with other contents`);
    }
    console.log(`${pkg.name}@${pkg.version} is already published`);
    continue;
  }
  console.log(`Publishing ${pkg.name}@${pkg.version}`);
  const result = Bun.spawnSync(
    ["npm", "publish", path, "--access", "public", "--provenance", "--ignore-scripts"],
    { stdout: "inherit", stderr: "inherit" },
  );
  if (result.exitCode !== 0) throw new Error(`npm publish failed for ${pkg.name}@${pkg.version}`);
}
