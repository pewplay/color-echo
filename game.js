// ================================================================
//  COLOR ECHO — PewPlay
//  @bg #15161c
//  @accent #36c46b
//  @files art.js
//  Gioco di memoria su un giocattolo elettronico rotondo: i tasti di
//  plastica si illuminano e suonano in sequenza, tu la ripeti.
//  Modalità classica o al contrario, 4 o 6 tasti.
// ================================================================
(function () {
  'use strict';
  const { clamp, sfx, store, lerp, rand } = PP;
  const A = PP.art;
  const GAME_ID = 'color-echo';
  const PADS4 = [{ c: '#1fa34a', l: '#7dff9c', f: 329.6 }, { c: '#c81e28', l: '#ff7a7a', f: 220.0 }, { c: '#2a5fd0', l: '#8ab8ff', f: 164.8 }, { c: '#e8b40e', l: '#fff07a', f: 277.2 }];
  const PADS6 = [{ c: '#1fa34a', l: '#7dff9c', f: 392 }, { c: '#c81e28', l: '#ff7a7a', f: 329.6 }, { c: '#8a3ac8', l: '#d8a0ff', f: 277.2 }, { c: '#2a5fd0', l: '#8ab8ff', f: 220 }, { c: '#e8b40e', l: '#fff07a', f: 164.8 }, { c: '#e86a14', l: '#ffb27a', f: 130.8 }];

  let padsOpt = 0, modeOpt = 0, auto = false, frozen = false;
  let G = null, geo = {};

  const pads = () => (padsOpt ? PADS6 : PADS4);
  function newGame() {
    G = { seq: [], step: 0, phase: 'intro', t: 0.9, lit: -1, litT: 0, input: [], score: 0, over: false, flash: 0, pressed: -1, wrong: -1 };
  }
  function prep() { newGame(); }
  function start() { prep(); store.set('played', store.get('played', 0) + 1); }
  const key = () => `best${padsOpt}${modeOpt}`;

  function tone(i, d = 0.35) { sfx.tone(pads()[i].f, d, 'triangle', 0.18); sfx.tone(pads()[i].f * 2, d * 0.6, 'sine', 0.05); }
  function addStep() { G.seq.push(Math.floor(Math.random() * pads().length)); G.step = 0; G.phase = 'show'; G.t = 0.7; }
  function speed() { const n = G.seq.length; return n < 5 ? 0.62 : n < 9 ? 0.5 : n < 13 ? 0.4 : 0.32; }
  function expected() { const s = modeOpt ? G.seq.slice().reverse() : G.seq; return s[G.input.length]; }
  function press(i) {
    if (G.phase !== 'input') return;
    G.lit = i; G.litT = 0.22; G.pressed = i;
    if (i !== expected()) {
      G.wrong = i; G.phase = 'fail'; G.t = 1.4;
      sfx.tone(90, 0.7, 'sawtooth', 0.15); sfx.tone(95, 0.7, 'square', 0.08);
      return;
    }
    tone(i, 0.25);
    G.input.push(i);
    if (G.input.length === G.seq.length) {
      G.score = G.seq.length; G.phase = 'good'; G.t = 0.8; G.flash = 0.5;
      if (G.seq.length % 5 === 0) sfx.win();
    }
  }
  function end() {
    G.over = true; G.phase = 'done';
    const best = store.get(key(), 0), rec = G.score > best; if (rec) store.set(key(), G.score);
    PP.game.overDelay = 300;
    PP.result({ title: rec ? 'New record!' : 'Echo broken', score: G.score, label: 'steps remembered', record: rec && best > 0, best: Math.max(best, G.score), stats: [{ label: 'Pads', value: pads().length }, { label: 'Mode', value: modeOpt ? 'Reverse' : 'Classic' }] });
  }

  function update(dt) {
    if (!G) return;
    if (frozen) return;
    G.litT -= dt; if (G.litT <= 0 && G.phase !== 'show') G.lit = -1;
    G.flash = Math.max(0, G.flash - dt);
    if (G.over) return;
    G.t -= dt;
    if (G.phase === 'intro' && G.t <= 0) addStep();
    else if (G.phase === 'show') {
      if (G.t <= 0) {
        if (G.lit >= 0) { G.lit = -1; G.step++; G.t = speed() * 0.35; if (G.step >= G.seq.length) { G.phase = 'input'; G.input = []; G.t = 0; } }
        else { G.lit = G.seq[G.step]; tone(G.lit, speed() * 0.8); G.t = speed() * 0.75; }
      }
    } else if (G.phase === 'input' && auto) {
      if (G.t <= 0) { press(expected()); G.t = 0.35; }
    } else if (G.phase === 'good' && G.t <= 0) addStep();
    else if (G.phase === 'fail' && G.t <= 0) end();
  }

  // ── DISEGNO ─────────────────────────────────────
  function layout() {
    const W = PP.W, H = PP.H, R = Math.min(W * 0.44, (H - 110) * 0.47);
    geo = { W, H, R, cx: W / 2, cy: 60 + (H - 80) / 2 };
  }
  function padPath(ctx, i, n, R, inner, gap) {
    const a0 = -Math.PI / 2 - Math.PI / n + i * Math.PI * 2 / n, a1 = a0 + Math.PI * 2 / n;
    const ga = gap / R, gi = gap / inner;
    ctx.beginPath(); ctx.arc(0, 0, R, a0 + ga, a1 - ga); ctx.arc(0, 0, inner, a1 - gi, a0 + gi, true); ctx.closePath();
  }
  function bodySprite(c, S) {
    const R = S / 2 * 0.96, cx = S / 2, cy = S / 2;
    // guscio di plastica scura con bordo stampato
    const g = c.createRadialGradient(cx - R * 0.3, cy - R * 0.4, R * 0.2, cx, cy, R);
    g.addColorStop(0, '#3a3c44'); g.addColorStop(0.8, '#1d1e24'); g.addColorStop(1, '#0c0c10');
    c.fillStyle = g; c.beginPath(); c.arc(cx, cy, R, 0, 7); c.fill();
    c.strokeStyle = 'rgba(255,255,255,.12)'; c.lineWidth = R * 0.012; c.beginPath(); c.arc(cx, cy, R * 0.985, Math.PI * 1.05, Math.PI * 1.85); c.stroke();
    c.strokeStyle = 'rgba(0,0,0,.5)'; c.lineWidth = R * 0.02; c.beginPath(); c.arc(cx, cy, R * 0.93, 0, 7); c.stroke();
    // texture plastica opaca
    c.save(); c.beginPath(); c.arc(cx, cy, R, 0, 7); c.clip();
    const r = A.rng(5); for (let i = 0; i < S * S / 25; i++) { c.fillStyle = r() < 0.5 ? 'rgba(255,255,255,.025)' : 'rgba(0,0,0,.05)'; c.fillRect(r() * S, r() * S, 1.5, 1.5); }
    c.restore();
    // viti
    for (let k = 0; k < 4; k++) { const a = Math.PI / 4 + k * Math.PI / 2, x = cx + Math.cos(a) * R * 0.955, y = cy + Math.sin(a) * R * 0.955; c.fillStyle = '#5a5c64'; c.beginPath(); c.arc(x, y, R * 0.022, 0, 7); c.fill(); c.strokeStyle = '#26272c'; c.lineWidth = R * 0.008; c.beginPath(); c.moveTo(x - R * 0.014, y - R * 0.006); c.lineTo(x + R * 0.014, y + R * 0.006); c.stroke(); }
  }
  function drawPad(ctx, i, n, R, inner, lit, pressed) {
    const p = pads()[i], a = -Math.PI / 2 + i * Math.PI * 2 / n, mx = Math.cos(a) * (R + inner) / 2, my = Math.sin(a) * (R + inner) / 2;
    ctx.save();
    const sink = pressed ? R * 0.012 : 0; ctx.translate(sink, sink);
    // ombra interna del vano
    padPath(ctx, i, n, R, inner, R * 0.035); ctx.fillStyle = '#060608'; ctx.fill();
    ctx.translate(-R * 0.006, -R * 0.008);
    padPath(ctx, i, n, R * 0.985, inner * 1.02, R * 0.04);
    const base = lit ? p.l : p.c;
    const g = ctx.createRadialGradient(mx - R * 0.15, my - R * 0.2, R * 0.05, mx, my, R * 0.75);
    g.addColorStop(0, A.shade(base, lit ? 0.35 : 0.18)); g.addColorStop(0.6, base); g.addColorStop(1, A.shade(base, lit ? -0.15 : -0.45));
    ctx.fillStyle = g; ctx.fill();
    // plastica traslucida: righe di diffusione e riflesso
    ctx.save(); ctx.clip();
    ctx.globalAlpha = lit ? 0.12 : 0.06; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1;
    for (let r = inner; r < R; r += R * 0.035) { ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.stroke(); }
    ctx.globalAlpha = 1;
    const hl = ctx.createLinearGradient(0, -R, 0, R * 0.2); hl.addColorStop(0, 'rgba(255,255,255,.28)'); hl.addColorStop(0.5, 'rgba(255,255,255,0)'); ctx.fillStyle = hl; ctx.fillRect(-R, -R, R * 2, R * 2);
    if (lit) { const lg = ctx.createRadialGradient(mx, my, 0, mx, my, R * 0.6); lg.addColorStop(0, 'rgba(255,255,255,.55)'); lg.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = lg; ctx.fillRect(-R, -R, R * 2, R * 2); }
    ctx.restore();
    ctx.strokeStyle = A.alpha(A.shade(base, 0.5), 0.5); ctx.lineWidth = R * 0.008; ctx.stroke();
    ctx.restore();
    if (lit) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; A.glow(ctx, mx, my, R * 0.7, p.l, 0.45); ctx.restore(); }
  }
  function hub(ctx, inner) {
    const R = inner * 0.92;
    const g = ctx.createRadialGradient(-R * 0.3, -R * 0.4, R * 0.1, 0, 0, R); g.addColorStop(0, '#45474f'); g.addColorStop(1, '#17181c');
    ctx.fillStyle = '#060608'; ctx.beginPath(); ctx.arc(0, 0, inner, 0, 7); ctx.fill();
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, R, 0, 7); ctx.fill();
    // nome inciso
    ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.font = `800 ${R * 0.16}px ${PP.FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('COLOR ECHO', 0, -R * 0.55);
    // display LCD
    const w = R * 0.95, h = R * 0.5;
    ctx.fillStyle = '#0a0c08'; ctx.beginPath(); ctx.roundRect(-w / 2 - 3, -h / 2 - 3 + R * 0.02, w + 6, h + 6, 6); ctx.fill();
    const lg = ctx.createLinearGradient(0, -h / 2, 0, h / 2); lg.addColorStop(0, '#8a9a5a'); lg.addColorStop(1, '#6f7e44');
    ctx.fillStyle = lg; ctx.beginPath(); ctx.roundRect(-w / 2, -h / 2 + R * 0.02, w, h, 4); ctx.fill();
    const txt = G.phase === 'fail' || G.phase === 'done' ? 'Err' : String(G.seq.length).padStart(2, '0');
    ctx.font = `700 ${h * 0.78}px 'Courier New', monospace`; ctx.fillStyle = 'rgba(30,36,18,.15)'; ctx.fillText('88', 0, R * 0.04);
    ctx.fillStyle = '#1e2412'; ctx.fillText(txt, 0, R * 0.04);
    // spia di stato
    const st = G.phase === 'input' ? '#4cff6a' : G.phase === 'show' ? '#ffb83a' : G.phase === 'fail' ? '#ff3a3a' : '#555';
    ctx.fillStyle = st; ctx.beginPath(); ctx.arc(-w * 0.3, R * 0.55, R * 0.06, 0, 7); ctx.fill();
    if (st !== '#555') A.glow(ctx, -w * 0.3, R * 0.55, R * 0.2, st, 0.5);
    ctx.fillStyle = 'rgba(255,255,255,.45)'; ctx.font = `700 ${R * 0.11}px ${PP.FONT}`; ctx.textAlign = 'left'; ctx.fillText(G.phase === 'input' ? 'YOUR TURN' : G.phase === 'show' ? 'LISTEN' : '', -w * 0.2, R * 0.56);
    // griglia altoparlante
    ctx.fillStyle = 'rgba(0,0,0,.6)'; for (let k = 0; k < 5; k++) { ctx.beginPath(); ctx.arc(w * 0.18 + k * R * 0.08, R * 0.75, R * 0.02, 0, 7); ctx.fill(); }
  }
  function draw(ctx, W, H) {
    if (!G) prep();
    layout();
    // tavolo in legno con luce calda
    ctx.fillStyle = '#3a2416'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = A.pat(ctx, 'wood', { color: '#6a4026', scale: 0.8, rings: 0.2, warp: 0.3 }); ctx.fillRect(0, 0, W, H);
    A.vignette(ctx, W, H, 0.65);
    const { cx, cy, R } = geo, n = pads().length, inner = R * 0.36;
    A.shadow(ctx, cx + R * 0.05, cy + R * 0.1, R * 1.05, R * 1.0, 0.6);
    const S = Math.round(R * 2.3);
    A.drawSprite(ctx, 'echoBody', cx - S / 2, cy - S / 2, S, S, bodySprite);
    ctx.save(); ctx.translate(cx, cy);
    for (let i = 0; i < n; i++) drawPad(ctx, i, n, R * 0.98, inner, G.lit === i || (G.flash > 0 && Math.floor(G.flash * 10) % 2 === 0), G.lit === i && G.phase === 'input');
    hub(ctx, inner);
    ctx.restore();
    if (G.phase === 'fail' && G.wrong >= 0) { const a = -Math.PI / 2 + G.wrong * Math.PI * 2 / n; PP.text('✕', cx + Math.cos(a) * R * 0.67, cy + Math.sin(a) * R * 0.67, R * 0.25, '#fff', 'center', 900); }
    // punteggio in alto
    PP.text(`Best ${store.get(key(), 0)}`, 16, 28, 14, 'rgba(255,235,210,.8)', 'left', 800);
    if (G.seq.length <= 1 && G.phase !== 'fail' && !frozen && !auto) PP.text(G.phase === 'input' ? 'Now repeat the sequence' + (modeOpt ? ' backwards' : '') : 'Watch and listen…', W / 2, H - 20, 15, '#ffe9c8', 'center', 800);
  }

  // ── INPUT ───────────────────────────────────────
  function pointerDown(p) {
    if (!G || auto) return;
    const dx = p.x - geo.cx, dy = p.y - geo.cy, d = Math.hypot(dx, dy), n = pads().length;
    if (d < geo.R * 0.36 || d > geo.R) return;
    let a = Math.atan2(dy, dx) + Math.PI / 2 + Math.PI / n; a = (a % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
    press(Math.floor(a / (Math.PI * 2 / n)));
  }
  function keyDown(code) {
    if (!G || auto) return;
    const m4 = { ArrowUp: 0, ArrowRight: 1, ArrowDown: 2, ArrowLeft: 3 };
    if (!padsOpt && code in m4) return press(m4[code]);
    if (/^Digit[1-6]$/.test(code)) { const i = +code.slice(5) - 1; if (i < pads().length) press(i); }
  }

  function demo(n) {
    padsOpt = n === 2 ? 1 : 0; modeOpt = 0; start(); frozen = true;
    if (n === 1) { G.seq = [0, 2, 1, 3, 3, 0, 1]; G.phase = 'show'; G.lit = 1; }
    else if (n === 2) { G.seq = [0, 4, 2, 5, 1, 3, 3, 0, 2, 1, 5, 4]; G.phase = 'input'; G.lit = 3; G.input = [0, 4, 2]; }
    else { G.seq = [2, 0, 1, 3, 1, 2, 0, 0, 3, 2, 1]; G.phase = 'good'; G.flash = 0.4; G.lit = -1; G.score = 11; }
  }

  function icon(c, S) {
    const g2 = G; G = { seq: [0, 1, 2], phase: 'show', lit: 0 };
    const sv = padsOpt; padsOpt = 0;
    c.fillStyle = '#1d1e24'; c.fillRect(0, 0, S, S);
    c.save(); c.translate(S / 2, S / 2);
    for (let i = 0; i < 4; i++) drawPad(c, i, 4, S * 0.47, S * 0.17, i === 0, false);
    c.fillStyle = '#26272d'; c.beginPath(); c.arc(0, 0, S * 0.15, 0, 7); c.fill();
    c.restore(); padsOpt = sv; G = g2;
  }

  PP.run({
    id: GAME_ID,
    title: 'Color Echo',
    intro: 'The toy plays a sequence of lights and tones. Repeat it.\nEvery round adds one more step, and the pace gets quicker.',
    stats: () => [{ label: 'Best', value: store.get(key(), 0), hi: true }, { label: 'Games', value: store.get('played', 0) }],
    choices: () => [
      { label: 'Mode', style: 'cards', value: modeOpt, onChange: i => { modeOpt = i; PP.showMain(); }, options: [{ label: 'Classic', desc: 'Repeat the sequence in order' }, { label: 'Reverse', desc: 'Play it back from the last note to the first' }] },
      { label: 'Pads', options: ['4 pads', '6 pads'], value: padsOpt, onChange: i => { padsOpt = i; PP.showMain(); }, descs: ['The classic four colours', 'Six colours, much harder to remember'] },
    ],
    playLabel: 'Switch on',
    pauseText: () => `Sequence of ${G.seq.length}`,
    init() { padsOpt = store.get('pads', 0); modeOpt = store.get('mode', 0); },
    start() { auto = false; frozen = false; store.set('pads', padsOpt); store.set('mode', modeOpt); start(); },
    update, draw, pointerDown, keyDown, demo, icon,
  });
})();
