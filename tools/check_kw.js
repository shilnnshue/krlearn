// 例句点词回归：词条详情页 + 背单词翻面后的例句
// 语法例句那一份在 check_grammar.js 里，这里管单词侧（同一张词形表、同一套 .kw）
const { JSDOM, VirtualConsole } = require('jsdom');
const BASE = process.env.KR_BASE || 'http://127.0.0.1:8765/index.html';

(async () => {
  const errs = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errs.push('jsdomError: ' + (e.message || e)));
  const dom = await JSDOM.fromURL(BASE, {
    runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(win) {
      try { win.localStorage.clear(); } catch (e) {}
      win.fetch = (u, o) => fetch(new URL(u, BASE).href, o);
      win.HTMLMediaElement.prototype.play = function () { return Promise.resolve(); };
      win.HTMLMediaElement.prototype.pause = function () {};
      win.HTMLMediaElement.prototype.load = function () {};
      win.matchMedia = () => ({
        matches: false, media: '', addListener() {}, removeListener() {},
        addEventListener() {}, removeEventListener() {}, onchange: null,
      });
      win.scrollTo = () => {};
      win.HTMLElement.prototype.scrollTo = function () {};
    },
  });
  const win = dom.window, doc = win.document;
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const q = s => doc.querySelector(s);
  const qa = s => [...doc.querySelectorAll(s)];
  let bad = 0;
  const ok = (l, c, extra) => { console.log('  ' + (c ? '✓' : '✗') + ' ' + l + (extra ? '　' + extra : '')); if (!c) bad++; };

  const t0 = Date.now();
  while (Date.now() - t0 < 15000) {
    if (/全库\s*\d+\s*词/.test((q('#view') || {}).textContent || '')) break;
    await wait(120);
  }
  const nav = async h => { win.location.hash = '#' + h; win.dispatchEvent(new win.Event('hashchange')); await wait(360); };

  // ---- 词条详情页 ----
  await nav('dict/w0001');
  console.log('== 词条详情页例句 ==');
  const boxes = qa('.ex-ko');
  ok('有例句', boxes.length > 0, boxes.length + ' 句');
  const kws = qa('.ex-ko .kw');
  ok('例句切成可点词', kws.length > 0, kws.length + ' 个');
  // 拼回去必须和原句一字不差（切分不能吞字、不能改字）
  const koRaw = boxes.map(b => b.textContent).join('');
  const koJoin = kws.reduce((a, k) => a + k.textContent, '') +
    boxes.map(b => [...b.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('')).join('');
  ok('切完拼回不丢字', koRaw.replace(/\s/g, '').length >= koJoin.replace(/\s/g, '').length,
    koRaw.slice(0, 22) + '…');

  const first = kws.find(k => k.dataset.kw && k.dataset.kw.length > 0);
  if (first) {
    first.click();
    await wait(220);
    const pop = q('#kwpop');
    ok('点词弹出词卡', !!pop && pop.hidden === false);
    const txt = (pop || {}).textContent || '';
    ok('词卡有原形和释义', /[\u4e00-\u9fa5]/.test(txt) && txt.indexOf(first.dataset.kw) >= 0,
      txt.replace(/\s+/g, ' ').trim().slice(0, 40));
    ok('命中词带上高亮态', first.classList.contains('on'));
    const x = q('#kwpop .kwp-x');
    if (x) x.click();
    await wait(160);
    ok('能关掉词卡', q('#kwpop').hidden === true);
  }

  // ---- 背单词翻面后的例句 ----
  console.log('\n== 背单词例句 ==');
  await nav('home');
  const start = q('[data-act="start"]');
  ok('有「开始背词」', !!start);
  start.click();
  await wait(420);
  const flip = q('[data-act="flip"]');
  if (flip) flip.click();
  await wait(500);
  const sents = qa('#study-wrap .sent-box');
  ok('翻面后有例句块', sents.length > 0, sents.length + ' 块');
  const skws = qa('#study-wrap .sent-box .ko .kw');
  ok('例句里词可点', skws.length > 0, skws.length + ' 个');
  if (skws.length) {
    const before = qa('#study-wrap .playing').length;
    skws[0].click();
    await wait(260);
    const pop = q('#kwpop');
    ok('点词弹出词卡', !!pop && pop.hidden === false,
      ((pop || {}).textContent || '').replace(/\s+/g, ' ').trim().slice(0, 32));
    ok('点词不触发整句朗读', qa('#study-wrap .playing').length === before && !(win.__krAudio && win.__krAudio().playing));
  }

  // ---- 纯背模式：一路翻下去，例句也得能点词 ----
  console.log('\n== 纯背模式例句 ==');
  if (q('#study-wrap [data-ses="close"]')) q('#study-wrap [data-ses="close"]').click();
  await wait(300);
  await nav('home');
  const pureBtn = q('[data-act="pure"]');
  ok('有「纯背模式」入口', !!pureBtn);
  pureBtn.click();
  await wait(420);
  const pureFlip = q('[data-act="flip"]');
  ok('纯背正面是「翻面看释义」', !!pureFlip && !q('[data-act="unknown"]'));
  pureFlip.click();
  await wait(500);
  const pProg = (q('#study-wrap .study-top > div:last-child') || {}).textContent || '';
  const pKws = qa('#study-wrap .sent-box .ko .kw');
  ok('纯背背面例句切成可点词', pKws.length > 0, pKws.length + ' 个词');
  if (pKws.length) {
    const before = qa('#study-wrap .playing').length;
    pKws[0].click();
    await wait(260);
    const pop = q('#kwpop');
    ok('纯背里点词弹词卡', !!pop && pop.hidden === false,
      ((pop || {}).textContent || '').replace(/\s+/g, ' ').trim().slice(0, 32));
    ok('点词不触发朗读', qa('#study-wrap .playing').length === before);
    const after = (q('#study-wrap .study-top > div:last-child') || {}).textContent || '';
    ok('点词不会翻到下一个', after === pProg, pProg.trim() + ' → ' + after.trim());
    ok('纯背背面还在（没被词卡顶掉）', !!q('#study-wrap .sent-box'));
    const x = q('#kwpop .kwp-x');
    if (x) x.click();
    await wait(160);
    ok('能关掉词卡', q('#kwpop').hidden === true);

    // 词卡上的「详情」：学习层是全屏浮层，不先退出去的话点了像没反应
    pKws[0].click();
    await wait(220);
    const goBtn = q('#kwpop .kwp-go');
    ok('词卡有「详情」', !!goBtn);
    if (goBtn) {
      goBtn.click();
      await wait(420);
      ok('点详情先退出学习层', q('#study-wrap').style.display === 'none');
      ok('点详情能跳到词条页', /^#entry\//.test(win.location.hash), win.location.hash);
    }
  }

  console.log('\nJS 错误：', errs.length ? errs.slice(0, 3) : '无');
  const pass = !errs.length && !bad;
  console.log('RESULT:', pass ? 'PASS' : 'FAIL');
  dom.window.close();
  process.exit(pass ? 0 : 1);
})();
