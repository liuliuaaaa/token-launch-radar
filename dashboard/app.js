// Launch Field page. Reads window.RADAR from ../data.js (written by main.ts).
// No fetch, no imports, no network. Farm steps are the strings board.json carries.
(function () {
  'use strict';

  var DATA = window.RADAR;
  var boardEl = document.getElementById('board');
  var detailEl = document.getElementById('detail');
  var stageEl = document.getElementById('stage');
  if (!DATA || !boardEl) {
    if (boardEl) boardEl.textContent = 'No board data. Run main.ts so data.js sits next to the dashboard folder.';
    return;
  }

  var state = {
    q: '',
    category: 'all',
    chain: 'all',
    set: 'all',
    sort: 'rank',
    dir: 1,
    open: null
  };

  function money(n, digits) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    var sign = n < 0 ? '-' : '';
    var v = Math.abs(n);
    var d = digits === undefined ? 1 : digits;
    if (v >= 1e9) return sign + '$' + (v / 1e9).toFixed(2) + 'B';
    if (v >= 1e6) return sign + '$' + (v / 1e6).toFixed(d) + 'M';
    if (v >= 1e3) return sign + '$' + Math.round(v / 1e3) + 'K';
    return sign + '$' + Math.round(v);
  }

  function dollars(n) {
    return '$' + Math.round(n).toLocaleString('en-US');
  }

  function pct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }

  function ageLabel(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return days + 'd';
  }

  function clamp(n, lo, hi) {
    return Math.min(hi, Math.max(lo, n));
  }

  // Same arithmetic as scoreFactors in lib/model.ts, using the row's final M.
  function formulaOf(row) {
    var m = DATA.model;
    var change = row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d;
    var g = 1 + (clamp(change, m.growth_floor, m.growth_cap) / 100) * m.growth_weight;
    var age = row.age_days === null || row.age_days === undefined ? m.unknown_age_days : row.age_days;
    var a = m.maturity_floor + (clamp(age, 0, m.maturity_days) / m.maturity_days) * m.maturity_range;
    var extra = clamp((row.chains ? row.chains.length : 0) - 1, 0, m.breadth_cap);
    var b = 1 + extra * m.breadth_step;
    return Math.max(1, Math.round(row.tvl_usd * row.multiple * g * a * b));
  }

  function multipleSentence(row) {
    var where;
    if (row.multiple_source === 'category') where = 'category median';
    else if (row.multiple_source === 'family') where = (row.family || 'family') + ' family median';
    else where = 'global median';
    var text = where + ', ' + row.multiple_n + ' comps';
    if (row.size_blended) {
      text += '; blended halfway with the global median (' + DATA.global_multiple + ') because TVL is over 5× the comps\' median TVL of ' + money(row.peer_median_tvl, 1);
    }
    if (row.unblended_multiple !== row.multiple) text += '. Unblended M was ' + Number(row.unblended_multiple).toFixed(3);
    return text;
  }

  function make(tag, opts) {
    var el = document.createElement(tag);
    var o = opts || {};
    if (o.cls) el.className = o.cls;
    if (o.text !== undefined && o.text !== null) el.textContent = String(o.text);
    if (o.attrs) {
      Object.keys(o.attrs).forEach(function (key) {
        if (o.attrs[key] !== null && o.attrs[key] !== undefined) el.setAttribute(key, String(o.attrs[key]));
      });
    }
    if (o.on) {
      Object.keys(o.on).forEach(function (key) { el.addEventListener(key, o.on[key]); });
    }
    (o.kids || []).forEach(function (kid) {
      if (!kid) return;
      el.appendChild(typeof kid === 'string' ? document.createTextNode(kid) : kid);
    });
    return el;
  }

  function readHash() {
    var raw = window.location.hash.replace(/^#/, '');
    if (!raw) return;
    var params = new URLSearchParams(raw);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('cat')) state.category = params.get('cat');
    if (params.get('chain')) state.chain = params.get('chain');
    var set = params.get('set');
    if (set === 'watchlist' || set === 'early' || set === 'all') state.set = set;
    if (params.get('p')) state.open = params.get('p');
  }

  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('cat', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.set !== 'all') params.set('set', state.set);
    if (state.open) params.set('p', state.open);
    var next = params.toString();
    var bare = window.location.pathname + window.location.search;
    try {
      window.history.replaceState(null, '', next ? bare + '#' + next : bare);
    } catch (err) {
      /* file URLs in some browsers refuse replaceState; the view still renders. */
    }
  }

  function passes(row) {
    if (state.set !== 'all' && row.cohort !== state.set) return false;
    if (state.category !== 'all' && (row.category || 'Other') !== state.category) return false;
    if (state.chain !== 'all' && (row.chains || []).indexOf(state.chain) < 0) return false;
    var q = state.q.trim().toLowerCase();
    if (!q) return true;
    var hay = [row.name, row.slug, row.category || '', (row.chains || []).join(' ')].join(' ').toLowerCase();
    return hay.indexOf(q) >= 0;
  }

  function cellValue(row, key) {
    if (key === 'name') return row.name.toLowerCase();
    if (key === 'tvl') return row.tvl_usd;
    if (key === 'growth') return row.change_7d;
    if (key === 'age') return row.age_days;
    if (key === 'multiple') return row.multiple;
    if (key === 'implied') return row.implied_value_usd;
    return row.rank;
  }

  function ordered(rows) {
    var key = state.sort;
    var dir = state.dir;
    return rows.slice().sort(function (a, b) {
      var av = cellValue(a, key);
      var bv = cellValue(b, key);
      var aMissing = av === null || av === undefined;
      var bMissing = bv === null || bv === undefined;
      if (aMissing && bMissing) return a.slug < b.slug ? -1 : 1;
      if (aMissing) return 1;
      if (bMissing) return -1;
      if (av < bv) return -dir;
      if (av > bv) return dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function sortButton(key, label, numeric) {
    var on = state.sort === key;
    var arrow = on ? (state.dir < 0 ? ' ↓' : ' ↑') : '';
    return make('th', {
      cls: numeric ? 'num' : '',
      kids: [make('button', {
        text: label + arrow,
        attrs: { type: 'button', 'aria-pressed': on ? 'true' : 'false' },
        on: {
          click: function () {
            if (state.sort === key) state.dir = -state.dir;
            else {
              state.sort = key;
              state.dir = key === 'name' ? 1 : key === 'rank' ? 1 : -1;
            }
            paintBoard();
          }
        }
      })]
    });
  }

  function paintFacts() {
    var asof = document.getElementById('asof');
    if (asof) asof.textContent = DATA.as_of + '  ·  ' + DATA.model_version + '  ·  ' + DATA.board_size + ' rows';
    var facts = document.getElementById('facts');
    if (!facts) return;
    var pairs = [
      ['Watchlist on the board', DATA.watchlist_size + ' / ' + DATA.watchlist_size],
      ['Ranked rows', String(DATA.board_size)],
      ['Early, below the floor', String(DATA.early_size)],
      ['Live comps behind M', String(DATA.live_comp_size)],
      ['Global multiple', String(DATA.global_multiple)]
    ];
    facts.replaceChildren.apply(facts, pairs.map(function (pair) {
      return make('li', { kids: [make('span', { text: pair[0] }), make('b', { text: pair[1] })] });
    }));
  }

  function paintFilters() {
    var cats = {};
    var chains = {};
    DATA.rows.forEach(function (row) {
      var cat = row.category || 'Other';
      cats[cat] = (cats[cat] || 0) + 1;
      (row.chains || []).forEach(function (chain) { chains[chain] = (chains[chain] || 0) + 1; });
    });
    var catSel = document.getElementById('category');
    var catNames = Object.keys(cats).sort();
    catSel.replaceChildren(make('option', { text: 'All categories', attrs: { value: 'all' } }));
    catNames.forEach(function (name) {
      catSel.appendChild(make('option', { text: name, attrs: { value: name } }));
    });
    catSel.value = state.category;
    var chainSel = document.getElementById('chain');
    var chainNames = Object.keys(chains).sort(function (a, b) { return chains[b] - chains[a] || (a < b ? -1 : 1); });
    chainSel.replaceChildren(make('option', { text: 'All chains', attrs: { value: 'all' } }));
    chainNames.forEach(function (name) {
      chainSel.appendChild(make('option', { text: name + ' (' + chains[name] + ')', attrs: { value: name } }));
    });
    chainSel.value = state.chain;
    document.getElementById('q').value = state.q;
    document.querySelectorAll('.sets button').forEach(function (btn) {
      btn.setAttribute('aria-pressed', btn.getAttribute('data-set') === state.set ? 'true' : 'false');
    });
  }

  function paintBoard() {
    var rows = ordered(DATA.rows.filter(passes));
    document.getElementById('count').textContent = rows.length + ' of ' + DATA.board_size + ' protocols';
    writeHash();
    if (!rows.length) {
      boardEl.replaceChildren(make('p', { cls: 'empty', text: 'Nothing matches. Clear the search or switch the cohort.' }));
      return;
    }
    var peak = 1;
    DATA.rows.forEach(function (row) { if (row.implied_value_usd > peak) peak = row.implied_value_usd; });
    var body = make('tbody');
    rows.forEach(function (row) {
      var change = row.change_7d;
      var tone = change > 0 ? 'pos' : change < 0 ? 'neg' : '';
      var width = Math.max(4, Math.round(100 * row.implied_value_usd / peak));
      var chainBit = row.chains && row.chains.length ? row.chains.slice(0, 3).join(', ') : 'no chain listed';
      var tr = make('tr', {
        attrs: { 'data-open': row.slug === state.open ? 'true' : 'false' },
        on: { click: function () { openDetail(row.slug); } },
        kids: [
          make('td', { cls: 'num', text: String(row.rank) }),
          make('td', { cls: 'name', kids: [make('b', { text: row.name }), make('span', { cls: 'sub', text: row.slug + ' · ' + chainBit })] }),
          make('td', { kids: [
            make('span', { cls: 'tag' + (row.cohort === 'watchlist' ? ' watch' : ''), text: row.cohort }),
            make('span', { cls: 'sub', text: row.category || 'Uncategorised' })
          ] }),
          make('td', { cls: 'num', text: money(row.tvl_usd) }),
          make('td', { cls: 'num ' + tone, text: pct(change) }),
          make('td', { cls: 'num', text: ageLabel(row.age_days) }),
          make('td', { cls: 'num', text: Number(row.multiple).toFixed(3) }),
          make('td', { cls: 'num implied', kids: [
            make('span', { text: money(row.implied_value_usd) }),
            make('span', { cls: 'bar', kids: [make('i', { attrs: { style: 'width:' + width + '%' } })] })
          ] })
        ]
      });
      body.appendChild(tr);
    });
    var head = make('tr', { kids: [
      sortButton('rank', 'Rank', true),
      sortButton('name', 'Protocol', false),
      make('th', { text: 'Set / category' }),
      sortButton('tvl', 'TVL', true),
      sortButton('growth', '7d', true),
      sortButton('age', 'Age', true),
      sortButton('multiple', 'M', true),
      sortButton('implied', 'Implied', true)
    ] });
    boardEl.replaceChildren(make('div', { cls: 'table-wrap', kids: [make('table', { kids: [make('thead', { kids: [head] }), body] })] }));
  }

  function splitStep(text) {
    var at = text.lastIndexOf(' Cost: ');
    if (at < 0) return { body: text, cost: '' };
    return { body: text.slice(0, at), cost: text.slice(at + 1) };
  }

  function openDetail(slug) {
    var row = null;
    for (var i = 0; i < DATA.rows.length; i++) if (DATA.rows[i].slug === slug) row = DATA.rows[i];
    if (!row) return;
    state.open = slug;
    paintBoard();
    var recomputed = formulaOf(row);
    var formulaOk = recomputed === row.formula_usd;
    var tie = row.implied_value_usd !== row.formula_usd;
    var chains = row.chains && row.chains.length ? row.chains.join(', ') : 'none listed';
    var steps = make('ol', { cls: 'steps' });
    (row.farm_steps || []).forEach(function (step) {
      var parts = splitStep(step);
      steps.appendChild(make('li', { kids: [
        make('span', { text: parts.body }),
        parts.cost ? make('span', { cls: 'cost', text: parts.cost }) : null
      ] }));
    });
    var lines = [
      ['TVL', money(row.tvl_usd)],
      ['M  ' + multipleSentence(row), Number(row.multiple).toFixed(4)],
      ['G  seven-day ' + pct(row.change_7d), Number(row.growth_multiplier).toFixed(4)],
      ['A  listed ' + (row.listed_at || 'unknown') + ', ' + ageLabel(row.age_days), Number(row.maturity_multiplier).toFixed(4)],
      ['B  ' + (row.chains ? row.chains.length : 0) + ' chains', Number(row.breadth_multiplier).toFixed(4)],
      ['Formula round(TVL × M × G × A × B)', dollars(row.formula_usd)],
      ['Ranked implied value', dollars(row.implied_value_usd)]
    ];
    var eq = make('div', { cls: 'eq' });
    lines.forEach(function (line) {
      eq.appendChild(make('div', { kids: [make('span', { text: line[0] }), make('b', { text: line[1] })] }));
    });
    var note = formulaOk
      ? 'The page recomputes the same formula from this row and it matches the dollar in board.json.'
      : 'The page recomputed ' + dollars(recomputed) + ', which does not match the stored formula. Trust board.json.';
    if (tie) note += ' Ranked implied is $1 or more under the formula so it stays strictly below the row above.';
    detailEl.hidden = false;
    stageEl.classList.add('open');
    detailEl.replaceChildren(
      make('div', { cls: 'detail-top', kids: [
        make('div', { kids: [
          make('span', { cls: 'tag' + (row.cohort === 'watchlist' ? ' watch' : ''), text: row.cohort }),
          make('h2', { text: row.name }),
          make('p', { cls: 'sub', text: row.slug + ' · ' + (row.category || 'Uncategorised') + ' · ' + chains })
        ] }),
        make('button', { cls: 'close', text: 'Close', attrs: { type: 'button' }, on: { click: closeDetail } })
      ] }),
      eq,
      make('p', { cls: 'check' + (formulaOk ? '' : ' bad'), text: note }),
      make('h3', { text: 'How to farm it' }),
      make('p', { cls: 'sub', text: 'These are the farm_steps written to board.json for this slug. The snapshot records no token here; that is the index, not proof none exists. Steps name a chain, a dollar size, a hold, a cost, and a time. They are a plan, not a promise of a drop.' }),
      steps
    );
    detailEl.scrollTop = 0;
  }

  function closeDetail() {
    state.open = null;
    detailEl.hidden = true;
    stageEl.classList.remove('open');
    paintBoard();
  }

  function paintComps() {
    var box = document.getElementById('comps');
    if (!box) return;
    var live = DATA.live || [];
    var body = make('tbody');
    live.forEach(function (row) {
      body.appendChild(make('tr', { kids: [
        make('td', { cls: 'name', kids: [make('b', { text: row.name }), make('span', { cls: 'sub', text: row.slug })] }),
        make('td', { text: row.category || 'Other' }),
        make('td', { cls: 'num', text: money(row.tvl_usd) }),
        make('td', { cls: 'num', text: money(row.mcap_usd) }),
        make('td', { cls: 'num', text: Number(row.raw_ratio).toFixed(3) }),
        make('td', { cls: 'num', text: Number(row.clipped_ratio).toFixed(3) })
      ] }));
    });
    box.replaceChildren(
      make('h2', { text: 'Live-token comps, kept off the board' }),
      make('p', { text: 'These protocols already record a token, with positive market cap and TVL. Bridge, liquid-staking, restaked-BTC, and CEX categories are left out of M. Each clipped ratio (0.03 to 3) feeds the median. They are not given a rank. Showing ' + live.length + ' of ' + DATA.live_comp_size + ' comps, largest market cap first. Global median M is ' + DATA.global_multiple + '.' }),
      make('div', { cls: 'table-wrap', kids: [make('table', { kids: [
        make('thead', { kids: [make('tr', { kids: [
          make('th', { text: 'Protocol' }),
          make('th', { text: 'Category' }),
          make('th', { cls: 'num', text: 'TVL' }),
          make('th', { cls: 'num', text: 'Market cap' }),
          make('th', { cls: 'num', text: 'Raw ratio' }),
          make('th', { cls: 'num', text: 'Clipped' })
        ] })] }),
        body
      ] })] })
    );
  }

  document.getElementById('q').addEventListener('input', function (ev) {
    state.q = ev.target.value;
    paintBoard();
  });
  document.getElementById('category').addEventListener('change', function (ev) {
    state.category = ev.target.value;
    paintBoard();
  });
  document.getElementById('chain').addEventListener('change', function (ev) {
    state.chain = ev.target.value;
    paintBoard();
  });
  document.querySelectorAll('.sets button').forEach(function (btn) {
    btn.addEventListener('click', function () {
      state.set = btn.getAttribute('data-set');
      paintFilters();
      paintBoard();
    });
  });
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && state.open) closeDetail();
  });

  readHash();
  paintFacts();
  paintFilters();
  paintBoard();
  paintComps();
  if (state.open) openDetail(state.open);
})();
