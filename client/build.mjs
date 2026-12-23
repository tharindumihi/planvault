// Client bundle for the space.
//
// Bundling is owned by the SDK so every space produces an identical
// production-mode React bundle. See vendor/space-sdk/build.ts for the
// canonical Bun.build() configuration (entrypoint, outdir, NODE_ENV
// define, asset naming, tailwind plugin).
//
// The build helper is imported from the vendored source by relative
// path, NOT via the "@hatch/space-sdk/build" specifier: Bun installs
// the file: dependency as a copy under node_modules, and that copy is
// only refreshed by `bun install`. A build that reads the helper
// through node_modules silently uses whatever SDK version was current
// at the last install - which is how a bundle once shipped referencing
// the __PLANVAULT_VERSION__ define that the stale helper never set,
// blanking the app. The vendored source in this repo is always current.

import { copyFile, cp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { buildClient } from "../vendor/space-sdk/build.ts";

await buildClient();

// Favicon: the bundler treats the <link rel="icon" href="./favicon.svg">
// in index.html as a bundled asset and emits it hashed under assets/.
// Normalise that here so the built page references the stable
// /favicon.svg URL: copy the source SVG to the dist root (the standalone
// server serves it straight from client/dist), point the link at it, and
// drop the hashed copy.
await copyFile("./client/favicon.svg", "./client/dist/favicon.svg");
const distHtmlPath = "./client/dist/index.html";
const distHtml = await readFile(distHtmlPath, "utf8");
const bundledIcon = distHtml.match(/href="(\.\/assets\/favicon-[^"]+\.svg)"/);
if (bundledIcon) {
  await writeFile(
    distHtmlPath,
    distHtml.replace(bundledIcon[1], "/favicon.svg"),
  );
  const hashedName = bundledIcon[1].split("/").pop();
  await rm(`./client/dist/assets/${hashedName}`, { force: true });
}

// Bundled fonts (Inter, design system section 06: offline, no remote
// fonts). Copy client/fonts/ to dist/fonts/ when present; the folder
// is optional - without it the font stack falls back cleanly.
try {
  await cp("./client/fonts", "./client/dist/fonts", { recursive: true });
} catch (error) {
  if (error?.code !== "ENOENT") throw error;
}
