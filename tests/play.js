// 자동 점검: 여섯 퍼즐 × 다섯 단계를 실제 터치 좌표로 풀어 보고, 화면 밖으로 나간 버튼이 없는지 본다.
// 실행: node tests/play.js [스크린샷 폴더]
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), out = process.argv[2];
const types = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const SIZES = [[360, 640], [390, 844], [844, 390], [820, 1180]];
const GAMES = ['jigsaw', 'shadow', 'memory', 'pattern', 'feed', 'maze'];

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
  await Promise.all(SIZES.map(async ([width, height]) => { // 화면 크기별로 동시에 돌린다
    const ctx = await b.newContext({ viewport: { width, height }, hasTouch: true, ignoreHTTPSErrors: true });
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
    await inside('home'); await shot('home');
    for (const g of GAMES) for (let lv = 1; lv <= 5; lv++) {
      await p.evaluate(([g, lv]) => { DinoApp.S.lv[g] = lv; DinoApp.S.streak[g] = 0; DinoApp.S.sec = 0; DinoApp.S.stamps = 0; DinoApp.play(g); }, [g, lv]);
      await p.waitForTimeout(g === 'jigsaw' || g === 'memory' ? 400 : 60);
      await inside(g + lv); if ([1, 3, 4, 5].includes(lv)) await shot(g + lv);
      if (g === 'jigsaw') {
        for (const i of await p.$$eval('.piece', (l) => l.map((e) => e.dataset.i))) {
          const [a, h] = await p.$eval(`.piece[data-i="${i}"]`, (e) => { const r = e.getBoundingClientRect(), s = e.parentNode.getBoundingClientRect(); return [[r.x + r.width / 2, r.y + r.height / 2], [e._home[0] + s.x, e._home[1] + s.y]]; });
          await p.mouse.move(...a); await p.mouse.down(); await p.mouse.move(...h, { steps: 3 }); await p.mouse.up();
        }
      } else if (g === 'shadow' || g === 'pattern') {
        await p.evaluate(() => DinoApp.cur.hint()); await p.locator('.opt.hint').dispatchEvent('click');
      } else if (g === 'memory') {
        await p.waitForFunction(() => !document.querySelector('.mem.up'));
        const ids = await p.$$eval('.mem', (l) => [...new Set(l.map((e) => e.dataset.id))]);
        for (const id of ids) for (const k of [0, 1]) await p.locator(`.mem[data-id="${id}"]`).nth(k).click();
      } else if (g === 'feed') {
        await p.evaluate(() => DinoApp.cur.hint()); 
        for (let n = 0; n < 12; n++) { // 힌트가 가리키는 만큼 접시에 담는다
          const h = p.locator('button.food.hint'); if (!(await h.count())) { await p.evaluate(() => DinoApp.cur.hint()); if (!(await h.count())) break; }
          await h.first().dispatchEvent('click');
        }
        await inside(g + lv + '-full'); await p.click('#done');
      } else {
        const pts = await p.evaluate(() => DinoApp.cur.solution());
        await p.mouse.move(...pts[0]); await p.mouse.down(); for (const q of pts.slice(1)) await p.mouse.move(...q); await p.mouse.up();
      }
      const ok = await p.waitForSelector('.win #next', { timeout: 3000 }).catch(() => 0);
      if (ok) solvedCount++; else { bad.push(`${width} ${g}${lv}: 풀리지 않음`); await shot('FAIL-' + g + lv); }
      if (g === 'maze' && lv === 1) await shot('win');
    }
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
  console.log(`푼 퍼즐 ${solvedCount} / ${SIZES.length * 30}`); console.log(bad.length ? '문제:\n' + bad.join('\n') : '문제 없음');
  process.exit(bad.length ? 1 : 0);
})();
