/* SLATEHOOD — share cards (window.BSHARE). Draws a 1200×630 PNG in the browser (no server, no upload) and shares it:
   the phone share sheet when it takes files, otherwise the PNG is saved and an X post opens with the text and link. */
(() => {
  'use strict';
  const W = 1200, H = 630, NEON = '#F8F3C6', INK = '#080808', PAPER = '#F8F3C6', MUTED = '#A3A08A', UP = '#3EE08F', DOWN = '#FF5A4E';
  let markImg = null;
  const mark = () => markImg || (markImg = new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = '/assets/img/mark.png'; }));
  async function fonts() { try { await Promise.all([document.fonts.load('600 64px Aspekta'), document.fonts.load('400 24px "JetBrains Mono"')]); } catch (e) {} }
  function fit(ctx, text, max, size, weight, family) {
    let s = size; ctx.font = `${weight} ${s}px ${family}`;
    while (ctx.measureText(text).width > max && s > 14) { s -= 2; ctx.font = `${weight} ${s}px ${family}`; }
    return s;
  }
  function wrap(ctx, text, x, y, max, lh, lines) {
    const words = String(text).split(/\s+/); let line = '', n = 0;
    for (const w of words) {
      const t = line ? line + ' ' + w : w;
      if (ctx.measureText(t).width > max && line) { ctx.fillText(line, x, y + n * lh); line = w; if (++n >= lines) return; } else line = t;
    }
    if (line && n < lines) ctx.fillText(line, x, y + n * lh);
  }
  // o = { kicker, big, sub, tone: 'up'|'down', stats: [[value, label]…] (≤3), body, foot }
  async function card(o) {
    await fonts();
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const x = c.getContext('2d');
    x.fillStyle = INK; x.fillRect(0, 0, W, H);
    const g = x.createRadialGradient(W * 0.86, H * 0.12, 20, W * 0.86, H * 0.12, 620); g.addColorStop(0, 'rgba(165, 139, 255,.20)'); g.addColorStop(1, 'rgba(165, 139, 255,0)');
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    x.strokeStyle = 'rgba(248, 243, 198, .06)'; x.lineWidth = 1;
    for (let i = 60; i < W; i += 60) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, H); x.stroke(); }
    for (let i = 60; i < H; i += 60) { x.beginPath(); x.moveTo(0, i); x.lineTo(W, i); x.stroke(); }
    // candles along the bottom
    let p = 470; x.globalAlpha = .55;
    for (let i = 0; i < 38; i++) { const up = Math.sin(i * 1.7) + Math.cos(i * .6) > 0, hgt = 18 + ((i * 37) % 46), nx = p + (up ? -hgt * .45 : hgt * .45); x.fillStyle = up ? UP : DOWN; x.fillRect(40 + i * 30, Math.min(p, nx) + 60, 14, Math.abs(nx - p) + 6); x.fillRect(46 + i * 30, Math.min(p, nx) + 50, 2, Math.abs(nx - p) + 26); p = Math.max(420, Math.min(520, nx)); }
    x.globalAlpha = 1;
    const m = await mark(); if (m) x.drawImage(m, 72, 64, 56, 56);
    x.fillStyle = PAPER; x.font = '600 30px Aspekta, sans-serif'; x.fillText('Slatehood', 142, 103);
    x.fillStyle = NEON; x.font = '600 22px Aspekta, sans-serif'; x.fillText(String(o.kicker || ''), 72, 180);
    x.fillStyle = o.tone === 'down' ? DOWN : o.tone === 'up' ? UP : PAPER;
    fit(x, o.big || '', 1050, 104, 600, 'Aspekta, sans-serif'); x.fillText(o.big || '', 70, 290);
    x.fillStyle = PAPER; fit(x, o.sub || '', 1050, 38, 500, 'Aspekta, sans-serif'); x.fillText(o.sub || '', 72, 345);
    if (o.body) { x.fillStyle = MUTED; x.font = '400 24px Aspekta, sans-serif'; wrap(x, o.body, 72, 392, 1050, 32, 2); }
    if (o.stats && o.stats.length) {
      o.stats.slice(0, 3).forEach(([v, l], i) => {
        const bx = 72 + i * 300, by = 392;
        x.fillStyle = 'rgba(10, 10, 10,.9)'; x.strokeStyle = 'rgba(248, 243, 198, .16)'; x.lineWidth = 1.5;
        x.beginPath(); x.roundRect ? x.roundRect(bx, by, 270, 96, 14) : x.rect(bx, by, 270, 96); x.fill(); x.stroke();
        x.fillStyle = PAPER; fit(x, String(v), 230, 40, 600, '"JetBrains Mono", monospace'); x.fillText(String(v), bx + 20, by + 50);
        x.fillStyle = MUTED; x.font = '400 18px "JetBrains Mono", monospace'; x.fillText(String(l), bx + 20, by + 80);
      });
    }
    x.fillStyle = 'rgba(10, 10, 10,.88)'; x.fillRect(0, H - 64, W, 64);
    x.fillStyle = NEON; x.font = '500 22px "JetBrains Mono", monospace'; x.fillText(o.foot || 'slatehood.xyz', 72, H - 24);
    x.fillStyle = MUTED; x.font = '400 18px "JetBrains Mono", monospace'; const r = 'read from Robinhood Chain · times in UTC'; x.fillText(r, W - 72 - x.measureText(r).width, H - 25);
    return new Promise((ok) => c.toBlob((b) => ok(b), 'image/png'));
  }
  // o = { text, url, blob, name }
  async function share(o) {
    const file = o.blob ? new File([o.blob], o.name || 'slatehood.png', { type: 'image/png' }) : null;
    try {
      if (file && navigator.canShare && navigator.canShare({ files: [file] }) && /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent)) { await navigator.share({ files: [file], text: o.text + ' ' + o.url }); return 'shared'; }
    } catch (e) { if (e && e.name === 'AbortError') return 'cancelled'; }
    if (file) { const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
    window.open('https://x.com/intent/post?text=' + encodeURIComponent(o.text) + '&url=' + encodeURIComponent(o.url), '_blank', 'noopener');
    if (window.BX && window.BX.toast) window.BX.toast(file ? 'Card saved. Attach it to your post on X.' : 'Opening X…');
    return 'intent';
  }
  window.BSHARE = { card, share };
})();
