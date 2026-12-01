// 语法背诵模式回归：入口 → 讲解卡 → 测验 → 反馈 → 结算 → 进度落盘
// 用法：node tools/check_gstudy.js（需要本地服务跑在 8765）
const { JSDOM, VirtualConsole } = require('jsdom');
const path = require('path');
const BASE = 'http://127.0.0.1:8765/index.html';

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
  const ok = (label, cond, extra) => {
    console.log('  ' + (cond ? '✓' : '✗') + ' ' + label + (extra ? '　' + extra : ''));
    if (!cond) bad++;
  };

  // 等首屏加载完
  const t0 = Date.now();
  while (Date.now() - t0 < 15000) {
    if (/全库\s*\d+\s*词/.test((q('#view') || {}).textContent || '')) break;
    await wait(120);
  }
  const nav = async h => {
    win.location.hash = '#' + h;
    win.dispatchEvent(new win.Event('hashchange'));
    await wait(360);
  };

  await nav('grammar');
  console.log('== 入口 ==');
  const startBtn = q('[data-gstart]');
  ok('列表页有「开始背诵」按钮', !!startBtn, startBtn ? startBtn.textContent.replace(/\s+/g, ' ').trim() : '');
  const subTxt = (q('.g-start-sub') || {}).textContent || '';
  ok('统计行有未学 / 到期 / 已学过', /未学/.test(subTxt) && /到期/.test(subTxt) && /已学过/.test(subTxt),
    subTxt.replace(/\s+/g, ' ').trim());
  const undoneBefore = Number((subTxt.match(/未学\s*(\d+)/) || [])[1]);

  console.log('\n== 开始一轮 ==');
  startBtn.click();
  await wait(400);
  const wrap = q('#study-wrap');
  ok('背诵层已打开', wrap.style.display === 'flex');
  const prog = (q('#study-wrap .study-top > div:last-child') || {}).textContent || '';
  ok('顶部有进度', /1\s*\/\s*\d+/.test(prog), prog.trim());

  // 正面：语法形式 + 「看讲解」
  const formTxt = (q('.gfc-form') || {}).textContent || '';
  ok('正面显示语法形式', formTxt.length > 1, formTxt);
  const flip = q('[data-g="flip"]');
  ok('有「看讲解」按钮', !!flip);
  flip.click();
  await wait(260);

  console.log('\n== 讲解卡 ==');
  const revForm = (q('.grev-form') || {}).textContent || '';
  ok('讲解卡有语法形式', revForm === formTxt, revForm);
  const rows = qa('.grev-row b').map(b => b.textContent.trim());
  ok('含接续', rows.includes('接续'), rows.join(' / '));
  ok('含怎么用', rows.includes('怎么用'));
  const exs = qa('.grev-ex');
  ok('例句 >= 2 条', exs.length >= 2, exs.length + ' 条');
  const kws = qa('.grev-ko .kw');
  ok('讲解卡例句可点词', kws.length > 0, kws.length + ' 个词');

  console.log('\n== 测验 ==');
  const known = q('[data-g="known"]');
  ok('有「记住了，测一下」', !!known);
  known.click();
  await wait(260);
  const opts = qa('#study-wrap .opt');
  ok('出 4 个选项', opts.length === 4, opts.length + ' 个');
  const tag = (q('#study-wrap .q-tag') || {}).textContent || '';
  ok('题干说明题型', /看.*选/.test(tag), tag);
  opts[0].click();
  await wait(260);
  const fb = q('#fb-slot .feedback');
  ok('有答题反馈', !!fb, fb ? fb.className : '');
  ok('反馈里有正确答案', /接续：/.test((q('#fb-slot') || {}).textContent || ''));
  const nextBtn = q('#fb-slot [data-g="next"]');
  ok('有「下一题」', !!nextBtn);

  const progBefore = (q('#study-wrap .study-top > div:last-child') || {}).textContent || '';
  nextBtn.click();
  await wait(320);
  const progAfter = (q('#study-wrap .study-top > div:last-child') || {}).textContent || '';
  ok('进度前进', progBefore !== progAfter, progBefore.trim() + ' → ' + progAfter.trim());

  console.log('\n== 进度落盘 ==');
  const saved = JSON.parse(win.localStorage.getItem('krlearn.v1') || '{}');
  const gp = saved.gprog || {};
  ok('gprog 已写入', Object.keys(gp).length >= 1, Object.keys(gp).join(','));
  const one = Object.values(gp)[0] || {};
  ok('卡片字段完整', ['due', 'stability', 'difficulty', 'reps', 'state'].every(k => k in one),
    'due=' + (one.due ? new Date(one.due).toISOString().slice(0, 16) : '-'));

  console.log('\n== 关闭 ==');
  q('#study-wrap [data-g="close"]').click();
  await wait(300);
  ok('背诵层已关闭', q('#study-wrap').style.display === 'none');

  await nav('grammar');
  const sub2 = (q('.g-start-sub') || {}).textContent || '';
  const undone2 = (sub2.match(/未学\s*(\d+)/) || [])[1];
  ok('列表统计已更新（未学 -1）', undone2 === String(undoneBefore - 1), sub2.replace(/\s+/g, ' ').trim());

  console.log('\n== 详情页单条测验 ==');
  const firstItem = q('#g-list .g-item');
  firstItem.click();
  await wait(360);
  const gt = q('[data-gtest]');
  ok('详情页有「测一测这条」', !!gt);
  gt.click();
  await wait(400);
  ok('直接出题（不先看讲解）', qa('#study-wrap .opt').length === 4,
    qa('#study-wrap .opt').length + ' 选项 / 有讲解卡 ' + !!q('[data-g="flip"]'));
  q('#study-wrap [data-g="close"]').click();
  await wait(260);

  console.log('\nJS 错误：', errs.length ? errs.slice(0, 3) : '无');
  const pass = !errs.length && !bad;
  console.log('RESULT:', pass ? 'PASS' : 'FAIL');
  dom.window.close();
  process.exit(pass ? 0 : 1);
})();
