// Token Launch Radar — dashboard logic. No network: all data comes from
// ../data.js, written by main.ts from the same snapshot as board.json.
(function () {
  'use strict';
  var D = window.TOKEN_RADAR;
  if (!D) return;

  // Positional rows: [slug, name, category, chains, tvl, chgPct, ageYrs,
  //  implied, ratio, growth, ageFactor, breadthFactor, watchlist, steps[],
  //  ratioRaw, ratioN]
  var rows = D.rows.map(function (r, i) {
    return {
      rank: i + 1, slug: r[0], name: r[1], category: r[2], chains: r[3],
      tvl: r[4], chg: r[5], age: r[6], implied: r[7], ratio: r[8],
      growth: r[9], ageF: r[10], breadthF: r[11], watch: r[12] === 1, steps: r[13],
      ratioRaw: r[14], ratioN: r[15],
    };
  });
  // Launched refs: [slug, name, category, tvl, mcap, ratio]
  var launched = D.launched.map(function (p) {
    return { slug: p[0], name: p[1], category: p[2], tvl: p[3], mcap: p[4], ratio: p[5] };
  });

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(v) {
    if (v === null || v === undefined) return '—';
    var abs = Math.abs(v);
    if (abs >= 1e9) return '$' + (v / 1e9).toFixed(2) + 'B';
    if (abs >= 1e6) return '$' + (v / 1e6).toFixed(1) + 'M';
    if (abs >= 1e3) return '$' + (v / 1e3).toFixed(0) + 'K';
    return '$' + Math.round(v);
  }
  function pct(v) {
    if (v === null || v === undefined) return '—';
    return (v > 0 ? '+' : '') + v.toFixed(2) + '%';
  }
  function pctClass(v) { return v === null ? '' : v >= 0 ? 'up' : 'down'; }

  // ---- stats strip (from data, not hardcoded) ----
  $('stat-pre').textContent = String(D.stats.pre_token);
  $('stat-watch').textContent = String(D.stats.watchlist);
  $('stat-tvl').textContent = money(D.stats.watchlist_tvl_usd);
  $('stat-ratio').innerHTML = D.stats.median_ratio.toFixed(2) + '&times;';

  // ---- filter controls ----
  var cats = [], chainsSeen = {};
  rows.forEach(function (r) {
    if (cats.indexOf(r.category) === -1) cats.push(r.category);
    r.chains.split(', ').forEach(function (c) { chainsSeen[c] = true; });
  });
  cats.sort();
  cats.forEach(function (c) {
    var o = document.createElement('option'); o.value = c; o.textContent = c; $('cat').appendChild(o);
  });
  Object.keys(chainsSeen).sort().forEach(function (c) {
    var o = document.createElement('option'); o.value = c; o.textContent = c; $('chain').appendChild(o);
  });

  var state = { q: '', cat: '', chain: '', minTvl: 5000000, sort: 'implied', watchOnly: false, earlyOnly: false };

  function minTvlFromSlider(v) { return 5000000 * Math.pow(10, v / 25); }

  function filtered() {
    var q = state.q.trim().toLowerCase();
    var list = rows.filter(function (r) {
      if (state.watchOnly && !r.watch) return false;
      if (state.earlyOnly && r.tvl >= 50000000) return false;
      if (r.tvl < state.minTvl) return false;
      if (state.cat && r.category !== state.cat) return false;
      if (state.chain && r.chains.split(', ').indexOf(state.chain) === -1) return false;
      if (q && r.name.toLowerCase().indexOf(q) === -1 && r.slug.toLowerCase().indexOf(q) === -1) return false;
      return true;
    });
    if (state.sort === 'tvl') list.sort(function (a, b) { return b.tvl - a.tvl; });
    else if (state.sort === 'chg') list.sort(function (a, b) { return (b.chg === null ? -1e9 : b.chg) - (a.chg === null ? -1e9 : a.chg); });
    else if (state.sort === 'age') list.sort(function (a, b) { return b.age - a.age; });
    else list.sort(function (a, b) { return a.rank - b.rank; });
    return list;
  }

  function render() {
    var list = filtered();
    var html = list.map(function (r) {
      return '<tr data-slug="' + esc(r.slug) + '">' +
        '<td class="num">' + r.rank + '</td>' +
        '<td class="name">' + esc(r.name) + (r.watch ? '<span class="badge">WATCHLIST</span>' : '') + '</td>' +
        '<td>' + esc(r.category) + '</td>' +
        '<td class="chains">' + esc(r.chains) + '</td>' +
        '<td class="num">' + money(r.tvl) + '</td>' +
        '<td class="num ' + pctClass(r.chg) + '">' + pct(r.chg) + '</td>' +
        '<td class="num">' + (r.age > 0 ? r.age.toFixed(1) + 'y' : '—') + '</td>' +
        '<td class="num"><strong>' + money(r.implied) + '</strong></td></tr>';
    }).join('');
    $('rows').innerHTML = html || '<tr><td colspan="8" class="muted">No protocols match these filters.</td></tr>';
    $('count').textContent = 'Showing ' + list.length + ' of ' + rows.length + ' pre-token protocols' +
      (state.watchOnly ? ' — watchlist only' : '') + (state.earlyOnly ? ' — early finds under $50M' : '');
  }

  // ---- launched reference table (top 20 by market cap) ----
  $('launched-rows').innerHTML = launched.slice(0, 20).map(function (p) {
    return '<tr><td class="name">' + esc(p.name) + '</td>' +
      '<td>' + esc(p.category) + '</td>' +
      '<td class="num">' + money(p.tvl) + '</td>' +
      '<td class="num">' + money(p.mcap) + '</td>' +
      '<td class="num">' + p.ratio.toFixed(2) + '&times;</td></tr>';
  }).join('');

  // ---- detail drawer ----
  function comparables(row) {
    var target = Math.log10(Math.max(row.ratio, 0.001));
    function dist(p) { return Math.abs(Math.log10(Math.max(p.ratio, 0.001)) - target); }
    var same = launched.filter(function (p) { return p.category === row.category; })
      .sort(function (a, b) { return dist(a) - dist(b); });
    var out = same.slice(0, 3);
    if (out.length < 3) {
      var rest = launched.filter(function (p) { return p.category !== row.category; })
        .sort(function (a, b) { return dist(a) - dist(b); });
      out = out.concat(rest.slice(0, 3 - out.length));
    }
    return out;
  }

  function openDrawer(slug) {
    var r = null;
    rows.forEach(function (x) { if (x.slug === slug) r = x; });
    if (!r) return;
    var comps = comparables(r);
    var steps = r.steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
    var compRows = comps.map(function (p) {
      return '<tr><td class="name">' + esc(p.name) + '</td>' +
        '<td class="num">' + money(p.mcap) + '</td>' +
        '<td class="num">' + p.ratio.toFixed(2) + '&times;</td></tr>';
    }).join('');
    var ratioNote = r.ratioN === 0
      ? 'no tokenized ' + r.category + ' to compare against, so the ' + D.stats.median_ratio.toFixed(2) + '&times; global median is used'
      : r.ratioN <= 2
        ? 'category median ' + r.ratioRaw.toFixed(2) + '&times; from only ' + r.ratioN + ' tokenized comparable' + (r.ratioN === 1 ? '' : 's') + ', pulled toward the ' + D.stats.median_ratio.toFixed(2) + '&times; global median'
        : 'median mcap/TVL of ' + r.ratioN + ' tokenized ' + r.category;
    $('drawer-body').innerHTML =
      '<h2>' + esc(r.name) + (r.watch ? ' <span class="badge">WATCHLIST</span>' : '') + '</h2>' +
      '<p class="muted">Rank #' + r.rank + ' of ' + rows.length + ' &middot; ' + esc(r.category) + '</p>' +
      '<dl>' +
      '<dt>TVL</dt><dd>' + money(r.tvl) + '</dd>' +
      '<dt>7-day change</dt><dd>' + pct(r.chg) + '</dd>' +
      '<dt>Age (no token)</dt><dd>' + (r.age > 0 ? r.age.toFixed(2) + ' years' : 'not listed') + '</dd>' +
      '<dt>Chains</dt><dd>' + esc(r.chains) + '</dd>' +
      '<dt>Implied value</dt><dd>' + money(r.implied) + '</dd>' +
      '</dl>' +
      '<h3>Why this rank</h3>' +
      '<p class="why">$' + r.tvl.toLocaleString('en-US') + ' TVL &times; <b>' + r.ratio.toFixed(2) + '&times;</b>' +
      ' (' + esc(ratioNote) + ') &times; <b>' + r.growth.toFixed(2) + '</b> growth' +
      ' &times; <b>' + r.ageF.toFixed(2) + '</b> age &times; <b>' + r.breadthF.toFixed(2) + '</b> breadth' +
      ' = <b>' + money(r.implied) + '</b></p>' +
      '<h3>Farm plan — 5 steps</h3><ol>' + steps + '</ol>' +
      '<h3>Closest launched comparables (' + esc(r.category) + ')</h3>' +
      '<table><thead><tr><th>Protocol</th><th>Market cap</th><th>mcap / TVL</th></tr></thead><tbody>' + compRows + '</tbody></table>';
    $('drawer').hidden = false;
    $('scrim').hidden = false;
    document.querySelectorAll('#rows tr.selected').forEach(function (tr) { tr.classList.remove('selected'); });
    var tr = document.querySelector('#rows tr[data-slug="' + CSS.escape(slug) + '"]');
    if (tr) tr.classList.add('selected');
  }

  function closeDrawer() {
    $('drawer').hidden = true;
    $('scrim').hidden = true;
    document.querySelectorAll('#rows tr.selected').forEach(function (tr) { tr.classList.remove('selected'); });
  }

  $('rows').addEventListener('click', function (e) {
    var tr = e.target.closest('tr[data-slug]');
    if (tr) openDrawer(tr.getAttribute('data-slug'));
  });
  $('drawer-close').addEventListener('click', closeDrawer);
  $('scrim').addEventListener('click', closeDrawer);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeDrawer(); });

  // ---- wire controls ----
  $('q').addEventListener('input', function (e) { state.q = e.target.value; render(); });
  $('cat').addEventListener('change', function (e) { state.cat = e.target.value; render(); });
  $('chain').addEventListener('change', function (e) { state.chain = e.target.value; render(); });
  $('sort').addEventListener('change', function (e) { state.sort = e.target.value; render(); });
  $('watch-only').addEventListener('change', function (e) { state.watchOnly = e.target.checked; render(); });
  $('early-only').addEventListener('change', function (e) { state.earlyOnly = e.target.checked; render(); });
  $('tvl').addEventListener('input', function (e) {
    state.minTvl = minTvlFromSlider(Number(e.target.value));
    $('tvl-out').textContent = money(state.minTvl);
    render();
  });

  render();
})();
