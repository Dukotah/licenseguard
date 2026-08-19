# LicenseGuard

**Paste your `package.json` or `requirements.txt` and instantly see every dependency's license with commercial-use risk flags — GPL/AGPL landmines highlighted. No `npm install`, no CLI, no account.**

🔗 **Live demo:** https://dukotah.github.io/licenseguard/

Every existing license checker (`license-checker`, `legally`, `google/js-green-licenses`) is a CLI npm package you have to install and run. LicenseGuard is a paste-and-go browser tool. It runs 100% client-side — your manifest never leaves your machine — and answers the one question a solo dev or startup founder actually has before shipping a commercial product: **"Will any of my dependencies force me to open-source my code?"**

## Features

- **Paste anything.** Auto-detects `package.json`, `package-lock.json`, or pip `requirements.txt`.
- **Three-tier risk model** seeded from the [SPDX License List](https://spdx.org/licenses/):
  - 🟢 **Permissive / public domain** (MIT, Apache-2.0, BSD, ISC, 0BSD, Unlicense) — safe for closed-source commercial use.
  - 🟡 **Weak copyleft** (LGPL, MPL-2.0, EPL) — usable commercially with conditions.
  - 🔴 **Strong copyleft** (GPL-2.0/3.0) — may force you to open-source your own code.
  - 🔴 **Network copyleft** (AGPL) — triggers even for hosted SaaS, not just distribution.
  - 🔴 **Proprietary / source-available** (BUSL, SSPL, Elastic, Commons Clause, CC-NC) — non-free.
  - ⚪ **Unknown / unlicensed** — flagged separately so nothing slips through.
- **Plain-English explanations** for each tier — what "commercial use" actually means for you.
- **SPDX expression aware.** `MIT OR GPL-2.0` picks the safest option you may choose; `MIT AND GPL-3.0` takes the riskiest obligation you must satisfy. Handles `WITH` exceptions and `+` (or-later).
- **pip lookups** resolve package names against a bundled offline cache of PyPI license metadata for the most common libraries (Django, FastAPI, numpy, the GPL/LGPL database drivers, and more).
- **Export** the full report as CSV, JSON, or Markdown — drop it into a PR or hand it to a lawyer.
- **Zero dependencies, zero build step, zero tracking.** One static HTML file plus pure ES modules.

## How it works

1. **Parse** — your manifest is read entirely in the browser; package names, versions, and any inline license fields are extracted.
2. **Resolve** — a `package-lock.json` carries the real license per package, so we use it directly; a plain `package.json` and pip `requirements.txt` carry no license fields, so each package name is resolved against a bundled offline license cache (npm registry + PyPI). Packages not in the cache are flagged as unresolved, never assumed safe.
3. **Classify** — each license string (including SPDX expressions) is matched against the license database and bucketed into a risk tier.
4. **Report** — you get a verdict banner (Clear / Review needed / High risk) plus a per-tier breakdown and export buttons.

> LicenseGuard is a fast first-pass sanity check, not legal advice. A plain `package.json` is resolved from a bundled cache of common packages; paste a `package-lock.json` for the most accurate and complete result (it carries every dependency's exact license, including packages outside the cache).

## Project layout

```
index.html          complete tool UI (only file that touches the DOM)
src/parse.js        manifest parsers (package.json / lock / requirements.txt)
src/classify.js     license resolution + SPDX-expression risk classification
src/report.js       CSV / JSON / Markdown export + grouping
data/licenses.js    SPDX license database + tier definitions
data/pypi.js        offline PyPI license cache for pip lookups
data/examples.js    ready-to-paste example manifests
test/*.test.mjs     node:test suites
```

All core logic lives in `src/` as pure ES modules with no browser globals, so it imports and runs under Node for testing.

## Run tests locally

```bash
node --test
```

## License

MIT © 2026 Dukotah
