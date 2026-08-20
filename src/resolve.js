// resolve.js — OPT-IN live registry resolution. Pure ES module: no DOM, no
// hard dependency on a global fetch. The caller passes a `fetch` implementation
// (the browser's window.fetch in the app, a stub in tests), so this file is
// fully testable under node without network access.
//
// Two jobs:
//   1. resolveOne(entry, { fetch }) — resolve a single unresolved dependency's
//      license live from the public npm or PyPI JSON API.
//   2. resolveTree(entries, opts)   — for npm package.json input, walk the
//      transitive dependency tree breadth-first (deduped, depth/count capped),
//      resolving each package's license live and tagging direct vs transitive.
//
// Both registries are public and CORS-enabled:
//   npm : https://registry.npmjs.org/<pkg>/latest    → .license / .licenses
//   PyPI: https://pypi.org/pypi/<pkg>/json            → info.license + classifiers

import { classifyLicense } from './classify.js';
import { TIERS } from '../data/licenses.js';

const NPM_BASE = 'https://registry.npmjs.org/';
const PYPI_BASE = 'https://pypi.org/pypi/';

/** Default caps to keep a transitive walk from fanning out forever. */
export const DEFAULT_TREE_OPTS = {
  maxDepth: 4,
  maxPackages: 400,
  includeDev: false,
};

/** Encode an npm package name for a registry URL (scoped names keep the /). */
function npmUrl(name) {
  // registry.npmjs.org wants the scope slash unencoded but the name encoded.
  if (name.startsWith('@')) {
    const slash = name.indexOf('/');
    if (slash !== -1) {
      const scope = name.slice(0, slash);
      const rest = name.slice(slash + 1);
      return NPM_BASE + scope + '/' + encodeURIComponent(rest) + '/latest';
    }
  }
  return NPM_BASE + encodeURIComponent(name) + '/latest';
}

function pypiUrl(name) {
  return PYPI_BASE + encodeURIComponent(name) + '/json';
}

/**
 * Pull an SPDX-ish license string out of an npm registry `latest` document.
 * Handles the modern `license` string/object and the legacy `licenses` array.
 */
export function extractNpmLicense(doc) {
  if (!doc || typeof doc !== 'object') return '';
  const lic = doc.license;
  if (typeof lic === 'string') return lic.trim();
  if (lic && typeof lic === 'object' && typeof lic.type === 'string') return lic.type.trim();
  const arr = doc.licenses;
  if (Array.isArray(arr) && arr.length) {
    const ids = arr
      .map((l) => (typeof l === 'string' ? l : l && typeof l === 'object' ? l.type : ''))
      .filter(Boolean);
    if (ids.length === 1) return String(ids[0]).trim();
    if (ids.length > 1) return '(' + ids.join(' OR ') + ')';
  }
  return '';
}

/**
 * Pull a license string out of a PyPI project JSON document. Prefer the explicit
 * `info.license` field; otherwise derive from the "License :: ..." classifiers.
 */
export function extractPypiLicense(doc) {
  const info = doc?.info;
  if (!info || typeof info !== 'object') return '';
  const explicit = typeof info.license === 'string' ? info.license.trim() : '';
  // A short, clean license string is trustworthy; long blobs (full license text
  // pasted into the field) are not — prefer classifiers in that case.
  if (explicit && explicit.length <= 60 && !/\n/.test(explicit)) {
    return explicit;
  }
  const classifiers = Array.isArray(info.classifiers) ? info.classifiers : [];
  const fromClassifier = licenseFromClassifiers(classifiers);
  if (fromClassifier) return fromClassifier;
  return explicit; // fall back to whatever explicit string we had
}

/** Map PyPI trove "License :: ..." classifiers to an SPDX id. */
export function licenseFromClassifiers(classifiers) {
  const map = [
    [/MIT License/i, 'MIT'],
    [/Apache Software License/i, 'Apache-2.0'],
    [/BSD License/i, 'BSD-3-Clause'],
    [/ISC License/i, 'ISC'],
    [/Mozilla Public License 2\.0/i, 'MPL-2.0'],
    [/GNU Affero General Public License v3/i, 'AGPL-3.0-only'],
    [/GNU Lesser General Public License v3/i, 'LGPL-3.0-only'],
    [/GNU Lesser General Public License v2/i, 'LGPL-2.1-only'],
    [/GNU General Public License v3/i, 'GPL-3.0-only'],
    [/GNU General Public License v2/i, 'GPL-2.0-only'],
    [/Python Software Foundation License/i, 'PSF-2.0'],
    [/The Unlicense/i, 'Unlicense'],
    [/zlib/i, 'Zlib'],
    [/Boost Software License/i, 'BSL-1.0'],
  ];
  for (const c of classifiers) {
    if (typeof c !== 'string' || !/^License ::/.test(c)) continue;
    for (const [re, id] of map) {
      if (re.test(c)) return id;
    }
  }
  return '';
}

async function fetchJson(fetchImpl, url) {
  const res = await fetchImpl(url, { headers: { accept: 'application/json' } });
  if (!res || !res.ok) {
    const status = res ? res.status : 'no-response';
    throw new Error('registry ' + status);
  }
  return res.json();
}

