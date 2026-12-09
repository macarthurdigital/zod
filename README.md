# Zod fork

This is the [Macarthur Digital fork of Zod](https://github.com/macarthurdigital/zod), a TypeScript-first schema validation library. The first fork release is based on [Zod v4.6.7](https://github.com/colinhacks/zod/releases/tag/v4.6.7) at `b500a2ee95134f81d74da7911d7378dd2853d042`.

Install the scoped package using the npm username that owns the release.

```sh
npm install @your-npm-username/zod
```

```ts
import { z } from "@your-npm-username/zod"

const Name = z.string().min(1)
Name.parse("Ada")
```

Use the same scope for subpaths such as `/mini` and `/v4/core`. Third-party libraries that declare a peer dependency on `zod` still resolve that package by its original name.

## Build and release

The [Build or publish fork package workflow](.github/workflows/publish.yml) uses Node 24 and Nub 0.8.3. Run it from `fork` with the npm scope and release version. Leave **Publish the verified artifact to npm** unchecked to build, test, and download the `npm-package` artifact.

For the first release, publish the downloaded `.tgz` using `npm publish path/to/package.tgz --access public`, then run `node scripts/smoke-package.ts @your-npm-username/zod@4.6.7 @your-npm-username/zod` to verify a public install.

When a later version is ready, configure [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) for GitHub owner `macarthurdigital`, repository `zod`, and workflow `publish.yml`. Allow direct publishing, then run the workflow with publish checked within two days. Tag each published fork release as `fork-v<version>` and record the upstream source tag or commit in the release notes.

For the API, see the [upstream documentation](https://zod.dev). The fork includes the original [MIT license](./LICENSE).
