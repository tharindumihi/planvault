// The app version shown in the footer. The value is compiled in at
// build time from package.json ("version") via the __PLANVAULT_VERSION__
// define in vendor/space-sdk/build.ts - to bump the version for a
// release, change "version" in package.json and rebuild. Do not edit
// the version string here.
//
// The typeof guard is load-bearing, not decorative: if a bundle is ever
// produced without the define (as happened when a stale installed copy
// of the build helper ran), the identifier is simply absent - reading
// it unguarded throws a ReferenceError that blanks the whole app. Fall
// back to the version package.json carried when this guard was written
// so the footer still shows the right version in that degraded case;
// keep the fallback in step with package.json on releases.
export const APP_VERSION =
  typeof __PLANVAULT_VERSION__ !== "undefined"
    ? __PLANVAULT_VERSION__
    : "0.1.0";
