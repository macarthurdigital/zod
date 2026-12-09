import { spawnSync } from "node:child_process";
import { constants } from "node:fs";
import { copyFile, cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { parseArgs } from "node:util";

function exportFiles(target) {
  if (typeof target === "string") {
    return target.startsWith("./") && !target.includes("*") ? [target.slice(2)] : [];
  }
  return Object.values(target ?? {}).flatMap(exportFiles);
}

async function packFork() {
  const {
    values: { name, version, repository, out },
  } = parseArgs({
    options: {
      name: { type: "string" },
      version: { type: "string" },
      repository: { type: "string" },
      out: { type: "string" },
    },
  });

  if (
    !/^@[a-z0-9][a-z0-9._-]*\/zod$/.test(name ?? "") ||
    !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version ?? "") ||
    !/^https:\/\/github\.com\/[a-z0-9-]+\/[a-z0-9_.-]+$/i.test(repository ?? "") ||
    !out
  ) {
    throw new Error(
      "Usage: node scripts/pack-fork.mjs --name @scope/zod --version x.y.z " +
        "--repository https://github.com/owner/zod --out <directory>",
    );
  }

  const packageDirectory = resolve(import.meta.dirname, "../packages/zod");
  const manifest = JSON.parse(await readFile(join(packageDirectory, "package.json"), "utf8"));
  if (
    manifest.name !== "zod" ||
    manifest.license !== "MIT" ||
    !manifest.exports?.["."]?.import ||
    !manifest.exports["."]?.require
  ) {
    throw new Error(`Expected the upstream Zod package at ${packageDirectory}`);
  }

  const upstreamVersion = manifest.version;
  const requiredFiles = new Set([
    "LICENSE",
    "README.md",
    "package.json",
    ...exportFiles(manifest.exports),
  ]);

  const outputDirectory = resolve(out);
  const temporary = await mkdtemp(join(tmpdir(), "zod-fork-pack-"));
  const stage = join(temporary, "package");

  try {
    const excluded = new Set([".git", ".npmrc", "node_modules"]);
    await cp(packageDirectory, stage, {
      recursive: true,
      filter: (entry) => !excluded.has(basename(entry)),
    });

    for (const field of ["scripts", "funding", "support", "llms", "llmsFull", "mcpServer"]) {
      delete manifest[field];
    }
    Object.assign(manifest, {
      name,
      version,
      description: "A fork of Zod, the TypeScript-first schema validation library.",
      repository: { type: "git", url: `git+${repository}.git` },
      homepage: repository,
      bugs: { url: `${repository}/issues` },
      publishConfig: { access: "public", registry: "https://registry.npmjs.org" },
    });
    await writeFile(join(stage, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
    await writeFile(
      join(stage, "README.md"),
      [
        `# ${name}`,
        "",
        `A fork of [Zod](https://github.com/colinhacks/zod/tree/v${upstreamVersion}) maintained at ${repository}.`,
        "",
        "```sh",
        `npm install ${name}`,
        "```",
        "",
        "```ts",
        `import { z } from "${name}"`,
        "",
        "const name = z.string().min(1)",
        'name.parse("Ada")',
        "```",
        "",
        `Use the same scope for subpaths such as \`${name}/mini\` and \`${name}/v4/core\`.`,
        "Libraries that declare a peer dependency on `zod` still resolve that package by its original name.",
        "",
        "See the [upstream documentation](https://zod.dev) for the validation API. Released under the [MIT License](./LICENSE).",
        "",
      ].join("\n"),
    );

    const windows = process.platform === "win32";
    const args = ["pack", "--json", "--ignore-scripts"];
    const result = spawnSync(
      windows ? (process.env.ComSpec ?? "cmd.exe") : "npm",
      windows ? ["/d", "/c", "npm.cmd", ...args] : args,
      {
        cwd: stage,
        encoding: "utf8",
        env: { ...process.env, npm_config_cache: join(temporary, "npm-cache") },
        maxBuffer: 8 * 1024 * 1024,
      },
    );
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(result.stderr.trim() || result.stdout.trim() || "npm pack failed");

    const [archive] = JSON.parse(result.stdout);
    if (archive?.name !== name || archive.version !== version || basename(archive.filename) !== archive.filename) {
      throw new Error("npm packed an unexpected package");
    }
    const files = new Set(archive.files.map((file) => file.path));
    const missing = [...requiredFiles].filter((file) => !files.has(file));
    if (missing.length > 0) {
      throw new Error(`Run the upstream build before packing. The archive is missing: ${missing.join(", ")}`);
    }

    await mkdir(outputDirectory, { recursive: true });
    const output = join(outputDirectory, archive.filename);
    await copyFile(join(stage, archive.filename), output, constants.COPYFILE_EXCL);
    process.stdout.write(`${output}\n`);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

packFork().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
