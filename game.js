'use strict';
/* Color Echo by PewPlay — original PewPlay game, deep-redone shell: the
   toy on a warm wooden table, mode panel top-left, big chain scoreboard
   top-centre, red fullscreen top-right (also in the menu), mini ping
   bottom-left online only.
   Kept from the original: the round toy with 4 or 6 translucent pads,
   each pad's colour and tone, Classic and Reverse solo modes, the
   playback tempo (0.62s a step, quicker as the sequence grows), one
   wrong pad ends the solo game, and the saved keys
   (color-echo:best00/best01/best10/best11/played/muted/pads/mode).
   New (owner request 12/12, "per due"): a turn-based duel — repeat
   the whole chain from memory, then add one colour; the first
   mistake loses. Vs Computer (Easy/Normal/Hard forget with a
   probability that grows with the chain), 2 players on one device,
   and Online in the common lobby. Every pad also carries a symbol
   (circle/triangle/diamond/square/star/cross), so play never
   depends on colour alone.
   Turn-based online: the host validates every press and broadcasts
   the state; no realtime netcode (no pewplay-net.js, no lag rule)
   because there is no time limit on a press. Rematch swaps who
   starts. Every relay event carries k: type in its payload. */
(function () {
  var GAME_ID = 'color-echo';
  /* Original pads, clockwise from the top: colour, lit colour, tone. */
  var PADS4 = [
    { c: '#1fa34a', l: '#7dff9c', f: 329.6, name: 'Green', sym: '●', symName: 'circle' },
    { c: '#c81e28', l: '#ff7a7a', f: 220.0, name: 'Red', sym: '▲', symName: 'triangle' },
    { c: '#2a5fd0', l: '#8ab8ff', f: 164.8, name: 'Blue', sym: '◆', symName: 'diamond' },
    { c: '#e8b40e', l: '#fff07a', f: 277.2, name: 'Yellow', sym: '■', symName: 'square' }
  ];
  var PADS6 = [
    { c: '#1fa34a', l: '#7dff9c', f: 392.0, name: 'Green', sym: '●', symName: 'circle' },
    { c: '#c81e28', l: '#ff7a7a', f: 329.6, name: 'Red', sym: '▲', symName: 'triangle' },
    { c: '#8a3ac8', l: '#d8a0ff', f: 277.2, name: 'Violet', sym: '◆', symName: 'diamond' },
    { c: '#2a5fd0', l: '#8ab8ff', f: 220.0, name: 'Blue', sym: '■', symName: 'square' },
    { c: '#e8b40e', l: '#fff07a', f: 164.8, name: 'Yellow', sym: '★', symName: 'star' },
    { c: '#e86a14', l: '#ffb27a', f: 130.8, name: 'Orange', sym: '✚', symName: 'cross' }
  ];
  /* Computer memory: per-step error chance q = a * r^length while
     repeating a chain of that length. Simulated median chain length
     at which the computer forgets: Easy 8, Normal 11, Hard 14. */
  var LEVELS = [
    { label: 'Easy', a: 0.004, r: 1.35 },
    { label: 'Normal', a: 0.0015, r: 1.30 },
    { label: 'Hard', a: 0.0006, r: 1.26 }
  ];

  /*ENGINE-START*/
  function cpuErrorChance(level, len) {
    var L = LEVELS[level];
    return Math.min(0.9, L.a * Math.pow(L.r, len));
  }
  /* One computer repeat step: returns the pad it presses. */
  function cpuStep(level, seq, idx, nPads, rng) {
    rng = rng || Math.random;
    if (rng() < cpuErrorChance(level, seq.length)) {
      var wrong = [];
      for (var i = 0; i < nPads; i++) if (i !== seq[idx]) wrong.push(i);
      return wrong[Math.floor(rng() * wrong.length)];
    }
    return seq[idx];
  }
  /* Colour the computer adds: random, never a third repeat in a row. */
  function cpuAdd(seq, nPads, rng) {
    rng = rng || Math.random;
    var banned = (seq.length >= 2 && seq[seq.length - 1] === seq[seq.length - 2])
      ? seq[seq.length - 1] : -1;
    var c;
    do { c = Math.floor(rng() * nPads); } while (c === banned);
    return c;
  }
  function soloSpeed(len) { return len < 5 ? 0.62 : len < 9 ? 0.5 : len < 13 ? 0.4 : 0.32; }
  /*ENGINE-END*/

  /* ---------- storage / sound ---------- */
  function store(k, v) {
    try {
      if (v === undefined) { var s = localStorage.getItem(GAME_ID + ':' + k); return s === null ? null : JSON.parse(s); }
      localStorage.setItem(GAME_ID + ':' + k, JSON.stringify(v));
    } catch (e) { return null; }
  }
  var audio = null, muted = store('muted') === true;
  function tone(f, d, type, vol, delay) {
    if (muted) return;
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === 'suspended') audio.resume();
      var t = audio.currentTime + (delay || 0);
      var o = audio.createOscillator(), g = audio.createGain();
      o.type = type || 'triangle'; o.frequency.value = f;
      g.gain.setValueAtTime(vol || 0.14, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + d);
      o.connect(g); g.connect(audio.destination);
      o.start(t); o.stop(t + d + 0.02);
    } catch (e) {}
  }
  function padTone(i, d) {
    var p = pads()[i];
    tone(p.f, d || 0.35, 'triangle', 0.16);
    tone(p.f * 2, (d || 0.35) * 0.6, 'sine', 0.045);
  }
  function sClick() { tone(520, 0.05, 'triangle', 0.05); }
  function sBad() { tone(90, 0.7, 'sawtooth', 0.13); tone(95, 0.7, 'square', 0.07); }
  function sWin() { [523, 659, 784, 1047].forEach(function (f, i) { tone(f, 0.16, 'triangle', 0.09, i * 0.12); }); }
  function sLose() { [392, 330, 262].forEach(function (f, i) { tone(f, 0.2, 'triangle', 0.08, i * 0.15); }); }

  /* ---------- state ---------- */
  var padsOpt = store('pads') === 1 ? 1 : 0;
  var smode = store('mode') === 1 ? 1 : 0;      // solo: 0 Classic, 1 Reverse
  var level = store('level');
  level = (level === 0 || level === 1 || level === 2) ? level : 1;
  var symbols = store('symbols') !== false;
  var mode = 'solo';            // solo | cpu | duo | online
  var playing = false, paused = false, panelOpen = false, panelKind = '';
  var timers = [], token = 0;
  var S = null;
  var litPad = -1, wrongPad = -1, expectedPad = -1;
  var room = null, mySlot = 0, stateSeq = 0, appliedSeq = 0, gameNo = 0, seenPress = 0;
  var againMe = false, againPeer = false;
  var lastPeerSeen = 0, lastPeerBeat = 0, beatTimer = 0, waitingShown = false, hiddenSince = 0;
  var counted = false;

  function pads() { return padsOpt ? PADS6 : PADS4; }
  function after(sec, fn) {
    var tk = token;
    timers.push({ t: sec, fn: function () { if (tk === token) fn(); } });
  }
  function names() {
    if (mode === 'duo') return ['Player 1', 'Player 2'];
    if (mode === 'online') return mySlot === 0 ? ['You', 'Rival'] : ['Rival', 'You'];
    if (mode === 'cpu') return ['You', 'Computer'];
    return ['You', 'Toy'];
  }
  function newState(first) {
    return {
      seq: [], turn: first, first: first, phase: 'add', progress: 0,
      score: 0, over: false, winner: -1, reason: '', pressNo: 0,
      lastPress: null, wrong: -1, expected: -1
    };
  }
  function bestKey() { return 'best' + padsOpt + smode; }

  function startSolo() {
    token++; timers = [];
    S = newState(0);
    S.phase = 'intro';
    counted = false;
    store('played', (store('played') || 0) + 1);
    clearMarks();
    setResult('Watch and listen…');
    render();
    after(0.9, soloAddStep);
  }
  function soloAddStep() {
    S.seq.push(Math.floor(Math.random() * pads().length));
    S.progress = 0;
    S.phase = 'show';
    setResult('Watch and listen…');
    render();
    after(0.7, function () { soloShow(0); });
  }
  function soloShow(idx) {
    if (!S || S.phase !== 'show') return;
    if (idx >= S.seq.length) {
      S.phase = 'repeat'; S.progress = 0;
      setResult(smode ? 'Now echo it backwards' : 'Now echo the sequence');
      render();
      return;
    }
    flash(S.seq[idx], soloSpeed(S.seq.length) * 0.8);
    after(soloSpeed(S.seq.length), function () { soloShow(idx + 1); });
  }
  function startDuel(first) {
    token++; timers = [];
    S = newState(first);
    S.phase = 'add';
    counted = false;
    store('played', (store('played') || 0) + 1);
    clearMarks();
    render();
    maybeCpu();
  }

  /* ---------- core flow ---------- */
  function clearMarks() { litPad = -1; wrongPad = -1; expectedPad = -1; }
  function flash(i, dur) {
    litPad = i;
    padTone(i, dur || 0.3);
    renderToy();
    after(dur || 0.3, function () { if (litPad === i) { litPad = -1; renderToy(); } });
  }
  function canInput() {
    if (!playing || !S || S.over || panelOpen || paused) return false;
    if (S.phase !== 'repeat' && S.phase !== 'add') return false;
    if (mode === 'solo' || mode === 'duo') return true;
    if (mode === 'cpu') return S.turn === 0;
    return S.turn === mySlot;
  }
  function expectedNow() {
    if (mode === 'solo' && smode) return S.seq[S.seq.length - 1 - S.progress];
    return S.seq[S.progress];
  }
  function press(i) {
    if (!canInput() || i < 0 || i >= pads().length) return;
    if (mode === 'online' && !room.isHost) {
      flash(i, 0.28);
      sendToHost({ k: 'press', pad: i, n: S.pressNo });
      return;
    }
    applyPress(mode === 'online' ? mySlot : S.turn, i);
  }
  function applyPress(p, i) {
    if (!S || S.over || p !== S.turn) return false;
    if (S.phase !== 'repeat' && S.phase !== 'add') return false;
    if (i < 0 || i >= pads().length) return false;
    var kind = S.phase;
    S.pressNo++;
    S.lastPress = { pad: i, by: p, kind: kind, n: S.pressNo };
    if (kind === 'repeat') {
      var exp = expectedNow();
      if (i !== exp) {
        wrongPad = i; expectedPad = exp;
        S.wrong = i; S.expected = exp;
        flash(i, 0.5);
        sBad();
        if (mode === 'solo') {
          endGame(1, 'Echo broken at ' + S.seq.length + ' steps. The ' +
            pads()[exp].name.toLowerCase() + ' ' + pads()[exp].symName + ' was next.');
        } else {
          endGame(1 - p, names()[p] + (verb(p, 'forgot')) + ' step ' + (S.progress + 1) +
            ' of ' + S.seq.length + ' — it was ' + pads()[exp].name.toLowerCase() +
            ' ' + pads()[exp].symName + '.');
        }
        return true;
      }
      flash(i, 0.28);
      S.progress++;
      if (S.progress >= S.seq.length) {
        if (mode === 'solo') {
          S.score = S.seq.length;
          S.phase = 'good';
          if (S.seq.length % 5 === 0) sWin();
          setResult('Perfect echo — one more step…');
          render();
          after(0.8, soloAddStep);
        } else {
          S.phase = 'add';
          setResult(names()[p] + (verb(p, 'echoed')) + ' it all. Now add one colour' +
            (p === mySlot || mode === 'duo' ? '!' : '.'));
          render();
          maybeCpu();
        }
      } else {
        render();
        maybeCpu();
      }
    } else { /* add */
      flash(i, 0.34);
      S.seq.push(i);
      S.score = S.seq.length;
      S.turn = 1 - p;
      S.phase = 'repeat';
      S.progress = 0;
      setResult(names()[p] + ' added ' + pads()[i].name.toLowerCase() + ' ' + pads()[i].symName +
        '. ' + names()[S.turn] + (verb(S.turn, 'echoes')) + ' ' + S.seq.length +
        (S.seq.length === 1 ? ' step' : ' steps') + ', then adds one.');
      render();
      maybeCpu();
    }
    if (mode === 'online' && room && room.isHost && !S.over) broadcast();
    return true;
  }
  function verb(p, base) {
    /* "You echo / forgot" vs "Rival echoes / forgot" — only echo varies. */
    if (base === 'echoes') return names()[p] === 'You' ? ' echo' : ' echoes';
    if (base === 'adds') return names()[p] === 'You' ? ' add' : ' adds';
    if (base === 'echoed') return ' echoed';
    return ' forgot';
  }
  function endGame(winner, reason) {
    S.over = true; S.winner = winner; S.reason = reason; S.phase = 'over';
    if (!counted) {
      counted = true;
      if (mode === 'solo') {
        var best = store(bestKey()) || 0;
        if (S.score > best) store(bestKey(), S.score);
      } else if (mode === 'cpu') {
        var du = store('duel-' + level) || { w: 0, l: 0 };
        if (winner === 0) du.w++; else du.l++;
        store('duel-' + level, du);
      }
    }
    var youWon = mode === 'duo' ? winner !== 2 : winner === (mode === 'online' ? mySlot : 0);
    after(0.55, function () { if (youWon) sWin(); else sLose(); });
    setResult(reason);
    render();
    if (mode === 'online' && room && room.isHost) broadcast();
    after(1.5, gameOverPanel);
  }
  function resign() {
    if (!playing || !S || S.over || panelOpen) return;
    if (mode === 'solo') { endGame(1, 'You switched the toy off at ' + S.score + ' steps.'); return; }
    var loser = mode === 'duo' ? S.turn : (mode === 'online' ? mySlot : 0);
    if (mode === 'online' && !room.isHost) { sendToHost({ k: 'resign' }); return; }
    endGame(1 - loser, names()[loser] + ' resigned with the chain at ' + S.seq.length + '.');
  }
  function maybeCpu() {
    if (mode !== 'cpu' || !S || S.over || S.turn !== 1) return;
    if (S.phase === 'repeat') {
      setResult('Computer echoes… (' + S.progress + '/' + S.seq.length + ')');
      render();
      after(0.55, function () {
        if (mode !== 'cpu' || !S || S.over || S.turn !== 1 || S.phase !== 'repeat') return;
        var pad = cpuStep(level, S.seq, S.progress, pads().length);
        applyPress(1, pad);
      });
    } else if (S.phase === 'add') {
      setResult('Computer adds a colour…');
      render();
      after(0.7, function () {
        if (mode !== 'cpu' || !S || S.over || S.turn !== 1 || S.phase !== 'add') return;
        applyPress(1, cpuAdd(S.seq, pads().length));
      });
    }
  }

  /* ---------- online: host arbitrates ---------- */
  function sendToHost(msg) {
    if (!room.sendDirect(msg, { reliable: true })) room.send(msg.k, msg);
  }
  function snapshot() {
    return {
      seqNo: ++stateSeq, gameNo: gameNo, padsOpt: padsOpt,
      seq: S.seq, turn: S.turn, first: S.first, phase: S.phase,
      progress: S.progress, pressNo: S.pressNo, lastPress: S.lastPress,
      over: S.over, winner: S.winner, reason: S.reason,
      wrong: S.wrong, expected: S.expected
    };
  }
  function broadcast() { if (room) room.replaceState(snapshot()); }
  function hostReceive(msg) {
    if (!room || !room.isHost || !S) return;
    if (msg.k === 'press') {
      if (S.turn === 1 && msg.n === S.pressNo) applyPress(1, msg.pad);
    } else if (msg.k === 'resign') {
      if (!S.over) endGame(0, 'Your rival resigned with the chain at ' + S.seq.length + '.');
    } else if (msg.k === 'again') { againPeer = true; checkRematch(); }
  }
  function guestReceive(msg) {
    if (!room || room.isHost || !S) return;
    if (msg.k === 'again') { againPeer = true; checkRematch(); }
  }
  /* Firebase RTDB deletes null and empty arrays/objects and stores arrays
     as numeric-keyed objects: normalize everything received in relay. */
  function asArray(v) {
    if (Array.isArray(v)) return v;
    if (v && typeof v === 'object') {
      var out = [];
      Object.keys(v).forEach(function (k) { if (/^\d+$/.test(k)) out[+k] = v[k]; });
      return out;
    }
    return [];
  }
  function asInt(v, dflt) { return typeof v === 'number' && isFinite(v) ? Math.floor(v) : dflt; }
  function normalizeSnapshot(snap) {
    snap.seqNo = asInt(snap.seqNo, 0);
    snap.gameNo = asInt(snap.gameNo, 0);
    snap.padsOpt = snap.padsOpt ? 1 : 0;
    var nPads = snap.padsOpt ? 6 : 4;
    snap.seq = asArray(snap.seq).map(function (v) {
      v = asInt(v, 0);
      return v >= 0 && v < nPads ? v : 0;
    });
    snap.turn = snap.turn === 1 ? 1 : 0;
    snap.first = snap.first === 1 ? 1 : 0;
    if (['add', 'repeat', 'over'].indexOf(snap.phase) < 0) snap.phase = 'add';
    snap.progress = Math.max(0, asInt(snap.progress, 0));
    snap.pressNo = Math.max(0, asInt(snap.pressNo, 0));
    if (snap.lastPress && typeof snap.lastPress === 'object') {
      var lp = asInt(snap.lastPress.pad, -1);
      snap.lastPress = {
        pad: lp >= 0 && lp < nPads ? lp : -1,
        by: snap.lastPress.by === 1 ? 1 : 0,
        kind: snap.lastPress.kind === 'add' ? 'add' : 'repeat',
        n: Math.max(0, asInt(snap.lastPress.n, 0))
      };
      if (snap.lastPress.pad < 0) snap.lastPress = null;
    } else snap.lastPress = null;
    snap.over = !!snap.over;
    snap.winner = snap.winner === 0 || snap.winner === 1 ? snap.winner : -1;
    snap.reason = typeof snap.reason === 'string' ? snap.reason : '';
    var wp = asInt(snap.wrong, -1), ep = asInt(snap.expected, -1);
    snap.wrong = wp >= 0 && wp < nPads ? wp : -1;
    snap.expected = ep >= 0 && ep < nPads ? ep : -1;
    return snap;
  }
  function applySnapshot(snap) {
    if (!snap || typeof snap !== 'object') return;
    snap = normalizeSnapshot(snap);
    if (snap.seqNo <= appliedSeq) return;
    if (room && room.isHost) { appliedSeq = snap.seqNo; return; }
    appliedSeq = snap.seqNo;
    var wasOver = S && S.over;
    if (snap.gameNo !== gameNo) {
      gameNo = snap.gameNo; againPeer = false; counted = false; seenPress = 0;
      clearMarks();
      if (panelOpen) hidePanel();
    }
    padsOpt = snap.padsOpt;
    S.seq = snap.seq; S.turn = snap.turn; S.first = snap.first;
    S.phase = snap.phase; S.progress = snap.progress; S.pressNo = snap.pressNo;
    S.lastPress = snap.lastPress; S.over = snap.over; S.winner = snap.winner;
    S.reason = snap.reason || ''; S.wrong = snap.wrong; S.expected = snap.expected;
    S.score = S.seq.length;
    if (snap.lastPress && snap.lastPress.n > seenPress) {
      seenPress = snap.lastPress.n;
      if (snap.lastPress.by !== mySlot) flash(snap.lastPress.pad, 0.32);
    }
    if (S.over) {
      wrongPad = S.wrong; expectedPad = S.expected;
      setResult(S.reason);
      render();
      if (!wasOver) {
        after(0.55, function () { if (S.winner === mySlot) sWin(); else sLose(); });
        after(1.5, gameOverPanel);
      }
    } else {
      if (S.turn === mySlot) {
        setResult(S.phase === 'add'
          ? (S.seq.length ? 'Echoed it all. Now add one colour!' : 'You start — add the first colour!')
          : 'Your turn: echo ' + S.seq.length + (S.seq.length === 1 ? ' step' : ' steps') +
            ' (' + S.progress + '/' + S.seq.length + '), then add one.');
      } else {
        setResult('Rival ' + (S.phase === 'add' ? 'adds a colour…' :
          'echoes… (' + S.progress + '/' + S.seq.length + ')'));
      }
      render();
    }
    if (!snap.over) { againMe = false; againPeer = false; }
  }
  function requestRematch() {
    againMe = true;
    if (room) { if (!room.sendDirect({ k: 'again' }, { reliable: true })) room.send('again', { k: 'again' }); }
    showPanel('Game over', 'Waiting for your rival', 'Waiting for your rival to accept the rematch…', 'Waiting…', function () {}, 'Leave match', openMenu, 'again-wait');
    checkRematch();
  }
  function checkRematch() {
    if (!room || !room.isHost || !againMe || !againPeer) return;
    againMe = false; againPeer = false;
    hidePanel();
    gameNo++;
    var first = 1 - S.first;           // starter swaps
    startDuel(first);
    setResult(first === mySlot ? 'Rematch — you add the first colour!' : 'Rematch — rival adds the first colour.');
    broadcast(); render();
  }
  function startOnline(r) {
    room = r; mode = 'online'; mySlot = r.isHost ? 0 : 1;
    playing = true; paused = false; againMe = false; againPeer = false;
    stateSeq = 0; appliedSeq = 0; gameNo = 0; seenPress = 0; waitingShown = false;
    lastPeerSeen = performance.now(); lastPeerBeat = 0; beatTimer = 0;
    startEl.classList.add('hidden');
    stageEl.classList.remove('hidden'); setHudVisible(true);
    hidePanel();
    startDuel(0);                       // host adds first in game one
    setResult(mySlot === 0 ? 'You start — add the first colour!' : 'Rival adds the first colour.');
    render();
    if (r.isHost) broadcast();
    r.on('state', function (s) { lastPeerSeen = performance.now(); if (s) applySnapshot(s); });
    r.on('event', function (e) {
      if (e.mine) return;
      lastPeerSeen = performance.now();
      var msg = e.d || {}; msg.k = msg.k || e.type;
      if (r.isHost) hostReceive(msg); else guestReceive(msg);
    });
    r.on('direct-message', function (msg) {
      lastPeerSeen = performance.now();
      if (r.isHost) hostReceive(msg); else guestReceive(msg);
    });
    r.on('players-data', function (all) {
      Object.keys(all || {}).forEach(function (uid) {
        if (uid !== r.uid && all[uid] && all[uid].t && all[uid].t !== lastPeerBeat) {
          lastPeerBeat = all[uid].t; lastPeerSeen = performance.now();
        }
      });
    });
    r.on('player-left', function () { leftAlone('Your rival left the game.'); });
    r.on('closed', function (ev) { if (ev && ev.reason !== 'left') leftAlone('The game was closed.'); });
  }
  function leftAlone(text) {
    if (!playing || mode !== 'online') return;
    showPanel('Online', 'Match ended', text, 'Main menu', openMenu, 'Main menu', openMenu, 'left');
  }
  function leaveOnline() {
    if (room) { var r = room; room = null; try { r.leave(); } catch (e) {} }
  }

  /* ---------- rendering ---------- */
  var startEl = document.getElementById('start');
  var stageEl = document.getElementById('stage');
  var hudModeEl = document.getElementById('hud-mode');
  var hudModeName = document.getElementById('hud-mode-name');
  var scoreboardEl = document.getElementById('scoreboard');
  var sbChain = document.getElementById('sb-chain');
  var hudTurn = document.getElementById('hud-turn');
  var hudCount = document.getElementById('hud-count');
  var hudNote = document.getElementById('hud-note');
  var pingEl = document.getElementById('ping');
  var pingMs = document.getElementById('ping-ms');
  var pingRtt = null, pingAt = 0;
  function setHudVisible(v) {
    hudModeEl.classList.toggle('hidden', !v);
    scoreboardEl.classList.toggle('hidden', !v);
    document.getElementById('btn-pause').classList.toggle('hidden', !v);
    if (!v) { pingEl.classList.add('hidden'); pingRtt = null; }
  }
  function syncPing() {
    var show = playing && mode === 'online' && pingRtt !== null && pingRtt !== undefined;
    pingEl.classList.toggle('hidden', !show);
    if (show) {
      var ms = Math.round(pingRtt);
      pingMs.textContent = ms + ' ms';
      pingEl.className = ms <= 100 ? '' : ms <= 200 ? 'warn' : 'bad';
    }
  }
  function pollPing(now) {
    if (!room || mode !== 'online' || !playing) return;
    if (now - pingAt < 2000) return;
    pingAt = now;
    if (!room.netStats) { pingRtt = null; syncPing(); return; }
    var r = room;
    r.netStats().then(function (st) {
      if (room !== r) return;
      pingRtt = st && st.rtt !== null && st.rtt !== undefined ? st.rtt : null;
      syncPing();
    }).catch(function () { pingRtt = null; syncPing(); });
  }
  var resultEl = document.getElementById('result');
  var toyEl = document.getElementById('toy');
  var dotsEl = document.getElementById('dots');
  var overlayEl = document.getElementById('overlay');
  var recordEl = document.getElementById('record');
  var resignBtn = document.getElementById('btn-resign');

  function setResult(t) { resultEl.textContent = t; }
  function sectorPath(i, n, R, inner) {
    var a0 = -Math.PI / 2 - Math.PI / n + i * Math.PI * 2 / n;
    var a1 = a0 + Math.PI * 2 / n;
    var gap = 0.035;
    function pt(r, a) { return (200 + r * Math.cos(a)).toFixed(1) + ' ' + (200 + r * Math.sin(a)).toFixed(1); }
    return 'M' + pt(R, a0 + gap) +
      ' A' + R + ' ' + R + ' 0 0 1 ' + pt(R, a1 - gap) +
      ' L' + pt(inner, a1 - gap * 2.2) +
      ' A' + inner + ' ' + inner + ' 0 0 0 ' + pt(inner, a0 + gap * 2.2) + ' Z';
  }
  function renderToy() {
    var P = pads(), n = P.length, h = '';
    h += '<defs><radialGradient id="body" cx="38%" cy="32%" r="80%">' +
      '<stop offset="0%" stop-color="#3a3c44"/><stop offset="80%" stop-color="#1d1e24"/>' +
      '<stop offset="100%" stop-color="#0c0c10"/></radialGradient></defs>';
    h += '<circle cx="200" cy="200" r="198" fill="url(#body)"/>';
    h += '<circle cx="200" cy="200" r="192" fill="none" stroke="rgba(255,248,236,.14)" stroke-width="2"/>';
    for (var i = 0; i < n; i++) {
      var p = P[i];
      var cls = 'pad' + (litPad === i ? ' lit' : '') +
        (wrongPad === i ? ' wrong' : '') + (expectedPad === i ? ' expected' : '');
      h += '<path class="' + cls + '" data-pad="' + i + '" tabindex="0" role="button" ' +
        'aria-label="' + p.name + ' ' + p.symName + ' pad" fill="' + (litPad === i ? p.l : p.c) +
        '" style="--glow:' + p.l + '" d="' + sectorPath(i, n, 186, 76) + '"/>';
      if (symbols) {
        var a = -Math.PI / 2 + i * Math.PI * 2 / n;
        var x = 200 + 131 * Math.cos(a), y = 200 + 131 * Math.sin(a);
        h += '<text class="sym" x="' + x.toFixed(1) + '" y="' + y.toFixed(1) +
          '" font-size="' + (n === 4 ? 44 : 36) + '" fill="rgba(255,255,255,.92)">' + p.sym + '</text>';
      }
    }
    /* glossy sheen across the pads, screws on the rim */
    h += '<ellipse cx="150" cy="105" rx="150" ry="62" fill="rgba(255,255,255,.10)" transform="rotate(-24 150 105)" pointer-events="none"/>';
    for (var k = 0; k < 4; k++) {
      var sa = Math.PI / 4 + k * Math.PI / 2;
      h += '<circle cx="' + (200 + 190 * Math.cos(sa)).toFixed(1) + '" cy="' + (200 + 190 * Math.sin(sa)).toFixed(1) +
        '" r="4.5" fill="#45464e" stroke="#101014" stroke-width="1.5" pointer-events="none"/>';
    }
    /* hub with LCD */
    h += '<circle cx="200" cy="200" r="72" fill="#26272d"/>';
    h += '<circle cx="200" cy="200" r="72" fill="none" stroke="rgba(255,248,236,.16)" stroke-width="2"/>';
    for (var d = 0; d < 5; d++) {
      h += '<circle cx="' + (176 + d * 12) + '" cy="256" r="2.6" fill="rgba(255,248,236,.28)"/>';
    }
    h += '<text x="200" y="162" text-anchor="middle" font-size="15" font-weight="800" ' +
      'letter-spacing="2" fill="rgba(255,255,255,.4)">COLOR ECHO</text>';
    h += '<rect x="158" y="176" width="84" height="42" rx="6" fill="#7e8f4e"/>';
    var lcd = !S ? '00' : S.over ? 'Err' : String(S.seq.length).padStart(2, '0');
    h += '<text x="200" y="207" text-anchor="middle" font-size="32" font-weight="700" ' +
      'font-family="Courier New,monospace" fill="#1e2412">' + lcd + '</text>';
    var st = !S ? '#555' : S.over ? '#ff3a3a'
      : (S.phase === 'repeat' && canInput()) || S.phase === 'add' && canInput() ? '#4cff6a'
      : S.phase === 'show' || S.phase === 'intro' ? '#ffb83a' : '#555';
    h += '<circle cx="168" cy="238" r="7" fill="' + st + '"/>';
    var stTxt = !S ? '' : S.over ? 'GAME OVER'
      : S.phase === 'show' || S.phase === 'intro' ? 'LISTEN'
      : S.phase === 'add' ? 'ADD ONE' : 'YOUR TURN';
    if (mode !== 'solo' && S && !S.over && !canInput() && S.phase !== 'show') stTxt = 'WAIT';
    h += '<text x="182" y="243" font-size="13" font-weight="800" fill="rgba(255,255,255,.55)">' + stTxt + '</text>';
    toyEl.innerHTML = h;
  }
  function renderDots() {
    if (!S) { dotsEl.innerHTML = ''; return; }
    var h = '', total = S.seq.length;
    var show = Math.min(total, 24);
    for (var i = 0; i < show; i++) {
      h += '<i class="' + (S.phase === 'repeat' && i < S.progress ? 'done' : '') + '"></i>';
    }
    if (total > show) h += '<span>+' + (total - show) + '</span>';
    if (S.phase === 'add' && !S.over) h += '<i class="add"></i>';
    dotsEl.innerHTML = h;
  }
  function render() {
    if (!S) return;
    var nm = names();
    var turnText, countText;
    if (mode === 'solo') {
      turnText = S.over ? 'Game over'
        : S.phase === 'show' || S.phase === 'intro' ? 'Listen'
        : smode ? 'Echo backwards' : 'Your echo';
      countText = S.phase === 'repeat' ? S.progress + ' / ' + S.seq.length + ' echoed'
        : 'Best ' + (store(bestKey()) || 0) + ' steps';
    } else if (S.over) {
      turnText = 'Game over';
      countText = 'Chain of ' + S.seq.length;
    } else {
      turnText = nm[S.turn] + verb(S.turn, S.phase === 'add' ? 'adds' : 'echoes');
      countText = S.phase === 'repeat' ? S.progress + ' / ' + S.seq.length + ' echoed'
        : 'Add one colour';
    }
    hudTurn.textContent = turnText;
    hudCount.textContent = countText;
    sbChain.textContent = S.seq.length;
    hudModeName.textContent = mode === 'solo' ? 'Solo · ' + (smode ? 'Reverse' : 'Classic')
      : mode === 'cpu' ? 'vs Computer'
      : mode === 'duo' ? '2 players' : 'Online';
    hudNote.textContent = pads().length + ' pads' +
      (mode === 'cpu' ? ' · ' + LEVELS[level].label
        : mode === 'solo' ? ' · best ' + (store(bestKey()) || 0)
        : mode === 'online' ? ' · echo, then add one'
        : ' · echo, then add one');
    syncPing();
    renderToy();
    renderDots();
    resignBtn.classList.toggle('hidden', S.over || S.phase === 'show' || S.phase === 'intro');
    resignBtn.textContent = mode === 'solo' ? 'Give up' : 'Resign';
    document.getElementById('hint').textContent = mode === 'solo'
      ? 'Tap pads, arrow keys (4 pads) or 1–' + pads().length + '. No time limit.'
      : 'Echo the whole chain from memory, then add one colour. Tap, arrows (4 pads) or 1–' + pads().length + '.';
  }

  /* ---------- screens ---------- */
  var primaryFn = null, secondaryFn = null;
  function showPanel(eyebrow, title, text, primary, pf, secondary, sf, kind) {
    document.getElementById('ov-title').textContent = eyebrow;
    document.getElementById('ov-name').textContent = title;
    document.getElementById('ov-text').textContent = text;
    var p = document.getElementById('ov-primary'), s = document.getElementById('ov-secondary');
    p.textContent = primary; s.textContent = secondary;
    primaryFn = pf; secondaryFn = sf; panelKind = kind || '';
    /* pp-sec-dup: niente secondo pulsante uguale al primo */
    document.getElementById('ov-secondary').style.display = (!secondary || secondary === primary) ? 'none' : '';
    overlayEl.classList.remove('hidden'); panelOpen = true;
    p.focus();
  }
  function hidePanel() { overlayEl.classList.add('hidden'); panelOpen = false; panelKind = ''; paused = false; if (playing && S) render(); }
  document.getElementById('ov-primary').addEventListener('click', function (e) { e.currentTarget.blur(); sClick(); if (primaryFn) primaryFn(); });
  document.getElementById('ov-secondary').addEventListener('click', function (e) { e.currentTarget.blur(); sClick(); if (secondaryFn) secondaryFn(); });

  function gameOverPanel() {
    if (!S || !S.over || panelOpen) return;
    var nm = names(), title, text = S.reason;
    if (mode === 'solo') {
      var best = store(bestKey()) || 0;
      title = S.score > 0 && S.score >= best ? 'New record!' : 'Echo broken';
      text += ' Best ' + (smode ? 'Reverse' : 'Classic') + ' (' + pads().length + ' pads): ' + best + ' steps.';
    } else if (mode === 'duo') {
      title = nm[S.winner] + ' wins!';
      text += ' The chain reached ' + S.seq.length + '.';
    } else {
      title = S.winner === (mode === 'online' ? mySlot : 0) ? 'You win!' : (mode === 'cpu' ? 'Computer wins' : 'Rival wins');
      text += ' The chain reached ' + S.seq.length + '.';
      if (mode === 'cpu') {
        var du = store('duel-' + level) || { w: 0, l: 0 };
        text += ' Duels (' + LEVELS[level].label + '): ' + du.w + ' wins · ' + du.l + ' losses.';
      }
    }
    showPanel('Game over', title, text, 'Play again', function () {
      hidePanel();
      if (mode === 'online') requestRematch();
      else if (mode === 'solo') startSolo();
      else {
        var first = 1 - S.first;
        startDuel(first);
        setResult(first === 0
          ? (mode === 'cpu' ? 'You start — add the first colour!' : 'Player 1 starts — add the first colour!')
          : (mode === 'cpu' ? 'Computer adds the first colour.' : 'Player 2 starts — add the first colour!'));
        render();
      }
    }, 'Main menu', openMenu, 'over');
  }
  function startLocal(m) {
    leaveOnline();
    mode = m; playing = true; paused = false;
    startEl.classList.add('hidden');
    stageEl.classList.remove('hidden'); setHudVisible(true);
    hidePanel();
    if (m === 'solo') startSolo();
    else {
      startDuel(0);
      setResult(m === 'cpu' ? 'You start — add the first colour!' : 'Player 1 starts — add the first colour!');
      render();
    }
  }
  function openMenu() {
    leaveOnline();
    token++; timers = [];
    playing = false; paused = false;
    hidePanel();
    stageEl.classList.add('hidden'); setHudVisible(false);
    startEl.classList.remove('hidden');
    updateRecord();
  }
  function updateRecord() {
    var parts = [];
    var b = store(bestKey()) || 0;
    if (b) parts.push('Solo best (' + (smode ? 'Reverse' : 'Classic') + ', ' + pads().length + ' pads): ' + b + ' steps');
    var du = store('duel-' + level) || { w: 0, l: 0 };
    if (du.w + du.l) parts.push('Duels vs Computer (' + LEVELS[level].label + '): ' + du.w + ' wins · ' + du.l + ' losses');
    recordEl.textContent = parts.join('   ·   ');
  }
  function pauseGame() {
    if (!playing || panelOpen || (S && S.over)) return;
    if (mode === 'online') {
      showPanel('Paused', 'Color Echo', 'Online games keep going — your rival can still play.', 'Resume', hidePanel, 'Leave game', openMenu, 'pause');
    } else {
      paused = true;
      showPanel('Paused', 'Color Echo', hudTurn.textContent + ' · ' + hudCount.textContent,
        'Resume', hidePanel, 'Main menu', openMenu, 'pause');
    }
  }

  /* ---------- input ---------- */
  toyEl.addEventListener('pointerdown', function (e) {
    var p = e.target.closest ? e.target.closest('[data-pad]') : null;
    if (p) { e.preventDefault(); press(+p.dataset.pad); }
  });
  toyEl.addEventListener('keydown', function (e) {
    var p = e.target.closest ? e.target.closest('[data-pad]') : null;
    if (p && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); press(+p.dataset.pad); }
  });
  resignBtn.addEventListener('click', function (e) { e.currentTarget.blur(); resign(); });
  var symBtn = document.getElementById('btn-symbols');
  function syncSymbols() { symBtn.setAttribute('aria-pressed', String(symbols)); }
  symBtn.addEventListener('click', function (e) {
    e.currentTarget.blur();
    symbols = !symbols; store('symbols', symbols); syncSymbols(); sClick(); render();
  });
  document.addEventListener('keydown', function (e) {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    if (e.key === 'Escape' && fsElement()) return; /* Esc exits fullscreen, no pause */
    if (e.key === 'Escape' || e.key.toLowerCase() === 'p') {
      if (panelOpen && panelKind === 'pause') { hidePanel(); e.preventDefault(); return; }
      if (playing && !panelOpen) { pauseGame(); e.preventDefault(); }
      return;
    }
    if (!playing || panelOpen) return;
    var arrows = { ArrowUp: 0, ArrowRight: 1, ArrowDown: 2, ArrowLeft: 3 };
    if (!padsOpt && e.key in arrows) { e.preventDefault(); press(arrows[e.key]); }
    else if (/^[1-6]$/.test(e.key)) press(+e.key - 1);
    else if (e.key.toLowerCase() === 'l') symBtn.click();
  });
  function segWire(cls, attr, get, set) {
    document.querySelectorAll('.seg-btn.' + cls).forEach(function (b) {
      var val = +b.dataset[attr];
      b.setAttribute('aria-pressed', String(val === get()));
      b.addEventListener('click', function () {
        set(val); sClick(); updateRecord();
        document.querySelectorAll('.seg-btn.' + cls).forEach(function (x) {
          x.setAttribute('aria-pressed', String(+x.dataset[attr] === val));
        });
        b.blur();
      });
    });
  }
  segWire('smode', 'smode', function () { return smode; }, function (v) { smode = v; store('mode', v); });
  segWire('pads', 'pads', function () { return padsOpt; }, function (v) { padsOpt = v; store('pads', v); });
  segWire('lvl', 'level', function () { return level; }, function (v) { level = v; store('level', v); });
  document.getElementById('btn-solo').addEventListener('click', function (e) { e.currentTarget.blur(); sClick(); startLocal('solo'); });
  document.getElementById('btn-cpu').addEventListener('click', function (e) { e.currentTarget.blur(); sClick(); startLocal('cpu'); });
  document.getElementById('btn-duo').addEventListener('click', function (e) { e.currentTarget.blur(); sClick(); startLocal('duo'); });
  document.getElementById('btn-online').addEventListener('click', function (e) {
    e.currentTarget.blur(); sClick();
    if (!window.PewPlayLobby) return;
    window.PewPlayLobby.open({ game: GAME_ID, max: 2, title: 'Play online', gameTitle: 'Color Echo', onReady: startOnline, onCancel: openMenu });
  });
  document.getElementById('btn-pause').addEventListener('click', function (e) { e.currentTarget.blur(); pauseGame(); });
  var soundBtn = document.getElementById('btn-sound');
  function syncSound() { soundBtn.setAttribute('aria-pressed', String(!muted)); soundBtn.setAttribute('aria-label', muted ? 'Sound off' : 'Sound on'); }
  soundBtn.addEventListener('click', function (e) { e.currentTarget.blur(); muted = !muted; store('muted', muted); syncSound(); if (!muted) sClick(); });
  syncSound(); syncSymbols(); updateRecord();

  /* fullscreen: red button inside the game, also in the menu.
     Safari iPhone has no element fullscreen: button stays hidden.
     If the request is refused (iframe without allowfullscreen) hide it. */
  var btnFs = document.getElementById('btn-fullscreen');
  function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function fsSupported() {
    var el = document.documentElement;
    return !!((document.fullscreenEnabled || document.webkitFullscreenEnabled) &&
              (el.requestFullscreen || el.webkitRequestFullscreen));
  }
  function syncFs() { btnFs.setAttribute('aria-label', fsElement() ? 'Exit fullscreen' : 'Enter fullscreen'); }
  if (!fsSupported()) btnFs.classList.add('hidden');
  document.addEventListener('fullscreenchange', syncFs);
  document.addEventListener('webkitfullscreenchange', syncFs);
  btnFs.addEventListener('click', function () {
    btnFs.blur(); sClick();
    try {
      var pr;
      if (fsElement()) pr = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen();
      else {
        var el = document.documentElement;
        pr = el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen();
      }
      if (pr && pr.catch) pr.catch(function () { btnFs.classList.add('hidden'); });
    } catch (err) { btnFs.classList.add('hidden'); }
  });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      hiddenSince = performance.now();
      if (playing && mode !== 'online' && !panelOpen && !(S && S.over)) pauseGame();
    } else hiddenSince = 0;
  });
  window.addEventListener('pagehide', leaveOnline);

  /* ---------- main loop (timers + online heartbeat) ---------- */
  var last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    var dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (playing && (!paused || mode === 'online')) {
      for (var i = timers.length - 1; i >= 0; i--) {
        timers[i].t -= dt;
        if (timers[i].t <= 0) { var fn = timers[i].fn; timers.splice(i, 1); fn(); }
      }
    }
    if (mode === 'online' && room && playing) {
      pollPing(now);
      beatTimer -= dt;
      if (beatTimer <= 0) { beatTimer = 2; try { room.setMine({ t: Date.now() }); } catch (e) {} }
      var silent = (now - lastPeerSeen) / 1000;
      if (silent > 30 && S && !S.over) { leftAlone('Your rival lost the connection or closed the game.'); lastPeerSeen = now; }
      else if (silent > 9 && !panelOpen && S && !S.over && !waitingShown) {
        waitingShown = true;
        showPanel('Online', 'Waiting…', 'Waiting for your rival…', 'Keep waiting', hidePanel, 'Leave game', openMenu, 'waiting');
      }
      if (silent <= 9) { waitingShown = false; if (panelOpen && panelKind === 'waiting') hidePanel(); }
      if (hiddenSince && now - hiddenSince > 15000) openMenu();
    }
  }
  S = newState(0);
  renderToy();
  requestAnimationFrame(frame);
})();
