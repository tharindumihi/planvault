declare module "*.css";

// Injected at build time from package.json "version" (see the define in
// vendor/space-sdk/build.ts). Declared here so typecheck sees it.
declare const __PLANVAULT_VERSION__: string;
