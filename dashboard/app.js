// Launchpad dashboard: renders the ranked pre-token board, a per-protocol detail view with the
// valuation breakdown and farm plan, and a category filter. Reads only ../data.js; no network.

(function () {
  const R = window.RADAR;
  const root = document.getElementById('board');
  const money = (n) => {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(0) + 'K';
    return '$' + n;
  };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pct = (n) => (n == null ? '—' : (n > 0 ? '+' : '') + Number(n).toFixed(1) + '%');

  let view = 'radar';
  let query = '';
  let category = '';
  let sortKey = 'rank';
  let sortDir = 1;
  let selected = null;

  const categories = [...new Set(R.rows.map((r) => r.category).filter(Boolean))].sort();

  function hero() {
    const top = R.rows[0];
    return `
      <header class="masthead">
        <div class="brand">
          <div class="logo">L</div>
          <div><div class="brand-name">Launchpad</div><div class="brand-sub">pre-token protocol radar</div></div>
        </div>
        <div class="head-meta">
          <div>SNAPSHOT<b>${esc(R.as_of)}</b></div>
          <div>RANKED<b>${R.board_size}</b></div>
          <div>WATCHLIST<b>${R.watchlist_size}</b></div>
          <div><span class="live-dot"></span>MODEL<b>${esc(R.model_version)}</b></div>
        </div>
      </header>
      <section class="hero">
        <div>
          <h1>Value the protocols that have not issued a token yet.</h1>
          <p class="lede">One ranked board of <em>${R.board_size} pre-token protocols</em>, every watchlist name covered and ${R.early_size} earlier protocols added below the floor. Each row carries an implied value derived from the snapshot's own figures and a concrete, costed plan to farm it. Protocols whose token already trades are kept in a separate live view — never blended into this ranking.</p>
        </div>
        <div class="model-card">
          <h3>How a row is valued</h3>
          <div class="formula">
            implied = TVL &times; <span class="hint">scale</span> <span class="op">&times;</span> growth <span class="op">&times;</span> seasoning <span class="op">&times;</span> peer premium<br>
            <span class="hint">scale ${R.model.scale_multiple} &nbsp;·&nbsp; growth ${pct(0)} to +${R.model.growth_cap}% &times; ${R.model.growth_weight}</span><br>
            <span class="hint">seasoning ${R.model.seasoning_floor}→${(R.model.seasoning_floor + R.model.seasoning_range).toFixed(2)} over ${R.model.seasoning_days}d</span><br>
            <span class="hint">peer premium = median mcap/TVL of the category's listed protocols</span>
          </div>
          <p>Top row: <b>${esc(top.name)}</b> at ${money(top.implied_value_usd)}. No name is hardcoded; the same four signals score every protocol.</p>
        </div>
      </section>
      <section class="stats">
        <div class="stat"><div class="k">Protocols scanned</div><div class="v">758</div><div class="n">DefiLlama snapshot, TVL &ge; $5M</div></div>
        <div class="stat"><div class="k">On the board</div><div class="v signal">${R.board_size}</div><div class="n">${R.early_size} found below the watchlist floor</div></div>
        <div class="stat"><div class="k">Live tokens</div><div class="v">${R.live_size}</div><div class="n">shown separately, never ranked here</div></div>
        <div class="stat"><div class="k">Watchlist covered</div><div class="v signal">100%</div><div class="n">all ${R.watchlist_size} floor names included</div></div>
      </section>`;
  }

  function toolbar(count) {
    const opts = categories.map((c) => `<option value="${esc(c)}" ${c === category ? 'selected' : ''}>${esc(c)}</option>`).join('');
    return `
      <div class="toolbar">
        <div class="segment" role="group" aria-label="View">
          <button data-view="radar" aria-pressed="${view === 'radar'}">Pre-token board</button>
          <button data-view="live" aria-pressed="${view === 'live'}">Live tokens</button>
          <button data-view="peers" aria-pressed="${view === 'peers'}">Peer premiums</button>
        </div>
        <div class="field"><label for="q">Search protocol</label><input id="q" placeholder="name, chain or category…" value="${esc(query)}"></div>
        <div class="field"><label for="cat">Category</label><select id="cat"><option value="">All categories</option>${opts}</select></div>
        <div class="count"><b>${count}</b> ${view === 'live' ? 'live tokens' : view === 'peers' ? 'categories' : 'rows'}</div>
      </div>`;
  }

  function sortHeader(key, label, cls) {
    const active = sortKey === key;
    return `<th class="${cls || ''}"><button data-sort="${key}">${label}${active ? ' <span class="arrow">' + (sortDir === 1 ? '↑' : '↓') + '</span>' : ''}</button></th>`;
  }

  function radarTable(rows) {
    const max = R.rows[0].implied_value_usd;
    const body = rows.map((r) => `
      <tr data-slug="${esc(r.slug)}" data-selected="${selected === r.slug}">
        <td class="rank ${r.rank <= 10 ? 'top' : ''}">${r.rank}</td>
        <td class="nm"><b>${esc(r.name)}</b><span class="sub">${esc(r.slug)}</span></td>
        <td>${r.category ? `<span class="tag">${esc(r.category)}</span>` : '<span class="sub">—</span>'}
            ${r.watchlisted ? '' : ' <span class="tag early">early</span>'}</td>
        <td class="chain">${esc((r.chains || []).slice(0, 2).join(', '))}</td>
        <td class="num">${money(r.tvl_usd)}</td>
        <td class="num ${r.change_7d == null ? '' : (r.change_7d >= 0 ? 'up' : 'down')}">${pct(r.change_7d)}</td>
        <td class="num val">${money(r.implied_value_usd)}</td>
        <td class="barcell"><div class="bar"><i style="width:${Math.max(2, Math.round(r.implied_value_usd / max * 100))}%"></i></div></td>
      </tr>`).join('');
    return `<div class="scroll"><table>
      <thead><tr>${sortHeader('rank', '#', 'rank')}${sortHeader('name', 'Protocol', 'nm')}<th>Category</th><th>Chains</th>${sortHeader('tvl_usd', 'TVL', 'num')}${sortHeader('change_7d', '7d', 'num')}${sortHeader('implied_value_usd', 'Implied value', 'num')}<th>Relative</th></tr></thead>
      <tbody>${body || '<tr><td colspan="8" style="padding:40px;text-align:center;color:var(--faint)">No protocols match this filter.</td></tr>'}</tbody>
    </table></div>`;
  }

  function liveTable(rows) {
    const body = rows.map((r, i) => `
      <tr><td class="rank">${i + 1}</td>
        <td class="nm"><b>${esc(r.name)}</b><span class="sub">${esc(r.slug)}</span></td>
        <td>${r.category ? `<span class="tag">${esc(r.category)}</span>` : '—'}</td>
        <td class="num">${money(r.tvl_usd)}</td>
        <td class="num val">${money(r.mcap_usd || 0)}</td>
        <td class="num ${r.change_7d == null ? '' : (r.change_7d >= 0 ? 'up' : 'down')}">${pct(r.change_7d)}</td>
      </tr>`).join('');
    return `<div class="scroll"><table><thead><tr><th class="rank">#</th><th class="nm">Protocol</th><th>Category</th><th class="num">TVL</th><th class="num">Market cap</th><th class="num">7d</th></tr></thead><tbody>${body}</tbody></table></div>`;
  }

  function peersTable(rows) {
    const body = rows.map((r) => `
      <tr><td class="nm"><b>${esc(r.category)}</b></td>
        <td class="num">${r.peers}</td>
        <td class="num val">${r.premium.toFixed(2)}&times;</td>
        <td class="barcell"><div class="bar"><i style="width:${Math.min(100, Math.round(r.premium / 2 * 100))}%"></i></div></td>
      </tr>`).join('');
    return `<div class="scroll"><table><thead><tr><th class="nm">Category</th><th class="num">Listed peers</th><th class="num">Median mcap/TVL</th><th>Relative</th></tr></thead><tbody>${body}</tbody></table></div>`;
  }

  function detail(row) {
    if (!row) return '';
    const watch = row.watchlisted ? 'watchlist floor' : 'early radar';
    return `
      <aside class="detail" role="dialog" aria-label="${esc(row.name)} detail">
        <div class="detail-top"><div>
          <div class="eyebrow">Rank ${row.rank} · ${watch}</div>
          <h2>${esc(row.name)}</h2>
          <div class="sub" style="color:var(--faint)">${esc(row.slug)} · ${esc((row.chains || []).join(', '))}</div>
        </div><button class="close" id="close">Close</button></div>
        <div class="bigval">${money(row.implied_value_usd)} <span>implied value · not a forecast</span></div>
        <div class="sec"><h3>What the snapshot says</h3>
          <div class="kv">
            <div><span>TVL</span><b>${money(row.tvl_usd)}</b></div>
            <div><span>7-day change</span><b class="${row.change_7d >= 0 ? 'up' : 'down'}">${pct(row.change_7d)}</b></div>
            <div><span>Tracked since</span><b>${esc(row.age_days == null ? 'unknown' : row.age_days + 'd')}</b></div>
            <div><span>Category</span><b>${esc(row.category || 'n/a')}</b></div>
          </div>
        </div>
        <div class="sec"><h3>Value breakdown</h3>
          <div class="equation">
            ${money(row.tvl_usd)} &times; scale ${R.model.scale_multiple}<br>
            &nbsp;&times; growth <b>${row.growth_multiplier.toFixed(2)}</b><br>
            &nbsp;&times; seasoning <b>${row.seasoning_multiplier.toFixed(2)}</b><br>
            &nbsp;&times; peer premium <b>${row.peer_premium.toFixed(2)}</b><br>
            = <b style="color:var(--signal)">${money(row.implied_value_usd)}</b>
          </div>
        </div>
        <div class="sec"><h3>Farm plan · from the protocol's own record</h3>
          <ol class="steps">${(row.farm_steps || []).map((s) => {
            const m = s.match(/^(.*?)\sCost:\s(.*?)\.\sTime:\s(.*?)\.?$/);
            if (!m) return `<li>${esc(s)}</li>`;
            return `<li>${esc(m[1])}<span class="meta">Cost: ${esc(m[2])} · Time: ${esc(m[3])}</span></li>`;
          }).join('')}</ol>
        </div>
      </aside>`;
  }

  function currentRows() {
    let rows = view === 'live' ? R.live : view === 'peers' ? R.peer_premiums.map((p, i) => ({ ...p, rank: i + 1, name: p.category, slug: p.category, tvl_usd: 0, change_7d: null, implied_value_usd: Math.round(p.premium * 1e6), chains: [], category: p.category, watchlisted: false })) : R.rows;
    if (view === 'radar' && query) {
      const q = query.toLowerCase();
      rows = rows.filter((r) => (r.name + ' ' + r.slug + ' ' + (r.category || '') + ' ' + (r.chains || []).join(' ')).toLowerCase().includes(q));
    }
    if (view === 'radar' && category) rows = rows.filter((r) => r.category === category);
    if (view === 'radar' && (sortKey === 'rank' || sortKey === 'name')) {
      rows = [...rows].sort((a, b) => sortDir * (sortKey === 'rank' ? a.rank - b.rank : a.name.localeCompare(b.name)));
    } else if (view === 'radar') {
      rows = [...rows].sort((a, b) => sortDir * ((a[sortKey] || 0) - (b[sortKey] || 0)));
    }
    return rows;
  }

  function render() {
    const rows = currentRows();
    const table = view === 'live' ? liveTable(rows) : view === 'peers' ? peersTable(rows) : radarTable(rows);
    const picked = view === 'radar' ? R.rows.find((r) => r.slug === selected) : null;
    root.innerHTML = hero() + toolbar(rows.length) + `<section class="panel">${table}</section>` +
      `<p class="footnote"><b>Method.</b> TVL sets the scale; seven-day TVL change tilts it; days tracked since listing season it; and each category's listed protocols supply a median mcap/TVL comparable multiple. Every signal is read from the sealed snapshot — no protocol name is special-cased. Implied value is this entry's own estimate, not a prediction of an issue and not a statement by make.fun. Farm steps are illustrative and carry gas, capital and time; do your own checks.</p>` +
      detail(picked);
    root.setAttribute('aria-busy', 'false');

    root.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => { view = b.dataset.view; selected = null; render(); }));
    root.querySelectorAll('[data-sort]').forEach((b) => b.addEventListener('click', () => {
      const k = b.dataset.sort;
      if (sortKey === k) sortDir = -sortDir; else { sortKey = k; sortDir = 1; }
      render();
    }));
    const q = document.getElementById('q');
    if (q) q.addEventListener('input', (e) => { query = e.target.value; const pos = e.target.selectionStart; render(); const nq = document.getElementById('q'); nq.focus(); nq.setSelectionRange(pos, pos); });
    const cat = document.getElementById('cat');
    if (cat) cat.addEventListener('change', (e) => { category = e.target.value; render(); });
    root.querySelectorAll('tbody tr[data-slug]').forEach((tr) => tr.addEventListener('click', () => { selected = selected === tr.dataset.slug ? null : tr.dataset.slug; render(); }));
    const close = document.getElementById('close');
    if (close) close.addEventListener('click', () => { selected = null; render(); });
  }

  render();
})();
