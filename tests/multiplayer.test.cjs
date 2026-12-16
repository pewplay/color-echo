// Automated multiplayer test (two simulated remote users, relay path).
// Run: node tests/multiplayer.test.cjs [--delay ms] [--jitter ms] [--duplicate 0..1] [--seed n]
// See tests/README.md.
// color-echo online relay, finto Firebase semantica RTDB vera, diretto off.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), http = require('http');
const root = path.join(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  fs.readFile(path.join(root, p), (e, d) => { if (e) { res.writeHead(404); res.end(); } else { res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'text/plain' }); res.end(d); } });
});
const sleep = ms => new Promise(r => setTimeout(r, ms));
const logs = [];

(async () => {
  await new Promise(r => server.listen(0, r));
  const url = 'http://127.0.0.1:' + server.address().port + '/index.html';
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 }, reducedMotion: 'reduce' });
  const fake = fs.readFileSync(path.join(__dirname, 'fake-firebase.js'), 'utf8');
  await ctx.addInitScript(() => {
    delete window.RTCPeerConnection;
    try { localStorage.setItem('color-echo:muted', 'true'); } catch (e) {}
  });
  const __arg=(n,d)=>{const i=process.argv.indexOf('--'+n);return i>=0?+process.argv[i+1]:d;};
  await ctx.addInitScript(o=>{window.__FAKE_FB__=o;},{delay:__arg('delay',0),jitter:__arg('jitter',0),duplicate:__arg('duplicate',0),seed:__arg('seed',12345)});
  await ctx.route('https://www.gstatic.com/firebasejs/**', r => r.fulfill({ status: 200, contentType: 'text/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body: fake }));
  async function mkPage(name) {
    const p = await ctx.newPage();
    p.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && !/AudioContext/.test(m.text())) logs.push(name + ' console.' + m.type() + ': ' + m.text()); });
    p.on('pageerror', e => logs.push(name + ' PAGEERROR: ' + e.message + (e.stack ? ' | ' + e.stack.split('\n').slice(0, 3).join(' ') : '')));
    await p.goto(url);
    return p;
  }
  const host = await mkPage('HOST'), guest = await mkPage('GUEST');
  await sleep(500);
  await host.click('#btn-online');
  await host.waitForSelector('.ppl-btn.primary', { timeout: 20000 });
  await host.click('.ppl-btn.primary');
  await host.waitForSelector('.ppl-code', { timeout: 30000 });
  const code = (await host.$eval('.ppl-code', e => e.textContent)).trim();
  console.log('CODE', code);
  await guest.click('#btn-online');
  await guest.waitForSelector('.ppl-box .ppl-btn', { timeout: 20000 });
  const btns = await guest.$$('.ppl-box .ppl-btn');
  await btns[1].click();
  await guest.fill('.ppl-input', code);
  await guest.keyboard.press('Enter');
  await sleep(3000);

  const info = async p => p.evaluate(() => ({
    hudTurn: document.getElementById('hud-turn').textContent,
    hudCount: document.getElementById('hud-count').textContent,
    result: document.getElementById('result').textContent,
    pads: document.querySelectorAll('[data-pad]').length,
    panel: !document.getElementById('overlay').classList.contains('hidden'),
    ovName: document.getElementById('ov-name').textContent,
    ovText: document.getElementById('ov-text').textContent,
  }));
  const show = async label => {
    const h = await info(host), g = await info(guest);
    console.log(label, 'HOST', h.hudTurn, '|', h.hudCount, '|', h.result, '|| GUEST', g.hudTurn, '|', g.hudCount, '|', g.result);
  };
  await show('join');
  const j = await info(guest), jh = await info(host);
  const joinOk = /Rival adds/.test(j.hudTurn) && /Chain 0/.test(j.hudCount) && j.pads === 4
    && /Rival adds/.test(j.result)
    && /You adds/.test(jh.hudTurn) && /Chain 0/.test(jh.hudCount);
  console.log('join ok', joinOk);

  async function press(p, pad, label) {
    await p.keyboard.press(String(pad + 1));
    await sleep(700);
    await show(label);
  }
  // partita 1: host aggiunge 0; guest echeggia 0 aggiunge 1; host echeggia 0,1 aggiunge 2; guest sbaglia (1 invece di 0)
  let ok1 = joinOk;
  if (ok1) {
    await press(host, 0, 'h add0');
    let g = await info(guest);
    ok1 = /You echoes/.test(g.hudTurn) && /Chain 1/.test(g.hudCount) && /Your turn: echo 1 step/.test(g.result);
    console.log('guest turn chain1 ok', ok1);
  }
  if (ok1) {
    await press(guest, 0, 'g echo0');
    await press(guest, 1, 'g add1');
    const h = await info(host);
    ok1 = /You echoes/.test(h.hudTurn) && /Chain 2/.test(h.hudCount);
    console.log('host turn chain2 ok', ok1);
  }
  if (ok1) {
    await press(host, 0, 'h echo0');
    await press(host, 1, 'h echo1');
    await press(host, 2, 'h add2');
    const g = await info(guest);
    ok1 = /You echoes/.test(g.hudTurn) && /Chain 3/.test(g.hudCount);
    console.log('guest turn chain3 ok', ok1);
  }
  if (ok1) {
    await press(guest, 1, 'g wrong');
    await sleep(2500);
    const h = await info(host), g = await info(guest);
    await show('m1 over');
    ok1 = h.panel && g.panel && h.ovName === 'You win!' && g.ovName === 'Rival wins'
      && /Chain 3/.test(h.hudCount) && /Chain 3/.test(g.hudCount)
      && /chain reached 3/.test(h.ovText) && /chain reached 3/.test(g.ovText);
    console.log('match1 ok', ok1, h.ovName, '/', g.ovName);
  }

  let ok2 = false;
  if (ok1) {
    await guest.click('#ov-primary');
    await sleep(800);
    await host.click('#ov-primary');
    let started = false;
    for (let i = 0; i < 40 && !started; i++) {
      const h = await info(host), g = await info(guest);
      started = !h.panel && !g.panel
        && /You adds/.test(g.hudTurn) && /Chain 0/.test(g.hudCount)
        && /You start — add the first colour/.test(g.result)
        && /Rival adds/.test(h.hudTurn) && /Chain 0/.test(h.hudCount);
      if (!started) await sleep(250);
    }
    await show('rematch');
    console.log('rematch started guest first:', started);
    if (started) {
      // guest aggiunge 3; host echeggia 3 aggiunge 2; guest sbaglia (0 invece di 3) -> host vince
      await press(guest, 3, 'g add3');
      let h = await info(host);
      ok2 = /You echoes/.test(h.hudTurn) && /Chain 1/.test(h.hudCount);
      if (ok2) {
        await press(host, 3, 'h echo3');
        await press(host, 2, 'h add2');
        const g = await info(guest);
        ok2 = /You echoes/.test(g.hudTurn) && /Chain 2/.test(g.hudCount);
      }
      if (ok2) {
        await press(guest, 0, 'g wrong2');
        await sleep(2500);
        h = await info(host);
        const g = await info(guest);
        await show('m2 over');
        ok2 = h.panel && g.panel && h.ovName === 'You win!' && g.ovName === 'Rival wins'
          && /chain reached 2/.test(h.ovText) && /chain reached 2/.test(g.ovText);
      }
      console.log('match2 ok', ok2);
    }
  }
  console.log('--- ERROR LOGS (' + logs.length + ') ---');
  logs.slice(0, 15).forEach(l => console.log(l));
  await browser.close(); server.close();
  process.exit(logs.length || !ok1 || !ok2 ? 2 : 0);
})().catch(e => { console.error('SCRIPT FAIL', e.message); logs.slice(0, 15).forEach(l => console.log(l)); process.exit(1); });
