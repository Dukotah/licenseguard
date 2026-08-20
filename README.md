# LicenseGuard

**Paste your `package.json` or `requirements.txt` and instantly classify your famous dependencies' licenses offline — then click *Resolve online* to cover every dependency and the full transitive tree. GPL/AGPL landmines highlighted. No `npm install`, no CLI, no account.**

🔗 **Live demo:** https://dukotah.github.io/licenseguard/

Every existing license checker (`license-checker`, `legally`, `google/js-green-licenses`) is a CLI npm package you have to install and run. LicenseGuard is a paste-and-go browser tool. It runs 100% client-side — your manifest never leaves your machine — and answers the one question a solo dev or startup founder actually has before shipping a commercial product: **"Will any of my dependencies force me to open-source my code?"**

## Features

- **Paste anything.** Auto-detects `package.json`, `package-lock.json`, pip `requirements.txt`, `poetry.lock`, and `Pipfile.lock`.
- **Resolve online (opt-in).** Cache misses no longer dead-end. Click **Resolve online** to look up any package live from the public, CORS-enabled [npm](https://registry.npmjs.org) and [PyPI](https://pypi.org) JSON registries — zero dependencies, and only package *names* leave your browser (never your manifest contents). Cached packages stay fully offline.
- **Transitive tree walk.** For a plain `package.json`, online resolution walks the whole dependency tree breadth-first (deduped, depth/count capped) — because GPL/AGPL almost never sits in your direct deps, it hides three levels down. Each package is tagged **direct** vs **transitive**.
- **Six-tier risk model** seeded from the [SPDX License List](https://spdx.org/licenses/):
  - 🟢 **Permissive / public domain** (MIT, Apache-2.0, BSD, ISC, 0BSD, Unlicense) — safe for closed-source commercial use.
  - 🟡 **Weak copyleft** (LGPL, MPL-2.0, EPL) — usable commercially with conditions.
  - 🔴 **Strong copyleft** (GPL-2.0/3.0) — may force you to open-source your own code.
  - 🔴 **Network copyleft** (AGPL) — triggers even for hosted SaaS, not just distribution.
  - 🔴 **Proprietary / source-available** (BUSL, SSPL, Elastic, Commons Clause, CC-NC) — non-free.
  - ⚪ **Unknown / unlicensed** — flagged separately so nothing slips through.
- **Plain-English explanations** for each tier — what "commercial use" actually means for you.
- **SPDX expression aware.** `MIT OR GPL-2.0` picks the safest option you may choose; `MIT AND GPL-3.0` takes the riskiest obligation you must satisfy. Handles `WITH` exceptions and `+` (or-later).
- **Per-license detail** in the plain-English style of TLDRLegal — each tier shows what you **Can** do, what you **Must** do, and the **Limits** (plus patent-grant and disclose-source at a glance), so you can answer "can I modify?" / "must I disclose source?" without leaving the page.
- **Policy allow/deny.** Encode your company's real rules — presets like *Ban all copyleft*, *Self-host (AGPL OK)*, *Ban GPL only*, or list specific licenses/tiers. Denied packages force a High-risk verdict; allowed ones are cleared. The entry-level version of FOSSA/Snyk's Approve/Deny engine.
- **pip lookups** resolve package names against a bundled offline cache of PyPI license metadata for common libraries, and any miss resolves live from PyPI. `poetry.lock` / `Pipfile.lock` give Python the same accurate lockfile path npm has.
- **Data provenance & staleness.** The bundled database carries a visible *"data current as of"* date, and packages that have relicensed before (mapbox-gl, Elasticsearch, Redis, Terraform, HashiCorp tools, Sentry, …) show a *"verify live"* nudge when answered from cache.
- **Export** as CSV, JSON, or Markdown — plus machine-readable **SBOMs (SPDX 2.3 and CycloneDX 1.5)** and a generated **NOTICE / attribution** bundle. Drop it into a pipeline or hand it to a lawyer.
- **Zero dependencies, zero build step, offline-by-default.** One static HTML file plus pure ES modules. Nothing is tracked; live registry calls happen only when you click Resolve online.

## How it works

1. **Parse** — your manifest is read entirely in the browser; package names, versions, and any inline license fields are extracted.
2. **Resolve** — a lockfile (`package-lock.json` / `poetry.lock` / `Pipfile.lock`) pins the exact package set; a plain `package.json` or `requirements.txt` carries no license fields, so each name is first matched against a bundled offline cache (npm + PyPI). Anything not cached is flagged *unresolved*, never assumed safe. Click **Resolve online** to look the rest up live from the public npm/PyPI registries — and for a `package.json`, walk the full transitive tree.
3. **Classify** — each license string (including SPDX expressions and dual-license `AND`/`OR`/`WITH`) is matched against the license database, apply any policy allow/deny, and bucketed into a risk tier.
4. **Report** — a verdict banner (Clear / Review needed / High risk), a per-tier breakdown with per-license Can/Must/Limits detail, and exports: CSV, JSON, Markdown, SPDX + CycloneDX SBOMs, and a NOTICE/attribution bundle.

> LicenseGuard is a fast first-pass sanity check, not legal advice. A plain `package.json` is resolved from a bundled cache of common packages; paste a `package-lock.json` for the most accurate and complete result (it carries every dependency's exact license, including packages outside the cache).

## Project layout

```
index.html          complete tool UI (index.html + src/app.js touch the DOM)
src/parse.js        manifest parsers (package.json / lock / requirements.txt / poetry.lock / Pipfile.lock)
src/classify.js     license resolution + SPDX-expression risk classification + policy engine
src/resolve.js      opt-in live npm/PyPI resolver + transitive tree walk (fetch injected)
src/report.js       CSV / JSON / Markdown / SPDX / CycloneDX / NOTICE export + grouping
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

## Changelog

### 2.0.0 — Resolve online, transitive tree, SBOMs & policy

The v1 promise ("see *every* dependency's license") only really held for the ~130 famous packages in the bundled cache; everything else dead-ended at *unresolved*. v2 closes that gap and widens the lead:

- **Opt-in live registry resolver** (`src/resolve.js`) — resolves any package live from the public, CORS-enabled npm (`registry.npmjs.org/<pkg>/latest`) and PyPI (`pypi.org/pypi/<pkg>/json`) JSON APIs. Zero dependencies; `fetch` is injected so it is fully unit-tested under Node without network. Offline-by-default preserved: nothing hits the network until you click **Resolve online**.
- **Transitive tree walk** — for a plain `package.json`, resolution reads each package's own dependencies and recurses breadth-first (deduped, depth/count capped, progress shown). Results are tagged **direct** vs **transitive** — the tier where copyleft actually hides.
- **pip parity** — `poetry.lock` and `Pipfile.lock` are now parsed, and every PyPI miss can resolve live, so Python is no longer stuck on the cache.
- **SBOM & attribution exports** — SPDX 2.3 (tag-value) and CycloneDX 1.5 (JSON), plus a generated NOTICE/attribution bundle, alongside the existing CSV/JSON/Markdown.
- **Policy allow/deny** — presets and free-form license/tier lists that recolor the verdict (deny → blocked; allow → cleared).
- **Per-license Can/Must/Limits detail** (TLDRLegal-style) rendered inline per tier.
- **Provenance & staleness** — a visible *"data current as of"* stamp plus a *verify-live* nudge on packages known to have relicensed.
- **Honesty pass** — tagline and copy now match behavior (famous deps offline; Resolve online for the rest and the full tree); the SPDX count claim reflects the real bundled database size.

All logic stays in pure ES modules under `src/`; only `index.html` + `src/app.js` touch the DOM. 160 `node --test` assertions, all green.

## License

MIT © 2026 Dukotah
