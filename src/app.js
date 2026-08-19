// app.js — thin DOM glue. All logic lives in the pure modules it imports.
// Pasted manifest text is only ever inserted via textContent (never innerHTML),
// so there is no XSS surface from dependency names or license strings.

import { parseManifest } from './parse.js';
import { classifyAll, summarize, sortByRisk } from './classify.js';
import { toCSV, toMarkdown, toJSONReport, groupByTier, verdictHeadline } from './report.js';
import { TIERS, TIER_ORDER } from '../data/licenses.js';
import { EXAMPLES } from '../data/examples.js';

const $ = (id) => document.getElementById(id);

const state = {
  format: 'auto',
  lastResults: [],
  lastSummary: null,
};

// ── Build the example buttons ────────────────────────────────────────────────
function buildExamples() {
  const box = $('examples');
  box.textContent = '';
  for (const [key, ex] of Object.entries(EXAMPLES)) {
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
}

// ── Core analyze pipeline ────────────────────────────────────────────────────
function analyze() {
  const text = $('input').value;
  const hint = $('format').value;
  const parsed = parseManifest(text, hint);

  const status = $('status');
  status.className = 'status';

  if (!text.trim()) {
    renderEmpty('Paste a package.json or requirements.txt above to begin.');
    return;
  }

  if (parsed.error) {
    status.classList.add('err');
    status.textContent = 'Could not parse: ' + parsed.error;
    renderEmpty('');
    return;
  }

  if (parsed.entries.length === 0) {
    status.classList.add('warn');
    status.textContent = 'No dependencies found in that ' + describeFormat(parsed.format) + '.';
    renderEmpty('');
    return;
  }

  const results = classifyAll(parsed.entries);
  const summary = summarize(results);
  state.lastResults = sortByRisk(results);
  state.lastSummary = summary;

  status.textContent =
    'Detected ' + describeFormat(parsed.format) + ' — ' + results.length + ' dependencies scanned.';

  renderResults(state.lastResults, summary);
  $('export-bar').hidden = false;
}

function describeFormat(f) {
  return (
    {
      'package-json': 'package.json',
      'package-lock': 'package-lock.json',
      requirements: 'requirements.txt',
    }[f] || 'manifest'
  );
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

  const table = document.createElement('table');
  table.className = 'dep-table';
  const thead = document.createElement('thead');
  thead.innerHTML =
    '<tr><th scope="col">Package</th><th scope="col">Version</th><th scope="col">License</th></tr>';
  table.appendChild(thead);
  const tbody = document.createElement('tbody');
  for (const item of group.items) {
    const tr = document.createElement('tr');
    tr.appendChild(cell(item.name, 'pkg-name'));
    tr.appendChild(cell(item.version || '—', 'pkg-ver'));
    tr.appendChild(cell(item.license || '(none declared)', 'pkg-lic'));
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  section.appendChild(table);
  return section;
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
  $('copy-md').addEventListener('click', (e) =>
    copyText(toMarkdown(state.lastResults, state.lastSummary), e.currentTarget),
  );

  renderEmpty('Paste a package.json or requirements.txt above to begin.');
}

function debounce(fn, ms) {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
}

document.addEventListener('DOMContentLoaded', init);
