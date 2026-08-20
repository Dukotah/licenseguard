// app.js — thin DOM glue. All logic lives in the pure modules it imports.
// Pasted manifest text is only ever inserted via textContent (never innerHTML),
// so there is no XSS surface from dependency names or license strings.

import { parseManifest } from './parse.js';
import { classifyAll, summarize, sortByRisk, makePolicy, applyPolicy } from './classify.js';
import {
  toCSV,
  toMarkdown,
  toJSONReport,
  toSPDX,
  toCycloneDX,
  toNotice,
  groupByTier,
  verdictHeadline,
} from './report.js';
import { resolveOne, resolveTree } from './resolve.js';
import { TIERS, TIER_ORDER, TIER_DETAIL, DATA_AS_OF, LICENSE_COUNT } from '../data/licenses.js';
import { EXAMPLES } from '../data/examples.js';

const $ = (id) => document.getElementById(id);

const state = {
  format: 'auto',
  lastEntries: [], // raw parsed entries (pre-classify), for online resolution
  lastFormat: 'unknown',
  lastResults: [],
  lastSummary: null,
  policy: null,
  resolving: false,
};

// ── Policy presets ───────────────────────────────────────────────────────────
const POLICY_PRESETS = {
  none: { allow: '', deny: '' },
  'ban-copyleft': { allow: '', deny: 'strong-copyleft, network-copyleft' },
  selfhost: { allow: 'network-copyleft', deny: '' },
  'ban-gpl': { allow: '', deny: 'strong-copyleft' },
};

