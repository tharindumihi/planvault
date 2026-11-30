// The app version shown in the footer. The value is compiled in at
// build time from package.json ("version") via the __PLANVAULT_VERSION__
// define in vendor/space-sdk/build.ts - to bump the version for a
// release, change "version" in package.json and rebuild. Do not edit
// the version string here.
export const APP_VERSION = __PLANVAULT_VERSION__;
