#!/usr/bin/env node
// Runs the fastfetch that the platform package for this machine installed next to this package.
"use strict";

const { spawn } = require("node:child_process");
const { existsSync } = require("node:fs");
const path = require("node:path");

const { platform, arch } = process;
const { name } = require("../package.json");

/** Alpine and other musl systems keep the dynamic loader at one of these paths. */
function usesMusl() {
  return [
    "/lib/ld-musl-x86_64.so.1",
    "/lib64/ld-musl-x86_64.so.1",
    "/usr/lib/ld-musl-x86_64.so.1",
  ].some(existsSync);
}

/** Suffixes of the platform packages that can run here, the one to try first at the front. */
function suffixes() {
  if (platform === "linux" && arch === "x64") {
    return usesMusl()
      ? ["linux-x64-musl", "linux-x64-gnu"]
      : ["linux-x64-gnu", "linux-x64-musl"];
  }
  const abi =
    platform === "linux"
      ? arch === "arm"
        ? "-gnueabihf"
        : "-gnu"
      : platform === "win32"
        ? "-msvc"
        : "";
  return [`${platform}-${arch}${abi}`];
}

function run([suffix, ...others]) {
  let binary;
  try {
    const manifest = require.resolve(`${name}-${suffix}/package.json`);
    binary = path.join(path.dirname(manifest), platform === "win32" ? "fastfetch.exe" : "fastfetch");
  } catch (error) {
    if (error.code !== "MODULE_NOT_FOUND") throw error;
    if (!others.length) {
      console.error(`fastfetch: this install has no binary for ${platform}-${arch}. Reinstall ${name}.`);
      process.exit(1);
    }
    return run(others);
  }

  let replaced = false;
  const child = spawn(binary, process.argv.slice(2), { stdio: "inherit" });
  child.on("error", (error) => {
    // A build whose dynamic loader is missing fails with ENOENT, so the other C library's is tried.
    if (error.code === "ENOENT" && others.length) {
      replaced = true;
      return run(others);
    }
    console.error(`fastfetch: could not start ${binary}\n${error.message}`);
    process.exit(1);
  });
  child.on("close", (code, signal) => {
    if (replaced) return;
    // End the way fastfetch did, so the shell sees its exit status or the signal that ended it.
    if (signal) process.kill(process.pid, signal);
    else process.exit(code);
  });
}

run(suffixes());
