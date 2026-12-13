import { spawnSync } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// Installs the main package into a fresh project on this machine and runs fastfetch from there.
// It needs only Node, so it also runs in a plain Alpine container.
//   packed <dist directory> <platform>    from the archives a pack run wrote, before publishing
//   published <version> <platform>        from npm, after publishing
const [mode, argument, platform] = process.argv.slice(2);
if ((mode !== "packed" && mode !== "published") || !argument || !platform) {
  throw new Error(
    "Usage: node scripts/smoke.ts packed <dist directory> <platform> | published <version> <platform>",
  );
}

type Package = { name: string; filename: string };
const main: string = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")).name;
const expected = `${main}-${platform}`;
const leaf = (name: string) => name.slice(name.indexOf("/") + 1);
const project = await mkdtemp(join(tmpdir(), "fastfetch-smoke-"));

/** Runs a command in the project and returns its exit status and, unless `log` is set, its output. */
function command(args: string[], log = false) {
  const [program, ...rest] = args;
  if (!program) throw new Error("No command to run");
  const result = spawnSync(program, rest, {
    cwd: project,
    // npm and fastfetch are .cmd files on Windows, which only a shell can start.
    shell: process.platform === "win32",
    stdio: ["ignore", log ? "inherit" : "pipe", "inherit"],
  });
  return { status: result.status, output: log ? "" : String(result.stdout) };
}

function npm(args: string[]) {
  const result = command(["npm", ...args]);
  if (result.status !== 0) throw new Error(`npm ${args.join(" ")} exited with ${result.status}`);
  return result.output;
}

try {
  let version: string;
  if (mode === "packed") {
    const manifest = JSON.parse(await readFile(resolve(argument, "manifest.json"), "utf8"));
    const packages: Package[] = manifest.packages;
    const archive = packages.find((pkg) => pkg.name === main);
    if (!archive || !packages.some((pkg) => pkg.name === expected)) {
      throw new Error(`${argument} holds no ${main} or ${expected} archive`);
    }
    version = manifest.tag;
    const local = (pkg: Package) => `file:${resolve(argument, pkg.filename)}`;
    await writeFile(
      join(project, "package.json"),
      JSON.stringify(
        {
          name: "fastfetch-smoke",
          private: true,
          dependencies: { [main]: local(archive) },
          // No platform package is on npm before a release, so each one npm may select comes from its
          // archive.
          overrides: Object.fromEntries(
            packages.filter((pkg) => pkg.name !== main).map((pkg) => [pkg.name, local(pkg)]),
          ),
        },
        null,
        2,
      ),
    );
    npm(["install", "--ignore-scripts", "--no-audit", "--no-fund"]);
  } else {
    version = argument;
    if (command(["npm", "view", `${main}@${version}`, "version"]).status !== 0) {
      console.log(`${main}@${version} is not on npm, so there is nothing to run.`);
      process.exit(0);
    }
    await writeFile(
      join(project, "package.json"),
      JSON.stringify({ name: "fastfetch-smoke", private: true }),
    );
    npm(["install", "--no-audit", "--no-fund", `${main}@${version}`]);
  }

  // npm keeps the platform packages whose os and cpu match this machine and skips the rest, so every
  // one it installed must share them with the package this run expects.
  const scope = join(project, "node_modules", main.slice(0, main.indexOf("/")));
  const installed = await readdir(scope);
  if (!installed.includes(leaf(expected))) {
    throw new Error(`npm did not install ${expected} on ${process.platform} ${process.arch}`);
  }
  const settings = async (name: string) =>
    JSON.parse(await readFile(join(scope, name, "package.json"), "utf8"));
  const { os, cpu } = await settings(leaf(expected));
  for (const name of installed) {
    if (name === leaf(main)) continue;
    const { os: otherOs, cpu: otherCpu } = await settings(name);
    if (otherOs?.[0] !== os[0] || otherCpu?.[0] !== cpu[0]) {
      throw new Error(`npm installed ${name}, which is for ${otherOs} ${otherCpu}, here`);
    }
  }

  const fastfetch = join("node_modules", ".bin", "fastfetch");
  const reported = command([fastfetch, "--version"]);
  if (reported.status !== 0 || !reported.output.startsWith(`fastfetch ${version} `)) {
    throw new Error(`fastfetch reports "${reported.output.trim()}" instead of ${version}`);
  }
  // The preset comes from the presets directory next to the executable, as it does for users.
  const report = command([fastfetch, "-c", "ci.jsonc", "--stat", "false"], true);
  if (report.status !== 0) throw new Error(`fastfetch -c ci.jsonc exited with ${report.status}`);
  console.log(`${expected} ${version} installs and runs here`);
} finally {
  await rm(project, { recursive: true, force: true });
}