/** Parse a comma/space-separated policy input into a list of tokens. */
function parseList(text) {
  return String(text || '')
    .split(/[,\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Build the active policy from the two inputs, or null if both are empty. */
function currentPolicy() {
  const allow = parseList($('policy-allow').value);
  const deny = parseList($('policy-deny').value);
  if (allow.length === 0 && deny.length === 0) return null;
  return makePolicy({ allow, deny });
}

// ── Build the example buttons ────────────────────────────────────────────────
function buildExamples() {
  const box = $('examples');
  box.textContent = '';
  for (const [, ex] of Object.entries(EXAMPLES)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip';
    btn.textContent = ex.label;
    btn.addEventListener('click', () => {
      $('input').value = ex.text;
      $('format').value = 'auto';
      state.format = 'auto';
      analyze();
      $('input').focus();
    });
    box.appendChild(btn);
  }
}

// ── Build the legend ─────────────────────────────────────────────────────────
function buildLegend() {
  const box = $('legend');
  box.textContent = '';
  for (const tier of TIER_ORDER) {
    const meta = TIERS[tier];
    const item = document.createElement('div');
    item.className = 'legend-item';
    const dot = document.createElement('span');
    dot.className = 'dot ' + meta.css;
    dot.setAttribute('aria-hidden', 'true');
    item.appendChild(dot);
    const label = document.createElement('span');
    label.textContent = meta.label + ' — ' + meta.short;
    item.appendChild(label);
    box.appendChild(item);
  }
  $('data-asof').textContent =
    'Bundled offline license data covers ' +
    LICENSE_COUNT +
    ' SPDX licenses, current as of ' +
    DATA_AS_OF +
    '. Use "Resolve online" for anything outside the cache or for packages that may have relicensed.';
}

// ── Core analyze pipeline (offline / cache) ──────────────────────────────────
function analyze() {
  const text = $('input').value;
  const hint = $('format').value;
  const parsed = parseManifest(text, hint);

  const status = $('status');
  status.className = 'status';

  if (!text.trim()) {
    state.lastEntries = [];
    renderEmpty('Paste a package.json or requirements.txt above to begin.');
    updateOnlineControls();
    return;
  }

  if (parsed.error) {
    status.classList.add('err');
    status.textContent = 'Could not parse: ' + parsed.error;
    state.lastEntries = [];
    renderEmpty('');
    updateOnlineControls();
    return;
  }

  if (parsed.entries.length === 0) {
    status.classList.add('warn');
    status.textContent = 'No dependencies found in that ' + describeFormat(parsed.format) + '.';
    state.lastEntries = [];
    renderEmpty('');
    updateOnlineControls();
    return;
  }

  state.lastEntries = parsed.entries;
  state.lastFormat = parsed.format;
  state.policy = currentPolicy();

  const results = classifyAll(parsed.entries, state.policy);
  const summary = summarize(results);
  state.lastResults = sortByRisk(results);
  state.lastSummary = summary;

  const unresolved = results.filter((r) => r.resolvedFrom === 'unresolved').length;
  let msg =
    'Detected ' + describeFormat(parsed.format) + ' — ' + results.length + ' dependencies scanned.';
  if (unresolved > 0) {
    msg += ' ' + unresolved + ' unresolved — click "Resolve online" to look them up.';
  }
  status.textContent = msg;

  renderResults(state.lastResults, summary);
  $('export-bar').hidden = false;
  updateOnlineControls();
}

/** Show/hide the Resolve-online button + note based on the current input. */
function updateOnlineControls() {
  const btn = $('resolve-online');
  const note = $('online-note');
  const walk = $('walk-tree').closest('.ctrl');
  const hasEntries = state.lastEntries.length > 0;
  btn.hidden = !hasEntries || state.resolving;
  note.hidden = !hasEntries;
  // Tree walk only applies to npm inputs where we start from direct deps.
  const treeApplies = hasEntries && state.lastFormat === 'package-json';
  if (walk) walk.hidden = !treeApplies;
}

function describeFormat(f) {
  return (
    {
      'package-json': 'package.json',
      'package-lock': 'package-lock.json',
      'pipfile-lock': 'Pipfile.lock',
      'poetry-lock': 'poetry.lock',
      requirements: 'requirements.txt',
    }[f] || 'manifest'
  );
}

// ── Online resolution ────────────────────────────────────────────────────────
async function resolveOnline() {
  if (state.resolving || state.lastEntries.length === 0) return;
  state.resolving = true;
  updateOnlineControls();
  const status = $('status');
  status.className = 'status';

  const walkTree = $('walk-tree').checked && state.lastFormat === 'package-json';

  try {
    let resolved;
    if (walkTree) {
      status.textContent = 'Walking the dependency tree live…';
      const { results, truncated, resolvedCount } = await resolveTree(state.lastEntries, {
        fetch: (...a) => window.fetch(...a),
        onProgress: ({ processed, discovered }) => {
          status.textContent =
            'Resolving live — ' + processed + ' fetched, ' + discovered + ' packages discovered…';
        },
      });
      resolved = results;
      status.textContent =
        'Resolved ' + resolvedCount + ' packages live (direct + transitive)' +
        (truncated ? ' — tree capped to keep the fetch bounded.' : '.');
    } else {
      // Resolve only the entries the cache couldn't answer; keep cache hits.
      const cached = classifyAll(state.lastEntries);
      const out = [];
      let done = 0;
      const toFetch = cached.filter((r) => r.resolvedFrom === 'unresolved');
      status.textContent = 'Resolving ' + toFetch.length + ' unresolved packages live…';
      for (const r of cached) {
        if (r.resolvedFrom !== 'unresolved') {
          out.push(r);
          continue;
        }
        const live = await resolveOne(r, { fetch: (...a) => window.fetch(...a) });
        out.push(live);
        done++;
        status.textContent = 'Resolving live — ' + done + '/' + toFetch.length + '…';
      }
      resolved = out;
      status.textContent = 'Resolved ' + done + ' packages live from the registry.';
    }

    state.policy = currentPolicy();
    if (state.policy) resolved = resolved.map((r) => applyPolicy(r, state.policy));
    const summary = summarize(resolved);
    state.lastResults = sortByRisk(resolved);
    state.lastSummary = summary;
    renderResults(state.lastResults, summary);
    $('export-bar').hidden = false;
  } catch (e) {
    status.classList.add('err');
    status.textContent = 'Live resolution failed: ' + (e && e.message ? e.message : String(e));
  } finally {
    state.resolving = false;
    updateOnlineControls();
  }
}

// ── Rendering ────────────────────────────────────────────────────────────────
function renderEmpty(msg) {
  $('verdict').hidden = true;
  $('results').textContent = '';
  $('export-bar').hidden = true;
  const empty = $('empty');
  empty.textContent = msg;
  empty.hidden = !msg;
}

function renderResults(results, summary) {
  $('empty').hidden = true;

  // Verdict banner
  const banner = $('verdict');
  banner.hidden = false;
  banner.className = 'verdict ' + summary.verdict;
  $('verdict-head').textContent = verdictHeadline(summary);

  const bits = [];
  for (const tier of TIER_ORDER) {
    const n = summary.counts[tier];
    if (n) bits.push(TIERS[tier].emoji + ' ' + n + ' ' + TIERS[tier].label.toLowerCase());
  }
  if (summary.policy) {
    if (summary.policy.denied) bits.push('⛔ ' + summary.policy.denied + ' policy-denied');
    if (summary.policy.allowed) bits.push('✔ ' + summary.policy.allowed + ' policy-allowed');
  }
  $('verdict-counts').textContent = bits.join('   ·   ');

  // Grouped results
  const out = $('results');
  out.textContent = '';
  for (const group of groupByTier(results)) {
    out.appendChild(renderGroup(group));
  }
}

function renderGroup(group) {
  const section = document.createElement('section');
  section.className = 'tier-group ' + group.meta.css;

  const head = document.createElement('div');
  head.className = 'tier-head';
  const h = document.createElement('h3');
  h.textContent = group.meta.emoji + ' ' + group.meta.label;
  const count = document.createElement('span');
  count.className = 'tier-count';
  count.textContent = group.items.length + (group.items.length === 1 ? ' package' : ' packages');
  head.appendChild(h);
  head.appendChild(count);
  section.appendChild(head);

  const explain = document.createElement('p');
  explain.className = 'tier-explain';
  explain.textContent = group.meta.explain;
  section.appendChild(explain);

  // TLDRLegal-style structured detail for this tier.
  const detail = TIER_DETAIL[group.tier];
  if (detail) section.appendChild(renderDetail(detail));

  const table = document.createElement('table');
  table.className = 'dep-table';
  const thead = document.createElement('thead');
  thead.innerHTML =
    '<tr><th scope="col">Package</th><th scope="col">Version</th><th scope="col">License</th><th scope="col">Source</th></tr>';
  table.appendChild(thead);
  const tbody = document.createElement('tbody');
  for (const item of group.items) {
    const tr = document.createElement('tr');
    tr.appendChild(nameCell(item));
    tr.appendChild(cell(item.version || '—', 'pkg-ver'));
    tr.appendChild(cell(item.license || '(none declared)', 'pkg-lic'));
    tr.appendChild(sourceCell(item));
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  section.appendChild(table);
  return section;
}

/** Render the permissions / conditions / limitations chips for a tier. */
function renderDetail(detail) {
  const wrap = document.createElement('div');
  wrap.className = 'tier-detail';
  const cols = [
    ['Can', detail.permissions, 'perm'],
    ['Must', detail.conditions, 'cond'],
    ['Limits', detail.limitations, 'limit'],
  ];
  for (const [label, items, cls] of cols) {
    if (!items || items.length === 0) continue;
    const col = document.createElement('div');
    col.className = 'detail-col ' + cls;
    const b = document.createElement('div');
    b.className = 'detail-label';
    b.textContent = label;
    col.appendChild(b);
    const ul = document.createElement('ul');
    for (const it of items) {
      const li = document.createElement('li');
      li.textContent = it;
      ul.appendChild(li);
    }
    col.appendChild(ul);
    wrap.appendChild(col);
  }
  const meta = document.createElement('div');
  meta.className = 'detail-meta';
  meta.textContent =
    'Patent grant: ' + detail.patentGrant + '  ·  Disclose source: ' + detail.discloseSource;
  wrap.appendChild(meta);
  return wrap;
}

function nameCell(item) {
  const td = document.createElement('td');
  td.className = 'pkg-name';
  td.textContent = item.name;
  if (item.direct === false) {
    const tag = document.createElement('span');
    tag.className = 'rel-tag';
    tag.textContent = 'transitive';
    td.appendChild(document.createTextNode(' '));
    td.appendChild(tag);
  }
  return td;
}

/** Source cell: shows resolution provenance + a verify-live nudge for stale-risk. */
function sourceCell(item) {
  const td = document.createElement('td');
  td.className = 'pkg-src';
  const label =
    {
      declared: 'lockfile',
      'npm-cache': 'npm cache',
      'pypi-cache': 'PyPI cache',
      'npm-live': 'npm live',
      'pypi-live': 'PyPI live',
      'live-error': 'fetch failed',
      unresolved: 'unresolved',
    }[item.resolvedFrom] || item.resolvedFrom || '';
  const span = document.createElement('span');
  span.className = 'src-badge src-' + (item.resolvedFrom || 'none');
  span.textContent = label;
  td.appendChild(span);
  if (item.staleRisk) {
    const nudge = document.createElement('button');
    nudge.type = 'button';
    nudge.className = 'verify-live';
    nudge.textContent = 'relicensed before — verify live';
    nudge.title = 'This package has changed license before. Click Resolve online to confirm.';
    nudge.addEventListener('click', () => resolveOnline());
    td.appendChild(document.createElement('br'));
    td.appendChild(nudge);
  }
  return td;
}

function cell(text, cls) {
  const td = document.createElement('td');
  if (cls) td.className = cls;
  td.textContent = text;
  return td;
}

// ── Exports ──────────────────────────────────────────────────────────────────
function download(filename, content, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

async function copyText(text, btn) {
  try {
    await navigator.clipboard.writeText(text);
    const old = btn.textContent;
    btn.textContent = 'Copied!';
    setTimeout(() => (btn.textContent = old), 1400);
  } catch {
    /* clipboard blocked; ignore */
  }
}

// ── Wire up ──────────────────────────────────────────────────────────────────
function init() {
  buildExamples();
  buildLegend();

  $('input').addEventListener('input', debounce(analyze, 200));
  $('format').addEventListener('change', (e) => {
    state.format = e.target.value;
    analyze();
  });
  $('clear').addEventListener('click', () => {
    $('input').value = '';
    analyze();
    $('input').focus();
  });
  $('resolve-online').addEventListener('click', resolveOnline);

  // Policy: re-run analysis on edit; presets fill the fields.
  $('policy-allow').addEventListener('input', debounce(analyze, 250));
  $('policy-deny').addEventListener('input', debounce(analyze, 250));
  for (const btn of document.querySelectorAll('.policy-presets [data-preset]')) {
    btn.addEventListener('click', () => {
      const p = POLICY_PRESETS[btn.dataset.preset] || POLICY_PRESETS.none;
      $('policy-allow').value = p.allow;
      $('policy-deny').value = p.deny;
      analyze();
    });
  }

  $('export-csv').addEventListener('click', () =>
    download('licenses.csv', toCSV(state.lastResults), 'text/csv'),
  );
  $('export-md').addEventListener('click', () =>
    download('license-report.md', toMarkdown(state.lastResults, state.lastSummary), 'text/markdown'),
  );
  $('export-json').addEventListener('click', () =>
    download(
      'license-report.json',
      JSON.stringify(toJSONReport(state.lastResults, state.lastSummary), null, 2),
      'application/json',
    ),
  );
  $('export-spdx').addEventListener('click', () =>
    download('licenseguard.spdx', toSPDX(state.lastResults, state.lastSummary), 'text/plain'),
  );
  $('export-cdx').addEventListener('click', () =>
    download(
      'licenseguard.cdx.json',
      JSON.stringify(toCycloneDX(state.lastResults, state.lastSummary), null, 2),
      'application/json',
    ),
  );
  $('export-notice').addEventListener('click', () =>
    download('NOTICE.txt', toNotice(state.lastResults), 'text/plain'),
  );
  $('copy-md').addEventListener('click', (e) =>
    copyText(toMarkdown(state.lastResults, state.lastSummary), e.currentTarget),
  );

  renderEmpty('Paste a package.json or requirements.txt above to begin.');
  updateOnlineControls();
}

function debounce(fn, ms) {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
}

document.addEventListener('DOMContentLoaded', init);
