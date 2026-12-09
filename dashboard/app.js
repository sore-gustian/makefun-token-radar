// Token Radar's dashboard. It reads window.RADAR (written beside dashboard/ by main.ts) and renders
// the ranked board, a sortable and filterable table, a per-protocol detail view with the model's
// own arithmetic and the protocol's farm plan, and the live-token comparables the model is priced
// from. No network: every byte it shows is in data.js, written from the same board as board.json.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var M = DATA.model;
  var app = document.getElementById('board');
  var state = { view: 'board', q: '', category: 'all', chain: 'all', wl: false, sort: 'implied', dir: -1, selected: null, gw: M.growth_weight, ms: M.maturity_span };

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n) { return n.toFixed(2) + 'x'; }

  // The model in one function, the same arithmetic lib/model.ts runs: the page recomputes a row's
  // implied value from the snapshot figures and the category multiple, so the board's numbers and
  // the page's code are visibly one model. gw and ms are the sandbox's two dials; at their shipped
  // values this returns board.json's implied_value_usd for every row.
  function impliedOf(row, gw, ms) {
    var raw = row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d;
    var growth = Math.min(M.growth_cap, Math.max(M.growth_floor, raw));
    var growthMult = Math.max(M.growth_mult_floor, 1 + (growth / 100) * gw);
    var age = row.age_days === null || row.age_days === undefined ? M.unknown_age_days : row.age_days;
    var frac = Math.min(Math.max(age, 0), M.maturity_days) / M.maturity_days;
    var maturityMult = (M.maturity_base + M.maturity_span - ms) + ms * frac;
    return { value: Math.max(1, Math.round(row.tvl_usd * row.category_multiple * growthMult * maturityMult)), growthMult: growthMult, maturityMult: maturityMult };
  }
  function sandboxOn() { return state.gw !== M.growth_weight || state.ms !== M.maturity_span; }

  // Rows with their current implied value and rank under the dials as they stand.
  function ranked() {
    var rows = DATA.rows.map(function (r) {
      var v = impliedOf(r, state.gw, state.ms);
      return { r: r, cur: v.value, growthMult: v.growthMult, maturityMult: v.maturityMult };
    });
    rows.sort(function (a, b) { return b.cur - a.cur || b.r.tvl_usd - a.r.tvl_usd || (a.r.slug < b.r.slug ? -1 : 1); });
    rows.forEach(function (x, i) { x.rank = i + 1; });
    return rows;
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c === null || c === undefined) return; node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var p = new URLSearchParams(hash);
    if (p.get('view') === 'live') state.view = 'live';
    if (p.get('q')) state.q = p.get('q');
    if (p.get('category')) state.category = p.get('category');
    if (p.get('chain')) state.chain = p.get('chain');
    if (p.get('wl') === '1') state.wl = true;
    if (p.get('p')) state.selected = p.get('p');
  }
  function writeHash() {
    var p = new URLSearchParams();
    if (state.view === 'live') p.set('view', 'live');
    if (state.q) p.set('q', state.q);
    if (state.category !== 'all') p.set('category', state.category);
    if (state.chain !== 'all') p.set('chain', state.chain);
    if (state.wl) p.set('wl', '1');
    if (state.selected) p.set('p', state.selected);
    var s = p.toString();
    history.replaceState(null, '', s ? '#' + s : window.location.pathname);
  }

  function header() {
    var st = DATA.stats;
    function stat(n, l) { return el('div', { 'class': 'stat' }, el('div', { 'class': 'n' }, n), el('div', { 'class': 'l', text: l })); }
    return el('div', null,
      el('div', { 'class': 'top' },
        el('div', { 'class': 'scope' }),
        el('div', null,
          el('h1', null, 'TOKEN ', el('span', { 'class': 'thin', text: 'RADAR' })),
          el('p', { 'class': 'tagline', text: 'Protocols that record no token yet, ranked by what their launch would be worth — priced from the trading protocols in their own category, with the steps to farm each one.' })),
        el('div', { 'class': 'meta' },
          el('div', null, 'snapshot ', el('b', { text: DATA.as_of })),
          el('div', null, 'model ', el('b', { text: DATA.model_version })),
          el('div', { text: DATA.source }))),
      el('div', { 'class': 'stats' },
        stat([String(st.protocols)], 'protocols scanned'),
        stat([String(st.board)], 'pre-token ranked'),
        stat([el('em', { text: st.watchlist + ' / ' + st.watchlist })], 'watchlist covered'),
        stat([String(st.live)], 'already trading (set aside)'),
        stat([fmtUsd(st.implied_total_usd)], 'board implied value')));
  }

  function toolbar(count) {
    var cats = [];
    var chains = [];
    DATA.rows.forEach(function (r) {
      if (r.category && cats.indexOf(r.category) < 0) cats.push(r.category);
      r.chains.forEach(function (c) { if (chains.indexOf(c) < 0) chains.push(c); });
    });
    cats.sort(); chains.sort();
    function options(list, all) {
      return [el('option', { value: 'all', text: all })].concat(list.map(function (x) { return el('option', { value: x, text: x }); }));
    }
    var catSel = el('select', { 'aria-label': 'Category', onchange: function () { state.category = this.value; writeHash(); render(); } }, options(cats, 'All categories'));
    catSel.value = state.category;
    var chainSel = el('select', { 'aria-label': 'Chain', onchange: function () { state.chain = this.value; writeHash(); render(); } }, options(chains, 'All chains'));
    chainSel.value = state.chain;
    var seg = el('div', { 'class': 'seg' },
      el('button', { 'class': state.view === 'board' ? 'on' : '', text: 'Pre-token board', onclick: function () { state.view = 'board'; writeHash(); render(); } }),
      el('button', { 'class': state.view === 'live' ? 'on' : '', text: 'Live comparables', onclick: function () { state.view = 'live'; writeHash(); render(); } }));
    return el('div', { 'class': 'toolbar' },
      seg,
      el('input', { type: 'search', placeholder: 'Search name or slug', value: state.q, 'aria-label': 'Search', oninput: function () { state.q = this.value; writeHash(); render(); } }),
      catSel, chainSel,
      el('label', { 'class': 'chk' },
        el('input', { type: 'checkbox', onchange: function () { state.wl = this.checked; writeHash(); render(); } }),
        'Watchlist only'),
      el('span', { 'class': 'count', text: count }));
  }

  function sortRows(list) {
    var key = state.sort, dir = state.dir;
    function val(x) {
      switch (key) {
        case 'tvl': return x.r.tvl_usd;
        case 'change': return x.r.change_7d === null ? -Infinity : x.r.change_7d;
        case 'age': return x.r.age_days === null ? -1 : x.r.age_days;
        case 'multiple': return x.r.category_multiple;
        case 'cost': return x.r.farm_cost_usd;
        default: return x.cur;
      }
    }
    return list.slice().sort(function (a, b) { return (val(a) - val(b)) * dir || a.rank - b.rank; });
  }

  function boardPanel() {
    var all = ranked();
    var max = all.length ? all[0].cur : 1;
    var list = all.filter(function (x) {
      var r = x.r;
      if (state.wl && !r.watchlist) return false;
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) < 0) return false;
      if (state.q) {
        var q = state.q.toLowerCase();
        if (r.name.toLowerCase().indexOf(q) < 0 && r.slug.indexOf(q) < 0) return false;
      }
      return true;
    });
    var shown = sortRows(list);
    function th(label, key, cls) {
      var arrow = state.sort === key ? (state.dir === -1 ? ' ▾' : ' ▴') : '';
      return el('th', { 'class': cls || 'num', text: label + arrow, onclick: function () {
        if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; }
        render();
      } });
    }
    var head = el('thead', null, el('tr', null,
      th('#', 'implied'), th('Protocol', 'implied', ''), th('TVL', 'tvl'), th('7d', 'change'), th('Age', 'age'),
      th('Cat. x', 'multiple'), th('Implied value', 'implied'), th('Farm cost', 'cost')));
    var body = el('tbody', null, shown.map(function (x) {
      var r = x.r;
      var chg = el('td', { 'class': 'num ' + (r.change_7d === null ? '' : r.change_7d >= 0 ? 'up' : 'down'), text: fmtPct(r.change_7d) });
      return el('tr', { 'class': (x.rank <= 3 ? 'top3' : '') + (state.selected === r.slug ? ' sel' : ''), onclick: function () { state.selected = r.slug; writeHash(); render(); } },
        el('td', { 'class': 'rank', text: String(x.rank) }),
        el('td', null,
          el('span', { 'class': 'pname', text: r.name }),
          r.watchlist ? el('span', { 'class': 'chip w', text: 'watchlist' }) : null,
          el('div', { 'class': 'psub', text: (r.category || 'uncategorised') + ' · ' + (r.chains.slice(0, 3).join(', ') || 'no chain listed') })),
        el('td', { 'class': 'num', text: fmtUsd(r.tvl_usd) }),
        chg,
        el('td', { 'class': 'num', text: fmtAge(r.age_days) }),
        el('td', { 'class': 'num', text: fmtMult(r.category_multiple) }),
        el('td', { 'class': 'num' },
          el('span', { 'class': 'implied', text: fmtUsd(x.cur) }),
          el('div', { 'class': 'bar' }, el('i', { style: 'width:' + Math.max(2, Math.round((x.cur / max) * 100)) + '%' }))),
        el('td', { 'class': 'num', text: '~' + fmtUsd(r.farm_cost_usd) }));
    }));
    var table = el('table', { 'class': 'board' }, head, body);
    return el('section', { 'class': 'panel' },
      el('div', { 'class': 'head' },
        el('h2', { text: state.view === 'live' ? 'Live comparables' : 'The board' }),
        el('span', { 'class': 'note', text: state.view === 'live' ? 'already trading: the evidence, never ranked' : 'ranked by implied launch value' })),
      toolbar(shown.length + ' of ' + all.length + ' shown'),
      shown.length ? el('div', { 'class': 'boardwrap' }, table) : el('div', { 'class': 'empty', text: 'No protocol matches these filters. Loosen one and the radar sweeps again.' }));
  }

  function livePanel() {
    var head = el('thead', null, el('tr', null,
      el('th', { text: 'Protocol' }), el('th', { 'class': 'num', text: 'Market cap' }), el('th', { 'class': 'num', text: 'TVL' }),
      el('th', { 'class': 'num', text: 'mcap / TVL' }), el('th', { 'class': 'num', text: '7d' })));
    var body = el('tbody', null, DATA.live.map(function (r) {
      return el('tr', null,
        el('td', null, el('span', { 'class': 'pname', text: r.name }), el('div', { 'class': 'psub', text: (r.category || 'uncategorised') + ' · ' + (r.chains.slice(0, 3).join(', ') || '') })),
        el('td', { 'class': 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', { 'class': 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { 'class': 'num ratio', text: r.ratio.toFixed(2) + 'x' }),
        el('td', { 'class': 'num ' + (r.change_7d === null ? '' : r.change_7d >= 0 ? 'up' : 'down'), text: fmtPct(r.change_7d) }));
    }));
    return el('section', { 'class': 'panel' },
      el('div', { 'class': 'head' }, el('h2', { text: 'Live comparables' }), el('span', { 'class': 'note', text: 'already trading: the evidence, never ranked' })),
      toolbar(DATA.live.length + ' largest shown'),
      el('div', { 'class': 'boardwrap' }, el('table', { 'class': 'board live' }, head, body)));
  }

  function modelRail() {
    var cats = DATA.categories.slice().sort(function (a, b) { return b.multiple - a.multiple; });
    var catRows = cats.map(function (c) {
      return el('tr', null,
        el('td', { text: c.category || 'uncategorised' }),
        el('td', { text: String(c.peers) }),
        el('td', { text: c.median_ratio === null ? 'n/a' : c.median_ratio.toFixed(2) + 'x' }),
        el('td', { text: c.multiple.toFixed(2) + 'x' }));
    });
    var notice = el('div', { 'class': 'sandbox' + (sandboxOn() ? ' on' : '') },
      'Sandbox: the board is re-ranked on your dials, not the shipped model.',
      el('button', { text: 'Reset', onclick: function () { state.gw = M.growth_weight; state.ms = M.maturity_span; render(); } }));
    function slider(label, key, min, max, step, fmt) {
      var out = el('output', { text: fmt(state[key]) });
      return el('div', { 'class': 'slider' },
        el('label', null, label, out),
        el('input', { type: 'range', min: String(min), max: String(max), step: String(step), value: String(state[key]),
          oninput: function () { state[key] = parseFloat(this.value); out.textContent = fmt(state[key]); render(); } }));
    }
    return el('aside', { 'class': 'panel model' },
      el('div', { 'class': 'head' }, el('h2', { text: 'The value model' }), el('span', { 'class': 'note', text: DATA.model_version })),
      el('div', { 'class': 'body' },
        el('p', { 'class': 'formula', text: 'implied = TVL x category multiple x growth x maturity' }),
        el('p', null, 'The ', el('b', { text: 'category multiple' }), ' is what the market already pays per dollar of TVL for trading protocols in the same category: the median mcap/TVL of its peers, winsorized at the universe 95th percentile and shrunk toward the global median (' + DATA.stats.global_median_ratio.toFixed(2) + 'x) by a prior of ' + M.peer_prior + ' phantom peers. A category with no trading peers takes the global median.'),
        el('p', null, el('b', { text: 'Growth' }), ' reads the 7-day TVL change, clamped to ' + M.growth_floor + '%..+' + M.growth_cap + '% and weighted ' + M.growth_weight + ': a hot week moves a value, it never makes one. ', el('b', { text: 'Maturity' }), ' rises from ' + M.maturity_base + ' to ' + (M.maturity_base + M.maturity_span).toFixed(2) + ' over ' + M.maturity_days + ' days tracked with no token recorded: a track record is what a launch is priced on.'),
        slider('Growth weight', 'gw', 0, 1.2, 0.05, function (v) { return v.toFixed(2); }),
        slider('Maturity span', 'ms', 0, 0.9, 0.05, function (v) { return v.toFixed(2); }),
        notice,
        el('h2', { text: 'Category multiples', style: 'margin-top:14px' }),
        el('table', { 'class': 'cats' },
          el('thead', null, el('tr', null, el('th', { text: 'Category' }), el('th', { text: 'Peers' }), el('th', { text: 'Median' }), el('th', { text: 'Used' }))),
          el('tbody', null, catRows))));
  }

  function detailPanel(x) {
    var r = x.r;
    var base = r.tvl_usd * r.category_multiple;
    var afterGrowth = base * x.growthMult;
    function cell(n, l, cls) { return el('div', { 'class': 'cell' }, el('div', { 'class': 'n' + (cls ? ' ' + cls : ''), text: n }), el('div', { 'class': 'l', text: l })); }
    var growthPhrase = r.change_7d === null ? 'no 7-day change is reported' : (r.change_7d >= 0 ? 'TVL is up ' + r.change_7d.toFixed(1) + '% in 7 days' : 'TVL is down ' + Math.abs(r.change_7d).toFixed(1) + '% in 7 days');
    var agePhrase = r.age_days === null ? 'the snapshot gives no listing date' : (r.age_days >= 365 ? 'tracked for ' + (r.age_days / 365).toFixed(1) + ' years with no token recorded' : 'tracked for ' + r.age_days + ' days with no token recorded');
    var why = r.name + ' ranks #' + x.rank + ' of ' + DATA.stats.board + ': ' + fmtUsd(r.tvl_usd) + ' of TVL priced at ' + fmtMult(r.category_multiple) +
      ' — the ' + (r.category || 'uncategorised') + ' multiple, from ' + r.category_peers + ' trading peer' + (r.category_peers === 1 ? '' : 's') + ' — while ' + growthPhrase + ' and it has been ' + agePhrase + '.';
    function brow(a, b, c, total) {
      return el('tr', total ? { 'class': 'total' } : null, el('td', { text: a }), el('td', { text: b }), el('td', { text: c }));
    }
    return el('section', { 'class': 'panel detail' },
      el('div', { 'class': 'dhead' },
        el('button', { 'class': 'back', text: '← Back to the board', onclick: function () { state.selected = null; writeHash(); render(); } }),
        el('h2', { 'class': 'name', text: r.name }),
        el('div', { 'class': 'sub', text: r.slug + ' · ' + (r.category || 'uncategorised') + ' · ' + (r.chains.join(', ') || 'no chain listed') + (r.watchlist ? ' · on the snapshot watchlist' : ' · early, below the watchlist floor') })),
      el('div', { 'class': 'big' },
        cell(fmtUsd(x.cur), 'implied launch value', 'acc'),
        cell(fmtUsd(r.tvl_usd), 'TVL'),
        cell(fmtPct(r.change_7d), 'TVL change, 7d'),
        cell(fmtAge(r.age_days), 'tracked, no token'),
        cell('#' + x.rank, 'board rank')),
      el('p', { 'class': 'why', text: why }),
      el('h3', { text: 'How the value is built' }),
      el('table', { 'class': 'break' },
        el('thead', null, el('tr', null, el('th', { text: 'Step' }), el('th', { text: 'Figure' }), el('th', { text: 'Running value' }))),
        el('tbody', null,
          brow('TVL x category multiple (' + r.category_peers + ' peers)', fmtUsd(r.tvl_usd) + ' x ' + fmtMult(r.category_multiple), fmtUsd(Math.round(base))),
          brow('x growth (7d ' + fmtPct(r.change_7d) + ')', 'x ' + x.growthMult.toFixed(3), fmtUsd(Math.round(afterGrowth))),
          brow('x maturity (' + fmtAge(r.age_days) + ' tracked)', 'x ' + x.maturityMult.toFixed(3), fmtUsd(x.cur)),
          brow('Implied launch value', '', fmtUsd(x.cur), true))),
      el('h3', { text: 'The farm plan' }),
      el('div', { 'class': 'plan-meta' },
        el('span', { 'class': 'chip', text: r.farm_steps.length + ' steps' }),
        el('span', { 'class': 'chip', text: 'season cost ~' + fmtUsd(r.farm_cost_usd) + ' in gas and fees' }),
        el('span', { 'class': 'chip', text: 'about ' + r.farm_weeks + ' weeks' }),
        el('span', { 'class': 'chip', text: 'capital is named in the steps' })),
      el('ol', { 'class': 'steps' }, r.farm_steps.map(function (s) {
        return el('li', null, el('span', { 'class': 'st', text: s }));
      })));
  }

  function render() {
    var children = [header()];
    if (state.selected) {
      var found = ranked().filter(function (x) { return x.r.slug === state.selected; })[0];
      if (found) children.push(detailPanel(found));
      else state.selected = null;
    }
    if (!state.selected) {
      children.push(el('div', { 'class': 'layout' }, state.view === 'live' ? livePanel() : boardPanel(), modelRail()));
    }
    children.push(el('p', { 'class': 'foot' },
      el('b', { text: 'How to read this board. ' }),
      'A row means the snapshot records no token for the protocol and it is not a wrapped, staked, bridged or versioned product of one that trades; the record is DefiLlama\'s, not proof, and a protocol may still have a token its record does not carry. Implied values are this radar\'s own model estimates of what a launch would be worth if the record stayed as it is — not prices, not predictions that a token will come, and not advice. Farm plans are checklists for the reader\'s own research; costs are estimates from each chain\'s typical gas. Data: ' + DATA.source + '.'));
    app.replaceChildren.apply(app, children);
    app.setAttribute('aria-busy', 'false');
  }

  readHash();
  render();
})();
