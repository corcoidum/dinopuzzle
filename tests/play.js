// 자동 점검: 열한 놀이 × 여덟 단계를 실제 터치 좌표로 풀어 보고, 화면 밖으로 나간 버튼이 없는지 본다.
// 실행: node tests/play.js [스크린샷 폴더]   (일부만: ONLY=ten,tens node tests/play.js)
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), out = process.argv[2];
const types = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const SIZES = [[360, 640], [390, 844], [844, 390], [820, 1180]];
const GAMES = ['jigsaw', 'shadow', 'memory', 'pattern', 'feed', 'maze', 'join', 'cut', 'ten', 'tens', 'hundred'].filter((g) => !process.env.ONLY || process.env.ONLY.split(',').includes(g));
// 시간을 줄이려고 놀이를 여섯 묶음으로 나눠 화면 크기마다 동시에 돌린다
const JOBS = SIZES.flatMap((z) => [0, 1, 2, 3, 4, 5].map((k) => [z, GAMES.filter((_, i) => i % 6 === k), k === 0]));

(async () => {
  const server = http.createServer((q, r) => {
    const f = path.join(root, q.url === '/' ? 'index.html' : path.basename(q.url));
    if (!fs.existsSync(f)) return r.writeHead(404).end();
    r.writeHead(200, { 'content-type': types[path.extname(f)] || 'text/plain' }); fs.createReadStream(f).pipe(r);
  }).listen(0);
  const url = `http://localhost:${server.address().port}/`;
  const proxy = process.env.HTTPS_PROXY && { server: process.env.HTTPS_PROXY, bypass: 'localhost' };
  const b = await chromium.launch({ proxy });
  const bad = []; let solvedCount = 0;
  await Promise.all(JOBS.map(async ([[width, height], games, extra]) => { // 화면 크기별로 동시에 돌린다
    const ctx = await b.newContext({ viewport: { width, height }, hasTouch: true, ignoreHTTPSErrors: true });
    ctx.setDefaultTimeout(8000); // 한 곳에서 막혀도 전체가 멈추지 않게 한다
    const p = await ctx.newPage();
    p.on('pageerror', (e) => bad.push(`${width}: ${e.message}`));
    const shot = async (n) => out && p.screenshot({ path: `${out}/${width}-${n}.png` });
    await p.goto(url); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(300);
    const inside = async (n) => { // 버튼이 화면을 벗어나거나 서로 겹치는지 확인
      const r = await p.evaluate(() => {
        const l = [...document.querySelectorAll('button,.maze,.ask,.plate,.seq,.feed,.board')].map((e) => [e.id || e.className, e.getBoundingClientRect(), e]);
        const o = l.filter(([, r]) => r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1).map(([n]) => 'out ' + n);
        for (const [i, [n, a, x]] of l.entries()) for (const [m, c, y] of l.slice(i + 1)) if (!x.contains(y) && !y.contains(x) && Math.min(a.right, c.right) - Math.max(a.left, c.left) > 3 && Math.min(a.bottom, c.bottom) - Math.max(a.top, c.top) > 3) o.push(`overlap ${n}/${m}`);
        return [...new Set(o)];
      });
      if (r.length) bad.push(`${width}x${height} ${n}: ${r.join(', ')}`);
    };
    if (extra) { await inside('home'); await shot('home'); await p.click('[data-t=number]'); await inside('home2'); await shot('home2'); }
    for (const g of games) for (let lv = 1; lv <= 8; lv++) {
      await p.evaluate(([g, lv]) => { DinoApp.S.lv[g] = lv; DinoApp.S.sec = 0; DinoApp.S.stamps = 0; DinoApp.play(g); }, [g, lv]);
      await p.waitForTimeout(g === 'jigsaw' || g === 'memory' ? 400 : 60);
      await inside(g + lv); await shot(g + lv);
      if (g === 'jigsaw') {
        for (let i; (i = await p.evaluate(() => [...document.querySelectorAll('.piece:not(.ok)')].find((e) => e.style.display !== 'none')?.dataset.i)); ) {
          const [a, h] = await p.$eval(`.piece[data-i="${i}"]`, (e) => { const r = e.getBoundingClientRect(), s = e.parentNode.getBoundingClientRect(); return [[r.x + r.width / 2, r.y + r.height / 2], [e._home[0] + s.x, e._home[1] + s.y]]; });
          await p.mouse.move(...a); await p.mouse.down(); await p.mouse.move(...h, { steps: 3 }); await p.mouse.up();
        }
      } else if (g === 'join' || g === 'cut') {
        if (g === 'join' && lv < 8) { // 위 공룡을 아래 공룡으로 끌어다 붙인다
          const [a, b] = await p.$$eval('.bd', (l) => l.map((e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }));
          await p.mouse.move(...a); await p.mouse.down(); await p.mouse.move(...b, { steps: 5 }); await p.mouse.up();
        }
        for (let n = 0; g === 'cut' && lv < 8 && n < 12 && (await p.$('.nums.wait')); n++) await p.click('#body');
        await p.waitForTimeout(520); await inside(g + lv + '-ans'); await shot(g + lv + '-ans');
        // 화면에 보이는 식을 직접 계산해서 고른다
        const ans = await p.$eval('.eq', (e) => { const [x, op, y, , z] = e.textContent.match(/\d+|[+−=?]/g); const v = op === '+' ? (y === '?' ? z - x : +x + +y) : x === '?' ? +y + +z : x - y; return v; });
        await p.locator(`.nums [data-n="${ans}"]`).click();
      } else if (g === 'ten') {
        // 화면의 식과 조각 숫자만 보고 맞는 묶음을 찾아 하나는 끌고 나머지는 누른다
        const pick = await p.evaluate(() => { const m = document.querySelector('.eq').textContent.match(/\d+/g).map(Number), gap = m.at(-1) - (m.length > 1 ? m[0] : 0), v = [...document.querySelectorAll('.pc')].map((e) => +e.dataset.v); for (let k = 1; k < 1 << v.length; k++) { const s = v.filter((_, i) => (k >> i) & 1); if (s.reduce((a, b) => a + b) === gap) return s; } });
        for (const [i, v] of pick.entries()) {
          const c = p.locator(`.pc[data-v="${v}"]`); if (i) { await c.click(); continue; }
          const a = await c.boundingBox(), f = await p.locator('.field').boundingBox();
          await p.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await p.mouse.down(); await p.mouse.move(f.x + f.width / 2, f.y + f.height / 2, { steps: 4 }); await p.mouse.up();
        }
        await p.waitForTimeout(600); await inside(g + lv + '-ans'); await shot(g + lv + '-ans');
      } else if (g === 'tens') {
        const at = () => p.evaluate(() => [...document.querySelectorAll('.nest [data-u]')].reduce((s, e) => s + +e.dataset.u, 0));
        if (lv < 4) { // 아기만 눌러 10을 넘기면 변신하는지도 함께 본다
          const N = +(await p.textContent('.eq'));
          for (let v; (v = await at()) < N; ) { await p.locator(`.src[data-u="${v === 0 || N - v < 10 ? 1 : 10}"]`).click(); await p.waitForTimeout(v % 10 === 9 && N - v < 10 ? 1200 : 20); }
          if (lv === 1) { // 아기로만 다시 만들어 본다
            while (await at()) await p.locator('.nest [data-u]').first().click();
            for (let v; (v = await at()) < N; ) { await p.locator('.src[data-u="1"]').click(); await p.waitForTimeout(v === 9 ? 1200 : 20); }
            if ((await p.locator('.nest [data-u="10"]').count()) !== 1) bad.push(`${width} 아기 10마리가 변신하지 않음`);
          }
          await p.waitForTimeout(520); await inside(g + lv + '-ans'); await shot(g + lv + '-ans'); await p.click('#done');
        } else if (lv === 5) {
          const big = (await p.textContent('.eq')).includes('큰'), v = (await p.$$eval('.cmp .opt', (l) => l.map((e) => +e.dataset.n))).sort((a, b) => a - b);
          await p.locator(`.cmp [data-n="${v[1]}"]`).click(); await p.waitForTimeout(350); await inside(g + lv + '-ans'); await shot(g + lv + '-ans');
          await p.locator(`.cmp [data-n="${big ? v[3] : v[0]}"]`).click();
        } else {
          for (let n = 0; lv > 5 && n < 40 && (await p.$('.pile2 [data-u]')); n++) { const had = await at(); await p.locator('.pile2 [data-u]').last().click(); await p.waitForTimeout(had % 10 === 9 ? 1200 : 20); }
          await p.waitForTimeout(520); await inside(g + lv + '-ans'); await shot(g + lv + '-ans');
          const eq = await p.textContent('.eq'), v = await at();
          if (lv > 5 && eq.match(/\d+/g).reduce((a, b) => +a + +b) !== v) bad.push(`${width} 십과 하나 ${eq}: 옮긴 뒤 ${v}칸`);
          await p.locator(`.nums [data-n="${v}"]`).click();
        }
      } else if (g === 'hundred') {
        for (let n = 0; n < 5 && !(await p.$('.bone')); n++) {
          await p.waitForFunction(() => document.querySelector('.bone') || (document.querySelector('.hb .q, .hb .sand') && !document.querySelector('.nums .pop')));
          if (await p.$('.bone')) break;
          // 칸의 위치만으로 정답을 구한다
          const ans = await p.evaluate(() => { const c = [...document.querySelectorAll('.hb i')], q = c.findIndex((e) => e.className === 'q'); if (q >= 0) return q + 1; const d = { 오른쪽: 1, 왼쪽: -1, 아래: 10, 위: -10 }; return [...document.querySelectorAll('.ar svg')].reduce((s, a) => s + d[a.getAttribute('aria-label')], c.findIndex((e) => e.className === 'from') + 1); });
          await p.locator(`.nums [data-n="${ans}"]`).click(); await p.waitForTimeout(950);
        }
        await shot(g + lv + '-ans');
      } else if (g === 'shadow' || g === 'pattern') {
        await p.evaluate(() => DinoApp.cur.hint()); await p.locator('.opt.hint').dispatchEvent('click');
      } else if (g === 'memory') {
        await p.waitForFunction(() => !document.querySelector('.mem.up'));
        if (lv === 8 && (await p.$$eval('.tens i', (l) => l.length !== 55 || l.some((e) => e.offsetWidth < 5)))) bad.push(`${width} 점 카드가 보이지 않음`);
        const ids = await p.$$eval('.mem', (l) => [...new Set(l.map((e) => e.dataset.id))]);
        for (const id of ids) for (const k of [0, 1]) await p.locator(`.mem[data-id="${id}"]`).nth(k).click();
      } else if (g === 'feed') {
        await p.evaluate(() => DinoApp.cur.hint()); 
        for (let n = 0; n < 14; n++) { // 힌트가 가리키는 만큼 접시에 담는다
          const h = p.locator('button.food.hint, .who.hint'); if (!(await h.count())) { await p.evaluate(() => DinoApp.cur.hint()); if (!(await h.count())) break; }
          await h.first().dispatchEvent('click'); if (lv > 5) await p.evaluate(() => DinoApp.cur.hint());
        }
        await inside(g + lv + '-full'); await p.click('#done');
      } else {
        const pts = await p.evaluate(() => DinoApp.cur.solution());
        await p.mouse.move(...pts[0]); await p.mouse.down(); for (const q of pts.slice(1)) await p.mouse.move(...q); await p.mouse.up();
      }
      const ok = await p.waitForSelector('.win #next', { timeout: 6000 }).catch(() => 0);
      if (ok) solvedCount++; else { bad.push(`${width} ${g}${lv}: 풀리지 않음`); await shot('FAIL-' + g + lv); }
      if (g === 'maze' && lv === 1) await shot('win');
    }
    if (!extra) return ctx.close();
    // 부화 → 도감 → 부모 화면 → 잠자기
    await p.evaluate(() => { DinoApp.S.stamps = 2; DinoApp.play('maze'); });
    await p.evaluate(() => DinoApp.hatch()); for (let i = 0; i < 3; i++) await p.locator('#egg').dispatchEvent('click');
    await p.waitForSelector('#meet'); await shot('hatch'); await p.click('#meet'); await shot('dino');
    await p.evaluate(() => { Object.keys(DinoApp.DINOS).forEach((i, n) => (DinoApp.S.book[i] = n === 7 ? 0 : 1)); DinoApp.book(); }); await shot('book');
    await p.evaluate(() => DinoApp.parentPage()); await shot('parent');
    await p.evaluate(() => { DinoApp.S.sec = 9999; DinoApp.play('maze'); }); if (!(await p.$('.sleep'))) bad.push('시간 제한이 동작하지 않음'); await shot('sleep');
    await ctx.close();
  }));
  await b.close(); server.close();
  console.log(`푼 퍼즐 ${solvedCount} / ${SIZES.length * GAMES.length * 8}`); console.log(bad.length ? '문제:\n' + bad.join('\n') : '문제 없음');
  process.exit(bad.length ? 1 : 0);
})();
