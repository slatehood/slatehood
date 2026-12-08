/* SLATEHOOD app — charts (window.BCH), no library:
   spark()   tiny SVG equity line for the board;
   line()    responsive SVG lines (equity vs hold) with a hover crosshair + tooltip;
   candles() canvas candlesticks for a Lighter market: volume, last-price line, crosshair, trade markers, optional EMA lines;
   hist()    SVG histogram (1,000 random traders) with a marker for the rule.
   Up green / down red are used for price only; ember + amber are the brand lines. */
(() => {
  'use strict';
  const X = window.BX, { esc } = X;
  const COL = { ember: '#F8F3C6', amber: '#F8F3C6', cream: '#F8F3C6', muted: '#A3A08A', up: '#3EE08F', down: '#FF5A4E', grid: 'rgba(248, 243, 198, .06)', axis: 'rgba(248, 243, 198, .42)' };
  let uid = 0;

  /* ---------- sparkline ---------- */
  function spark(vals, o = {}) {
    vals = (vals || []).filter(Number.isFinite);
    const w = o.w || 120, h = o.h || 34, pad = 2;
    if (vals.length < 2) return `<svg class="bx-spark is-empty" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true"><path d="M2 ${h / 2}H${w - 2}" stroke="${COL.muted}" stroke-opacity=".35" stroke-dasharray="3 4"/></svg>`;
    const base = o.base != null ? o.base : vals[0];
    let mn = Math.min(...vals, base), mx = Math.max(...vals, base); if (mx - mn < 1e-9) { mx += 1; mn -= 1; }
    const x = (i) => pad + (i / (vals.length - 1)) * (w - pad * 2), y = (v) => pad + (1 - (v - mn) / (mx - mn)) * (h - pad * 2);
    const d = vals.map((v, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1)).join('');
    const last = vals[vals.length - 1], c = last >= base ? COL.up : COL.down, id = 'sp' + ++uid;
    return `<svg class="bx-spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c}" stop-opacity=".28"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></linearGradient></defs>
      <path d="M${pad} ${y(base).toFixed(1)}H${w - pad}" stroke="${COL.cream}" stroke-opacity=".14" stroke-dasharray="2 3"/>
      <path d="${d}L${x(vals.length - 1).toFixed(1)} ${h}L${pad} ${h}Z" fill="url(#${id})"/><path d="${d}" fill="none" stroke="${c}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>`;
  }

  /* ---------- line chart (SVG, responsive) ---------- */
  // series: [{ name, color, values:[{t, v}], area?: bool, dash?: bool }]
  function line(el, series, o = {}) {
    if (!el) return;
    const fmt = o.fmt || ((v) => X.usd(v, 0)), tfmt = o.tfmt || X.day;
    const draw = () => {
      const W = Math.max(260, el.clientWidth || 600), Hh = o.h || (W < 520 ? 200 : 260);
      const L = W < 520 ? 8 : 12, R = W < 520 ? 52 : 64, T = 12, B = 26;
      const all = series.flatMap((s) => s.values.filter((p) => Number.isFinite(p.v)));
      if (all.length < 2) { el.innerHTML = X.empty({ icon: X.I.pulse, title: o.emptyTitle || 'No curve yet', text: o.emptyText || 'The curve starts after the first hourly tick.' }); return; }
      const t0 = Math.min(...all.map((p) => p.t)), t1 = Math.max(...all.map((p) => p.t));
      let mn = Math.min(...all.map((p) => p.v)), mx = Math.max(...all.map((p) => p.v));
      if (o.base != null) { mn = Math.min(mn, o.base); mx = Math.max(mx, o.base); }
      const padv = (mx - mn) * 0.08 || Math.abs(mx) * 0.01 || 1; mn -= padv; mx += padv;
      const x = (t) => L + ((t - t0) / Math.max(1, t1 - t0)) * (W - L - R), y = (v) => T + (1 - (v - mn) / (mx - mn)) * (Hh - T - B);
      const ticks = 4, grid = [];
      for (let i = 0; i <= ticks; i++) { const v = mn + ((mx - mn) * i) / ticks; grid.push(`<path d="M${L} ${y(v).toFixed(1)}H${W - R}" stroke="${COL.grid}"/><text x="${W - R + 8}" y="${(y(v) + 4).toFixed(1)}" class="bx-ax">${esc(fmt(v))}</text>`); }
      const xt = []; const nX = W < 520 ? 3 : 5;
      for (let i = 0; i <= nX; i++) { const t = t0 + ((t1 - t0) * i) / nX; const d = new Date(t); xt.push(`<text x="${x(t).toFixed(1)}" y="${Hh - 6}" class="bx-ax" text-anchor="${i === 0 ? 'start' : i === nX ? 'end' : 'middle'}">${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]} ${d.getUTCDate()}</text>`); }
      const paths = series.map((s, si) => {
        const pts = s.values.filter((p) => Number.isFinite(p.v)); if (pts.length < 2) return '';
        const d = pts.map((p, i) => (i ? 'L' : 'M') + x(p.t).toFixed(1) + ' ' + y(p.v).toFixed(1)).join('');
        const gid = 'lg' + ++uid;
        const area = s.area ? `<defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${s.color}" stop-opacity=".26"/><stop offset="1" stop-color="${s.color}" stop-opacity="0"/></linearGradient></defs><path d="${d}L${x(pts[pts.length - 1].t).toFixed(1)} ${Hh - B}L${x(pts[0].t).toFixed(1)} ${Hh - B}Z" fill="url(#${gid})"/>` : '';
        const lp = pts[pts.length - 1];
        return `${area}<path class="bx-ln${s.dash ? ' is-dash' : ''}" d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.width || (si ? 1.4 : 2)}" ${s.dash ? 'stroke-dasharray="4 4"' : ''} stroke-linejoin="round" stroke-linecap="round"/><circle cx="${x(lp.t).toFixed(1)}" cy="${y(lp.v).toFixed(1)}" r="${si ? 2.5 : 3.5}" fill="${s.color}"/>`;
      }).join('');
      const base = o.base != null ? `<path d="M${L} ${y(o.base).toFixed(1)}H${W - R}" stroke="${COL.cream}" stroke-opacity=".22" stroke-dasharray="2 4"/>` : '';
      el.innerHTML = `<div class="bx-chartbox"><svg class="bx-line" viewBox="0 0 ${W} ${Hh}" width="${W}" height="${Hh}" role="img" aria-label="${esc(o.label || 'Chart')}">${grid.join('')}${xt.join('')}${base}${paths}<g class="bx-hair" hidden><path d="M0 ${T}V${Hh - B}" stroke="${COL.cream}" stroke-opacity=".3"/></g></svg><div class="bx-tip" hidden></div></div>`;
      const svg = el.querySelector('svg'), hair = svg.querySelector('.bx-hair'), tip = el.querySelector('.bx-tip');
      const main = series[0].values.filter((p) => Number.isFinite(p.v));
      const move = (ev) => {
        const r = svg.getBoundingClientRect(), px = ((ev.clientX - r.left) / r.width) * W;
        if (px < L || px > W - R) { hair.setAttribute('hidden', ''); tip.hidden = true; return; }
        const t = t0 + ((px - L) / (W - L - R)) * (t1 - t0);
        let best = main[0]; for (const p of main) if (Math.abs(p.t - t) < Math.abs(best.t - t)) best = p;
        hair.removeAttribute('hidden'); hair.setAttribute('transform', `translate(${x(best.t).toFixed(1)} 0)`);
        const rows = series.map((s) => { let b = null; for (const p of s.values) if (!b || Math.abs(p.t - best.t) < Math.abs(b.t - best.t)) b = p; return b && Number.isFinite(b.v) ? `<span><i style="background:${s.color}"></i>${esc(s.name)} <b>${esc(fmt(b.v))}</b></span>` : ''; }).join('');
        tip.innerHTML = `<small>${esc(tfmt(best.t))} UTC</small>${rows}`; tip.hidden = false;
        const tx = (x(best.t) / W) * r.width; tip.style.left = Math.min(r.width - tip.offsetWidth - 4, Math.max(4, tx + 12)) + 'px';
      };
      svg.addEventListener('pointermove', move); svg.addEventListener('pointerleave', () => { hair.setAttribute('hidden', ''); tip.hidden = true; });
    };
    draw();
    if (!el._ro) { let w0 = el.clientWidth; el._ro = new ResizeObserver(() => { if (Math.abs(el.clientWidth - w0) > 8) { w0 = el.clientWidth; el._draw && el._draw(); } }); el._ro.observe(el); }
    el._draw = draw;
  }

  /* ---------- candlesticks (canvas) ---------- */
  function emaOf(vals, n) { const k = 2 / (n + 1); let e = null; return vals.map((v) => (e = e == null ? v : v * k + e * (1 - k))); }
  function candles(el, data, o = {}) {
    if (!el) return null;
    const st = { data: data || [], marks: o.marks || [], ema: o.ema || [], hover: -1 };
    el.innerHTML = '<div class="bx-cc"><canvas></canvas><div class="bx-cc__tip" hidden></div></div>';
    const cv = el.querySelector('canvas'), tip = el.querySelector('.bx-cc__tip'), ctx = cv.getContext('2d');
    let W = 0, H = 0, geo = null;
    function size() { const r = el.getBoundingClientRect(); W = Math.max(240, r.width); H = o.h || (W < 520 ? 240 : 320); const d = Math.min(2, devicePixelRatio || 1); cv.width = Math.round(W * d); cv.height = Math.round(H * d); cv.style.width = W + 'px'; cv.style.height = H + 'px'; ctx.setTransform(d, 0, 0, d, 0, 0); }
    function draw() {
      const D = st.data; ctx.clearRect(0, 0, W, H);
      if (!D.length) return;
      let R = W < 520 ? 54 : 66; const T = 10, B = 22, VH = Math.round((H - T - B) * 0.18);
      const PH = H - T - B - VH - 6;
      const n = D.length; let cw = 0;
      let mn = Infinity, mx = -Infinity, vmax = 0;
      for (const c of D) { mn = Math.min(mn, c.l); mx = Math.max(mx, c.h); vmax = Math.max(vmax, c.v || 0); }
      const lines = st.ema.map((k) => ({ k, v: emaOf(D.map((c) => c.c), k) }));
      for (const l of lines) for (const v of l.v.slice(Math.min(l.k, n - 1))) { mn = Math.min(mn, v); mx = Math.max(mx, v); }
      const pv = (mx - mn) * 0.06 || mx * 0.01 || 1; mn -= pv; mx += pv;
      ctx.font = '600 11px ' + (getComputedStyle(el).getPropertyValue('--mono') || 'ui-monospace, monospace');
      R = Math.max(R, Math.ceil(Math.max(ctx.measureText(X.price(mx)).width, ctx.measureText(X.price(D[D.length - 1].c)).width) + 16));
      cw = (W - R - 6) / n;
      const y = (v) => T + (1 - (v - mn) / (mx - mn)) * PH, xc = (i) => 3 + i * cw + cw / 2;
      geo = { n, cw, y, xc, R, T, PH, mn, mx };
      ctx.font = '11px ' + (getComputedStyle(el).getPropertyValue('--mono') || 'ui-monospace, monospace');
      ctx.textBaseline = 'middle';
      for (let i = 0; i <= 4; i++) { const v = mn + ((mx - mn) * i) / 4, yy = Math.round(y(v)) + 0.5; ctx.strokeStyle = COL.grid; ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(W - R, yy); ctx.stroke(); ctx.fillStyle = COL.axis; ctx.fillText(X.price(v), W - R + 6, yy); }
      // time labels (UTC day/hour)
      ctx.fillStyle = COL.axis; const every = Math.max(1, Math.round(n / (W < 520 ? 3 : 6)));
      for (let i = 0; i < n; i += every) { const d = new Date(D[i].t); const s = d.getUTCHours() === 0 || every >= 24 ? `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]} ${d.getUTCDate()}` : String(d.getUTCHours()).padStart(2, '0') + ':00'; ctx.fillText(s, Math.max(0, xc(i) - 14), H - 10); }
      // volume
      for (let i = 0; i < n; i++) { const c = D[i], h = vmax ? ((c.v || 0) / vmax) * VH : 0; ctx.fillStyle = c.c >= c.o ? 'rgba(59, 227, 106,.18)' : 'rgba(255, 107, 87,.18)'; ctx.fillRect(xc(i) - Math.max(1, cw * 0.32), H - B - h, Math.max(1, cw * 0.64), h); }
      // candles
      const bw = Math.max(1, Math.min(14, cw * 0.62));
      for (let i = 0; i < n; i++) {
        const c = D[i], up = c.c >= c.o, col = up ? COL.up : COL.down, x0 = Math.round(xc(i)) + 0.5;
        ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x0, y(c.h)); ctx.lineTo(x0, y(c.l)); ctx.stroke();
        const yo = y(c.o), yc = y(c.c), top = Math.min(yo, yc), hh = Math.max(1, Math.abs(yc - yo));
        ctx.fillStyle = up ? col : col; ctx.globalAlpha = up ? 0.92 : 0.92; ctx.fillRect(x0 - bw / 2, top, bw, hh); ctx.globalAlpha = 1;
      }
      // EMA lines
      const ec = [COL.amber, COL.ember, COL.cream];
      lines.forEach((l, li) => { ctx.strokeStyle = ec[li % 3]; ctx.globalAlpha = 0.85; ctx.lineWidth = 1.4; ctx.beginPath(); l.v.forEach((v, i) => { if (i < Math.min(l.k, n - 1)) return; const p = [xc(i), y(v)]; i === Math.min(l.k, n - 1) ? ctx.moveTo(...p) : ctx.lineTo(...p); }); ctx.stroke(); ctx.globalAlpha = 1; });
      // trade markers
      for (const m of st.marks) {
        const i = D.findIndex((c) => c.t === m.t); if (i < 0) continue;
        const x0 = xc(i), buy = m.side === 'buy', yy = buy ? y(D[i].l) + 9 : y(D[i].h) - 9;
        ctx.fillStyle = buy ? COL.amber : COL.ember; ctx.beginPath();
        if (buy) { ctx.moveTo(x0, yy - 5); ctx.lineTo(x0 - 5, yy + 4); ctx.lineTo(x0 + 5, yy + 4); } else { ctx.moveTo(x0, yy + 5); ctx.lineTo(x0 - 5, yy - 4); ctx.lineTo(x0 + 5, yy - 4); }
        ctx.closePath(); ctx.fill();
      }
      // last price
      const last = D[n - 1], ly = Math.round(y(last.c)) + 0.5, lc = last.c >= last.o ? COL.up : COL.down;
      ctx.setLineDash([3, 3]); ctx.strokeStyle = lc; ctx.globalAlpha = 0.7; ctx.beginPath(); ctx.moveTo(0, ly); ctx.lineTo(W - R, ly); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
      ctx.fillStyle = lc; const lw = R - 4; ctx.fillRect(W - R + 2, ly - 9, lw, 18); ctx.fillStyle = '#080808'; ctx.font = '600 11px ' + (getComputedStyle(el).getPropertyValue('--mono') || 'ui-monospace, monospace'); ctx.fillText(X.price(last.c), W - R + 6, ly);
      // crosshair
      if (st.hover >= 0 && st.hover < n) { const x0 = Math.round(xc(st.hover)) + 0.5; ctx.strokeStyle = 'rgba(248, 243, 198, .28)'; ctx.beginPath(); ctx.moveTo(x0, T); ctx.lineTo(x0, H - B); ctx.stroke(); }
    }
    function hover(ev) {
      if (!geo || !st.data.length) return;
      const r = cv.getBoundingClientRect(), px = ev.clientX - r.left;
      const i = Math.max(0, Math.min(geo.n - 1, Math.floor((px - 3) / geo.cw)));
      st.hover = i; draw();
      const c = st.data[i], ch = ((c.c - c.o) / c.o) * 100;
      tip.innerHTML = `<small>${esc(X.utc(c.t))}</small><span>O <b>${X.price(c.o)}</b> H <b>${X.price(c.h)}</b></span><span>L <b>${X.price(c.l)}</b> C <b class="${ch >= 0 ? 'bx-up' : 'bx-down'}">${X.price(c.c)}</b></span>`;
      tip.hidden = false; tip.style.left = Math.min(r.width - tip.offsetWidth - 6, Math.max(6, px + 14)) + 'px';
    }
    cv.addEventListener('pointermove', hover); cv.addEventListener('pointerleave', () => { st.hover = -1; tip.hidden = true; draw(); });
    size(); draw();
    const ro = new ResizeObserver(() => { const w = el.getBoundingClientRect().width; if (Math.abs(w - W) > 4) { size(); draw(); } }); ro.observe(el);
    return { set(d, m) { st.data = d || []; if (m) st.marks = m; draw(); }, marks(m) { st.marks = m || []; draw(); }, ema(k) { st.ema = k || []; draw(); }, dispose() { ro.disconnect(); } };
  }

  /* ---------- histogram ---------- */
  // values: array of returns (%) of the random traders (or {bins:[{x0,x1,n}]}); mark: the rule's return; hold: buy-and-hold
  function hist(el, values, mark, o = {}) {
    if (!el) return;
    let bins = values && values.bins;
    if (!bins) {
      const v = (values || []).filter(Number.isFinite); if (!v.length) { el.innerHTML = ''; return; }
      let mn = Math.min(...v, mark), mx = Math.max(...v, mark); if (mx - mn < 1e-6) { mx += 1; mn -= 1; }
      const k = 28, w = (mx - mn) / k; bins = Array.from({ length: k }, (_, i) => ({ x0: mn + i * w, x1: mn + (i + 1) * w, n: 0 }));
      for (const x of v) bins[Math.min(k - 1, Math.floor((x - mn) / w))].n++;
    }
    const W = 520, H = 120, B = 20, top = Math.max(...bins.map((b) => b.n)) || 1;
    const x0 = Math.min(bins[0].x0, mark, o.hold != null ? o.hold : Infinity), x1 = Math.max(bins[bins.length - 1].x1, mark, o.hold != null ? o.hold : -Infinity);
    const x = (v) => 6 + ((v - x0) / (x1 - x0 || 1)) * (W - 12);
    const bars = bins.map((b) => { const h = (b.n / top) * (H - B - 18); return `<rect x="${x(b.x0) + 0.5}" y="${H - B - h}" width="${Math.max(1, x(b.x1) - x(b.x0) - 1)}" height="${h}" rx="1.5" fill="${b.x1 <= mark ? 'rgba(160, 178, 168,.45)' : 'rgba(160, 178, 168,.2)'}"/>`; }).join('');
    const mk = (v, c, t, up) => `<path d="M${x(v)} 14V${H - B}" stroke="${c}" stroke-width="2"/><text x="${Math.min(W - 4, Math.max(4, x(v)))}" y="10" text-anchor="${x(v) > W * 0.8 ? 'end' : x(v) < W * 0.2 ? 'start' : 'middle'}" class="bx-ax" fill="${c}" style="fill:${c}">${esc(t)}</text>`;
    el.innerHTML = `<svg class="bx-hist" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${esc(o.label || 'Random traders')}">${bars}${o.hold != null ? mk(o.hold, COL.muted, 'hold ' + X.pct(o.hold), 0) : ''}${mk(mark, COL.amber, (o.markLabel || 'your rule') + ' ' + X.pct(mark), 1)}<text x="6" y="${H - 4}" class="bx-ax">${esc(X.pct(x0))}</text><text x="${W - 6}" y="${H - 4}" class="bx-ax" text-anchor="end">${esc(X.pct(x1))}</text></svg>`;
  }

  window.BCH = { COL, spark, line, candles, hist, emaOf };
})();
