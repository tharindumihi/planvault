declare module "*.css";

// Injected at build time from package.json "version" (see the define in
// vendor/space-sdk/build.ts). Declared here so typecheck sees it. The
// read in client/src/version.ts guards with typeof, so a bundle built
// without the define falls back instead of throwing at runtime.
declare const __PLANVAULT_VERSION__: string;
