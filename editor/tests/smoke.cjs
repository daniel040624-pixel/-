// 편집기 스모크 테스트 — 기능을 바꾼 뒤 "안 깨졌는지" 빠르게 확인
//
//   필요: node, ffmpeg, playwright (npm i -D playwright && npx playwright install chromium)
//   실행: node editor/tests/smoke.cjs
//
// 테스트 영상(말소리 4덩어리 + 무음)을 만들어 → 자동 편집 → 재생 → 내보내기까지 확인합니다.
// 자동 자막(AI)은 모델 다운로드가 필요해 여기서는 끄고 검사합니다.
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'bve-smoke-'));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

function serve() {
  return new Promise((res) => {
    const srv = http.createServer((req, rsp) => {
      const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
      if (!p.startsWith(ROOT) || !fs.existsSync(p)) {
        rsp.writeHead(404);
        return rsp.end();
      }
      rsp.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream' });
      fs.createReadStream(p).pipe(rsp);
    });
    srv.listen(0, () => res(srv));
  });
}

function fixture() {
  const out = path.join(TMP, 'talk.webm');
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30:duration=10',
    '-f', 'lavfi', '-i', "aevalsrc='0.4*sin(2*PI*330*t)*sin(2*PI*3*t)*(between(t,0.5,2)+between(t,3,5)+between(t,5.4,6.5)+between(t,8,9.5))+0.002*random(0)':s=48000:d=10",
    '-c:v', 'libvpx-vp9', '-b:v', '1M', '-c:a', 'libopus', '-shortest', out]);
  return out;
}

const checks = [];
const check = (name, ok, detail = '') => {
  checks.push({ name, ok });
  console.log(`${ok ? '✔' : '✘'} ${name}${detail ? ' — ' + detail : ''}`);
};

(async () => {
  const video = fixture();
  const srv = await serve();
  const url = `http://localhost:${srv.address().port}/index.html`;
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    await page.goto(url);
    await page.waitForFunction(() => window.__bve, null, { timeout: 15000 });
    check('앱 시작', true);

    await page.evaluate(() => {
      const b = window.__bve.store.brand;
      b.autoCaptions.enabled = false;
      b.intro.enabled = true;
    });
    await page.fill('.panel input[type=text]', '테스트 *후킹*');
    await page.setInputFiles('.dropzone.big input[type=file]', video);
    await page.waitForFunction(() => window.__bve.store.project.segments.length > 0 && !window.__bve.store.busy, null, { timeout: 30000 });
    const p = await page.evaluate(() => window.__bve.store.project);
    const media = p.segments.filter((s) => s.type === 'media');
    check('무음 컷: 말소리 4구간', media.length === 4, `${media.length}개`);
    check('펀치인 줌 교차', media.some((s) => s.zoom > 1) && media.some((s) => s.zoom === 1));
    check('인트로/아웃트로 카드', p.segments[0].type === 'card' && p.segments[p.segments.length - 1].type === 'card');
    check('후킹 타이틀', p.overlays.some((o) => o.kind === 'hook'));

    await page.click('#playBtn');
    await page.waitForTimeout(1500);
    const t = await page.evaluate(() => window.__bve.store.time);
    await page.click('#playBtn');
    check('재생', t > 1, `${t.toFixed(2)}초 진행`);

    const n0 = media.length + 2;
    await page.evaluate(() => window.__bve.player.seek(2));
    await page.click('#preview');
    await page.keyboard.press('s');
    const n1 = await page.evaluate(() => window.__bve.store.project.segments.length);
    await page.keyboard.press('Control+z');
    const n2 = await page.evaluate(() => window.__bve.store.project.segments.length);
    check('자르기 + 실행취소', n1 === n0 + 1 && n2 === n0, `${n0}→${n1}→${n2}`);

    const dl = page.waitForEvent('download', { timeout: 90000 });
    await page.click('#exportBtn');
    const file = path.join(TMP, 'out.bin');
    await (await dl).saveAs(file);
    const size = fs.statSync(file).size;
    check('내보내기', size > 50000, `${(size / 1024).toFixed(0)}KB`);
    try {
      const probe = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file]).toString().trim();
      check('출력 해상도 1080x1920', probe.includes('1080,1920'), probe.split('\n')[0]);
    } catch {
      /* ffprobe 없으면 생략 */
    }
    const snapped = await page.evaluate(async () => {
      const { chunksToCaptions } = await import('./js/captions.js');
      const chunks = [{ timestamp: [0, 7], text: '안녕하세요. 오늘은 편집기를 소개합니다.' }, { timestamp: [7, 14], text: '감사합니다.' }];
      return chunksToCaptions(chunks, 'm', { maxChars: 14, maxLines: 2 }, 17, [{ s: 1.5, e: 7.4 }, { s: 8.8, e: 15.8 }]);
    });
    check('자막 시간을 말소리 구간에 맞춤', snapped[0].s === 1.5 && snapped[snapped.length - 1].e === 15.8,
      snapped.map((c) => `${c.s.toFixed(1)}-${c.e.toFixed(1)}`).join(' '));
    check('페이지 오류 없음', errors.length === 0, errors.join(' | '));
  } catch (err) {
    check('예외 없이 완료', false, err.message);
  } finally {
    await browser.close();
    srv.close();
    fs.rmSync(TMP, { recursive: true, force: true });
  }
  const failed = checks.filter((c) => !c.ok).length;
  console.log(failed ? `\n${failed}개 실패` : '\n모두 통과');
  process.exit(failed ? 1 : 0);
})();
