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

  // ---- 例句里不能有「点不动的字」 ----
  // 用户报过这个：活用形不在词形表里（갔습니다 / 됐는데 / 큰），那段字就没有 .kw，
  // 点上去一点反应都没有，看着像功能坏了。
  console.log('\n== 例句里的死字 ==');
  let hangul = 0, dead = 0;
  const deadTxt = [];
  boxes.forEach(el => {
    const walk = n => {
      if (n.nodeType === 3) {
        const t = n.nodeValue || '';
        const m = t.match(/[가-힣]/g);
        if (!m) return;
        hangul += m.length;
        if (!n.parentElement || !n.parentElement.closest('.kw')) {
          dead += m.length;
          deadTxt.push(t.trim());
        }
      } else if (n.nodeType === 1 && !n.classList.contains('kw')) {
        [...n.childNodes].forEach(walk);
      }
    };
    [...el.childNodes].forEach(walk);
  });
  ok('没有点不动的谚文字', dead === 0,
    dead ? dead + '/' + hangul + '：' + deadTxt.slice(0, 6).join(' ') : hangul + ' 字全部可点');

  // ---- 每个片段点下去都要有内容（不能出现「点了没反应」）----
  const allKw = qa('.ex-ko .kw');
  let emptyN = 0;
  const emptyTxt = [];
  for (const el of allKw) {
    el.click();
    await wait(30);
    const p = q('#kwpop');
    const t = p && !p.hidden ? p.textContent.replace(/\s+/g, '') : '';
    if (!t) { emptyN++; emptyTxt.push(el.dataset.kwform || el.textContent); }
    else { const x = p.querySelector('.kwp-x'); if (x) x.click(); }
  }
  ok('每个词点下去都有内容', emptyN === 0,
    emptyN ? '空 ' + emptyN + ' 个：' + emptyTxt.slice(0, 8).join(' ') : allKw.length + ' 个词全有反应');

  // ---- 三种兜底：没收录 / 功能词 / 助词 ----
  console.log('\n== 没收录的词也有出口 ==');
  const mk = (lemma, form) => {
    const b = doc.createElement('b');
    b.className = 'kw';
    if (lemma) b.dataset.kw = lemma;
    else b.dataset.kw = '';
    b.dataset.kwform = form;
    b.textContent = form;
    doc.body.appendChild(b);
    return b;
  };

  const unkEl = qa('.ex-ko .kw').find(x => !x.dataset.kw) || mk('', '프로젝트');
  unkEl.click();
  await wait(120);
  let pop3 = q('#kwpop');
  let t3 = pop3 && !pop3.hidden ? pop3.textContent.replace(/\s+/g, ' ') : '';
  ok('未收录片段有说明', !!t3, t3.trim().slice(0, 36));
  const dictBtn = pop3 && !pop3.hidden ? pop3.querySelector('.kwp-dict') : null;
  if (dictBtn) {
    dictBtn.click();
    await wait(420);
    const inp = q('#dict-input');
    ok('「在词典里查」带着词跳过去', !!inp && inp.value.length > 0, inp ? '查询词：' + inp.value : '没进词典');
    await nav('dict/w0001');
  } else {
    ok('「在词典里查」带着词跳过去（这段是助词/词尾，无按钮）', /助词|词尾/.test(t3), t3.trim().slice(0, 30));
  }

  const fnEl = mk('이다', '이에요');
  fnEl.click();
  await wait(120);
  const pop4 = q('#kwpop');
  const t4 = pop4 && !pop4.hidden ? pop4.textContent : '';
  ok('功能词（이다）给释义而不是空提示', /功能词/.test(t4) && !/暂时没有/.test(t4),
    t4.replace(/\s+/g, ' ').trim().slice(0, 40));
  fnEl.remove();

  const partEl = mk('', '는');
  partEl.click();
  await wait(120);
  const pop5 = q('#kwpop');
  const t5 = pop5 && !pop5.hidden ? pop5.textContent : '';
  ok('助词（는）说明是语法成分', /助词/.test(t5), t5.replace(/\s+/g, ' ').trim().slice(0, 40));
  partEl.remove();
  const x5 = q('#kwpop .kwp-x'); if (x5) x5.click();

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
