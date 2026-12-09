import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

const [artifact, packageName] = process.argv.slice(2);
if (!artifact || !/^@[a-z0-9][a-z0-9._-]*\/zod$/.test(packageName ?? "")) {
  throw new Error("Usage: node scripts/smoke-package.ts <tarball-or-registry-spec> <@scope/zod>");
}

const registrySpec = artifact === packageName || artifact.startsWith(`${packageName}@`);
const installSpec = registrySpec ? artifact : resolve(artifact);
const preinstalledTsc = process.env.ZOD_SMOKE_TYPESCRIPT;
const consumer = mkdtempSync(join(tmpdir(), "zod-fork-smoke-"));

// empty configs prove anonymous registry access
const userConfig = join(consumer, "user.npmrc");
const globalConfig = join(consumer, "global.npmrc");
const env = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !/^(npm_config_|node_auth_token$|npm_token$|node_options$)/i.test(key))
);
const commandOptions = { cwd: consumer, env, stdio: "inherit" };
const npmArgs = [
  "install",
  "--ignore-scripts",
  "--no-audit",
  "--no-fund",
  "--registry=https://registry.npmjs.org/",
  "--userconfig",
  userConfig,
  "--globalconfig",
  globalConfig,
  "--cache",
  join(consumer, "npm-cache"),
  "--",
  installSpec,
];
if (!preinstalledTsc) npmArgs.push("typescript@5.5.4");

const runtimeAssertions = `
const schema = z.object({ name: z.string(), count: z.number().int() });
assert.deepEqual(schema.parse({ name: "demo", count: 3 }), { name: "demo", count: 3 });
assert.equal(schema.safeParse({ name: "demo", count: "3" }).success, false);
assert.equal(mini.parse(mini.string(), "demo"), "demo");
assert.equal(typeof locales.en, "function");
assert.equal(typeof english, "function");
assert.equal(typeof core.$ZodType, "function");
`;

const typeAssertions = `
const schema = z.object({ name: z.string(), count: z.number().int() });
type Output = z.infer<typeof schema>;
const valid: Output = { name: "demo", count: 3 };
// @ts-expect-error count must be a number
const invalid: Output = { name: "demo", count: "3" };
`;

try {
  writeFileSync(userConfig, "");
  writeFileSync(globalConfig, "");
  writeFileSync(join(consumer, "package.json"), '{"private":true}\n');

  if (process.platform === "win32") {
    const npmCli = join(dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js");
    execFileSync(process.execPath, [npmCli, ...npmArgs], commandOptions);
  } else {
    execFileSync("npm", npmArgs, commandOptions);
  }

  const manifestPath = join(consumer, "node_modules", packageName, "package.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  if (manifest.name !== packageName || manifest.license !== "MIT") {
    throw new Error(`Unexpected package metadata in ${manifestPath}`);
  }
  readFileSync(join(dirname(manifestPath), "LICENSE"));

  writeFileSync(
    join(consumer, "runtime.mjs"),
    `
import assert from "node:assert/strict";
import { z } from "${packageName}";
import { z as mini } from "${packageName}/mini";
import * as locales from "${packageName}/locales";
import * as core from "${packageName}/v4/core";
import english from "${packageName}/v4/locales/en.js";
${runtimeAssertions}
for (const subpath of ["compile", "v3", "v4", "v4-mini", "v4/mini", "v4/locales"]) {
  await import("${packageName}/" + subpath);
}
`
  );

  writeFileSync(
    join(consumer, "runtime.cjs"),
    `
const assert = require("node:assert/strict");
const { z } = require("${packageName}");
const { z: mini } = require("${packageName}/mini");
const locales = require("${packageName}/locales");
const core = require("${packageName}/v4/core");
const english = require("${packageName}/v4/locales/en.cjs");
${runtimeAssertions}
for (const subpath of ["compile", "v3", "v4", "v4-mini", "v4/mini", "v4/locales"]) {
  require("${packageName}/" + subpath);
}
`
  );

  writeFileSync(join(consumer, "types.mts"), `import { z } from "${packageName}";\n${typeAssertions}`);
  writeFileSync(join(consumer, "types.cts"), `import { z } from "${packageName}";\n${typeAssertions}`);

  execFileSync(process.execPath, ["runtime.mjs"], commandOptions);
  execFileSync(process.execPath, ["runtime.cjs"], commandOptions);
  const tsc = preinstalledTsc
    ? resolve(preinstalledTsc)
    : join(consumer, "node_modules", "typescript", "lib", "tsc.js");
  execFileSync(
    process.execPath,
    [tsc, "--noEmit", "--strict", "--target", "ES2022", "--module", "NodeNext", "types.mts", "types.cts"],
    commandOptions
  );

  process.stdout.write(`Verified ${manifest.name}@${manifest.version} in ESM, CommonJS, and TypeScript.\n`);
} finally {
  rmSync(consumer, { recursive: true, force: true, maxRetries: 3 });
}
