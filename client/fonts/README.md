# Bundled fonts

PlanVault uses Inter, bundled offline (no remote fonts), per the POS
design system typography rules.

Place `InterVariable.woff2` in this folder. The build copies this
folder to `dist/fonts/` and `client/index.html` loads the font from
`/fonts/InterVariable.woff2`. Without the file the app still builds
and runs - the font stack falls back to a locally installed Inter,
then system fonts.

Inter is open source under the SIL Open Font License 1.1
(https://rsms.me/inter/).
