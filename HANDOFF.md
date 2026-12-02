# jlearning: handoff for Claude
Chrome/Edge extension that restyles and speeds up itslearning. Repo: jxfriis/jlearning, site https://jlearning.pages.dev. README covers the design and files.

## Commands
Load unpacked; reload the card after edits. Checks before a release, from this folder:
`node tools/e2e-core.js`, `node tools/e2e-downloads.js` (needs openssl from Git), `node tools/zip-test.js out.zip`. The e2e checks use Edge.
`node tools/generate.js vXXXX` rebuilds `generated/` after an itslearning update.

## State
- `main` is a2138e9 (0.12.5), same as origin's last fetched state.
- Branch `backup/foer-reset-2026-12-02` has 0.13.0 work, local only: reworked downloads in content.js (several jobs, cancelling, six files at a time), background.js aborts a fetch when its port closes, theme.css styling, new tools/e2e-downloads.js.
- `node --check` passes for background.js, content.js and tools/e2e-downloads.js. The e2e checks were NOT run.

## Next
1. Run the checks and try downloads on itslearning.
2. If good and the owner agrees: merge to main, push, release 0.13.0.

## After the PC reset
- Packed 2026-12-02 without rebuildable folders (node_modules, target, .next and similar).
- Reinstall the tools named above and sign in again. No logins are stored in this handoff.
- Do not push, deploy or release without the owner's OK.
- Owner's UI taste (earlier sessions): tactile raised surfaces, springy motion, clear feedback, light and dark themes, but fast.