/**
 * Resolve a single entry's license live. Returns a NEW result object shaped like
 * resolveLicense's output, tagged resolvedFrom 'npm-live' / 'pypi-live', or
 * resolvedFrom 'live-error' with an `error` string on failure.
 */
export async function resolveOne(entry, { fetch: fetchImpl } = {}) {
  if (typeof fetchImpl !== 'function') {
    throw new Error('resolveOne requires a fetch implementation');
  }
  try {
    let licenseStr = '';
    let source = '';
    if (entry.ecosystem === 'pip') {
      const doc = await fetchJson(fetchImpl, pypiUrl(entry.name));
      licenseStr = extractPypiLicense(doc);
      source = 'pypi-live';
    } else {
      const doc = await fetchJson(fetchImpl, npmUrl(entry.name));
      licenseStr = extractNpmLicense(doc);
      source = 'npm-live';
    }
    const classification = classifyLicense(licenseStr);
    return {
      ...entry,
      license: classification.expression || licenseStr,
      resolvedFrom: licenseStr ? source : 'unresolved',
      tier: classification.tier,
      tierMeta: TIERS[classification.tier],
      staleRisk: false,
      classification,
    };
  } catch (e) {
    return {
      ...entry,
      license: entry.license || '',
      resolvedFrom: 'live-error',
      tier: entry.tier || 'unknown',
      tierMeta: TIERS[entry.tier || 'unknown'],
      error: e instanceof Error ? e.message : String(e),
      classification: entry.classification || classifyLicense(''),
    };
  }
}

/**
 * Fetch the raw npm `latest` doc for a package (used by the tree walker so it
 * can read BOTH the license and the package's own dependencies in one request).
 */
export async function fetchNpmDoc(name, fetchImpl) {
  return fetchJson(fetchImpl, npmUrl(name));
}

/**
 * Walk the npm transitive dependency tree breadth-first, resolving every
 * package's license live. Deduped by name, capped by depth and total count.
 *
 * @param {Array} rootEntries  direct deps (from parsePackageJson), each { name, version, group, ecosystem:'npm' }
 * @param {object} opts        { fetch, maxDepth, maxPackages, includeDev, onProgress }
 * @returns {Promise<Array>}   result objects, each tagged { direct:boolean, depth }
 */
export async function resolveTree(rootEntries, opts = {}) {
  const { fetch: fetchImpl } = opts;
  if (typeof fetchImpl !== 'function') {
    throw new Error('resolveTree requires a fetch implementation');
  }
  const maxDepth = opts.maxDepth ?? DEFAULT_TREE_OPTS.maxDepth;
  const maxPackages = opts.maxPackages ?? DEFAULT_TREE_OPTS.maxPackages;
  const includeDev = opts.includeDev ?? DEFAULT_TREE_OPTS.includeDev;
  const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;

  const results = [];
  const seen = new Set();
  const directNames = new Set(
    rootEntries.filter((e) => includeDev || e.group !== 'devDependencies').map((e) => e.name),
  );

  // Seed the queue with the direct deps we intend to resolve.
  let queue = rootEntries
    .filter((e) => includeDev || e.group !== 'devDependencies')
    .map((e) => ({ name: e.name, version: e.version || '', group: e.group, depth: 0 }));

  let processed = 0;
  let truncated = false;
  while (queue.length && seen.size < maxPackages) {
    const next = [];
    for (const node of queue) {
      if (seen.has(node.name)) continue;
      if (seen.size >= maxPackages) {
        truncated = true; // hit the cap with work still pending
        break;
      }
      seen.add(node.name);

      let doc = null;
      let error = null;
      try {
        doc = await fetchNpmDoc(node.name, fetchImpl);
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
      }
      processed++;
      if (onProgress) onProgress({ processed, discovered: seen.size, name: node.name });

      if (error) {
        results.push({
          name: node.name,
          version: node.version,
          group: node.group,
          ecosystem: 'npm',
          license: '',
          resolvedFrom: 'live-error',
          tier: 'unknown',
          tierMeta: TIERS.unknown,
          direct: directNames.has(node.name),
          depth: node.depth,
          error,
          classification: classifyLicense(''),
        });
        continue;
      }

      const licenseStr = extractNpmLicense(doc);
      const version = doc.version || node.version || '';
      const classification = classifyLicense(licenseStr);
      results.push({
        name: node.name,
        version,
        group: node.group,
        ecosystem: 'npm',
        license: classification.expression || licenseStr,
        resolvedFrom: licenseStr ? 'npm-live' : 'unresolved',
        tier: classification.tier,
        tierMeta: TIERS[classification.tier],
        direct: directNames.has(node.name),
        depth: node.depth,
        staleRisk: false,
        classification,
      });

      // Enqueue this package's own runtime dependencies (never devDependencies of
      // a transitive package — those are not installed).
      if (node.depth < maxDepth && doc.dependencies && typeof doc.dependencies === 'object') {
        for (const depName of Object.keys(doc.dependencies)) {
          if (!seen.has(depName)) {
            next.push({ name: depName, version: '', group: 'transitive', depth: node.depth + 1 });
          }
        }
      }
    }
    queue = next;
  }
  // If a full next-level remained unvisited when we stopped, that's truncation too.
  if (queue.length > 0 && seen.size >= maxPackages) truncated = true;

  return {
    results,
    truncated,
    resolvedCount: results.length,
  };
}
