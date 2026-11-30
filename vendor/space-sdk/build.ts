// Canonical client bundler for the standalone app.
//
// Invoked from the app's `client/build.mjs` shim, which imports this
// file by relative path:
//
//   import { buildClient } from "../vendor/space-sdk/build.ts";
//   await buildClient();
//
// (Not via the "@hatch/space-sdk/build" specifier: node_modules holds an
// install-time copy of this package, which goes stale between installs.)
//
// Bundles `client/index.html` to `client/dist/` as a production-mode React
// bundle (minified, NODE_ENV=production, Tailwind via bun-plugin-tailwind).
// Asset naming keeps imported assets under `assets/` next to the entry.
import { readFile, rm } from "node:fs/promises";
import { basename, join } from "node:path";
import type { BunPlugin } from "bun";
import tailwindPlugin from "bun-plugin-tailwind";

export interface BuildClientOptions {}

// Resolve every "@hatch/space-sdk" import in the client bundle (the
// runtime client and the build-time fields macro alike) to THIS
// vendored directory - the same copy that provided the build helper -
// never to the node_modules copy. The installed copy is only refreshed
// by `bun install`, so bundling through it can silently pair new app
// code with an old SDK (the stale-helper trap that once shipped a
// bundle referencing a define the helper never set). The mapping
// mirrors this package's "exports": "." -> index.ts, "./client" ->
// client.ts, "./fields" -> fields.ts, "./build" -> build.ts.
const sdkDir = import.meta.dir;
const vendoredSdkPlugin: BunPlugin = {
  name: "vendored-space-sdk",
  setup(build) {
    build.onResolve({ filter: /^@hatch\/space-sdk(\/.*)?$/ }, (args) => {
      const sub = args.path.slice("@hatch/space-sdk".length).replace(/^\//, "");
      return { path: join(sdkDir, sub === "" ? "index.ts" : `${sub}.ts`) };
    });
  },
};

const ENTRY = "./client/index.html";
const OUTDIR = "./client/dist";

export async function buildClient(_options: BuildClientOptions = {}): Promise<void> {
  if (typeof Bun === "undefined" || typeof Bun.build !== "function") {
    throw new Error("buildClient() must run under Bun");
  }
  await rm(OUTDIR, { force: true, recursive: true });
  // The app's platformVersion (from space.json) is compiled in for parity
  // with the hosted build; the standalone client does not depend on it.
  const platformVersion = await readFile("./space.json", "utf8")
    .then((text) => JSON.parse(text).platformVersion as unknown)
    .catch(() => undefined);
  // The app version comes from package.json ("version") - the single
  // place a release bumps - and is compiled into the client bundle as
  // __PLANVAULT_VERSION__ for the footer.
  const appVersion = await readFile("./package.json", "utf8")
    .then((text) => JSON.parse(text).version as unknown)
    .catch(() => undefined);
  const result = await Bun.build({
    entrypoints: [ENTRY],
    outdir: OUTDIR,
    minify: true,
    define: {
      "process.env.NODE_ENV": JSON.stringify("production"),
      __HATCH_SPACE_PLATFORM_VERSION__: JSON.stringify(
        typeof platformVersion === "number" ? platformVersion : 0,
      ),
      __PLANVAULT_VERSION__: JSON.stringify(
        typeof appVersion === "string" ? appVersion : "0.0.0",
      ),
    },
    naming: {
      asset: "assets/[name]-[hash].[ext]",
      chunk: "assets/[name]-[hash].[ext]",
      entry: "[name].[ext]",
    },
    plugins: [tailwindPlugin, vendoredSdkPlugin],
  });
  if (!result.success) {
    for (const log of result.logs) {
      console.error(log);
    }
    throw new Error("buildClient() failed; see logged diagnostics");
  }
  // Bun writes imported assets to `naming.asset` (`assets/<name>-<hash>.<ext>`)
  // but emits the JS/CSS import URL as a bare `./<name>-<hash>.<ext>` - without
  // the `assets/` directory prefix. Re-prefix only the bare imported-asset
  // URLs to `./assets/...`. This is idempotent (`./assets/<f>` does not
  // contain `./<f>`) and never rewrites chunk refs.
  const assetFiles = result.outputs
    .filter((output) => output.kind === "asset")
    .map((output) => basename(output.path));
  for (const output of result.outputs) {
    if (!/\.(js|css|html)$/.test(output.path)) {
      continue;
    }
    let text = await output.text();
    let changed = false;
    for (const name of assetFiles) {
      const bare = `./${name}`;
      if (text.includes(bare)) {
        text = text.split(bare).join(`./assets/${name}`);
        changed = true;
      }
    }
    if (changed) {
      await Bun.write(output.path, text);
    }
  }
}
