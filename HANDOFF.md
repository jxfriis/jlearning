# jlearning: handoff for Claude
Chrome/Edge extension that restyles and speeds up itslearning. Repo: jxfriis/jlearning, site https://jlearning.pages.dev. README covers the design and files.

## Commands
Load unpacked; reload the card after edits. Checks before a release, from this folder:
`node tools/e2e-core.js`, `node tools/e2e-downloads.js` (needs openssl from Git), `node tools/e2e-slides.js` (PowerPoint search; uses openssl or else Windows' own certificate tool), `node tools/zip-test.js out.zip`. The e2e checks use Edge.
`node tools/generate.js vXXXX` rebuilds `generated/` after an itslearning update.

## State
- 0.13.0 released 2026-12-08 from `main`: reworked downloads (several jobs, cancelling, six files at a time) and search in PowerPoints (`pptx.js`, `slideSearch` and the `reader === 'ppt'` block in content.js).
- All three e2e checks pass against stand-ins. Neither feature has been tried on the real itslearning yet.
- The e2e checks set their viewport over CDP, because headless Edge here opened at 500x320 and ignored `--window-size`.

## Next
1. Try downloads and PowerPoint search on itslearning. The slide menu was only seen in Microsoft's English viewer; with a Danish one, jumping falls back to stepping one slide at a time if the menu's rows look different.

## After the PC reset
- Packed 2026-12-02 without rebuildable folders (node_modules, target, .next and similar).
- Reinstall the tools named above and sign in again. No logins are stored in this handoff.
- Do not push, deploy or release without the owner's OK.
- Owner's UI taste (earlier sessions): tactile raised surfaces, springy motion, clear feedback, light and dark themes, but fast.
