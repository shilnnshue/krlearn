// 学习记录回归：按天记 id → 记录页能回看 → 能单独再练 → 只留 120 天
// 用法：node tools/check_history.js（需要本地服务跑在 8765）
const { JSDOM, VirtualConsole } = require('jsdom');
const BASE = 'http://127.0.0.1:8765/index.html';
const SKEY = 'krlearn.v1';

const boot = async (seed) => {
  const errs = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errs.push('jsdomError: ' + (e.message || e)));
  const dom = await JSDOM.fromURL(BASE, {
    runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(win) {
      try { win.localStorage.clear(); } catch (e) {}
      if (seed) win.localStorage.setItem(SKEY, seed);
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
  const nav = async h => {
    win.location.hash = '#' + h;
    win.dispatchEvent(new win.Event('hashchange'));
    await wait(400);
  };
  const t0 = Date.now();
  while (Date.now() - t0 < 15000) {
    if (/全库\s*\d+\s*词/.test((q('#view') || {}).textContent || '')) break;
    await wait(120);
  }
  return { dom, win, doc, wait, q, qa, nav, errs };
};

const dayKey = (back) => {
  const d = new Date(); d.setDate(d.getDate() - back);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
};

(async () => {
  let bad = 0;
  const ok = (label, cond, extra) => {
    console.log('  ' + (cond ? '✓' : '✗') + ' ' + label + (extra ? '　' + extra : ''));
    if (!cond) bad++;
  };

  // ================= 第一轮：从零学几个词 =================
  let s = await boot(null);
  let { win, q, qa, nav, wait } = s;

  console.log('== 学 4 个词 ==');
  await nav('home');
  q('[data-act="quick"]').click();
  await wait(400);
  const learned = [];
  for (let i = 0; i < 4; i++) {
    const wd = q('#study-wrap .flashcard .word');
    if (!wd) break;
    learned.push(wd.textContent.trim());
    const b = q('[data-act="known-fast"]');
    if (!b) break;
    b.click();
    await wait(400);
  }
  const c = q('#study-wrap [data-ses="close"]');
  if (c) c.click();
  await wait(300);

  const db = JSON.parse(win.localStorage.getItem(SKEY) || '{}');
  const today = Object.keys(db.hist || {})[0];
  ok('今天写进了 hist', !!today, today || '无');
  const h0 = (db.hist || {})[today] || {};
  ok('记下了具体是哪些词', (h0.n || []).length === 4, (h0.n || []).join(','));
  ok('id 是单词的 w 前缀', (h0.n || []).every(id => /^w\d+$/.test(id)));

  console.log('\n== 背一条语法 ==');
  await nav('grammar');
  q('[data-gstart]').click();
  await wait(500);
  if (q('[data-g="flip"]')) { q('[data-g="flip"]').click(); await wait(200); }
  if (q('[data-g="known"]')) { q('[data-g="known"]').click(); await wait(200); }
  const o = qa('#study-wrap .opt');
  if (o.length) { o[0].click(); await wait(300); }
  if (q('#study-wrap [data-g="close"]')) { q('#study-wrap [data-g="close"]').click(); await wait(300); }
  const db2 = JSON.parse(win.localStorage.getItem(SKEY) || '{}');
  const allIds = ((db2.hist || {})[today] || {}).n || [];
  ok('语法 id 也进了同一天的记录', allIds.some(id => /^g\d+$/.test(id)),
    allIds.filter(id => /^g/.test(id)).join(',') || '无');

  console.log('\n== 记录页 ==');
  await nav('stats');
  const goRow = q('[data-go="history"]');
  ok('统计页有「每天学了什么」入口', !!goRow);
  goRow.click();
  await wait(400);
  const rows = qa('[data-go^="history/"]');
  ok('记录页列出今天', rows.length === 1, rows.length + ' 天');
  const rowTxt = (rows[0] || {}).textContent.replace(/\s+/g, ' ').trim();
  ok('行上词和语法分开数', /今天/.test(rowTxt) && /新学\s*4\s*词/.test(rowTxt) && /语法\s*1\s*条/.test(rowTxt), rowTxt);

  rows[0].click();
  await wait(400);
  const dayTitle = (q('#view .sec-title') || {}).textContent.replace(/\s+/g, ' ').trim();
  ok('详情页标题是「今天 + 日期」', /今天/.test(dayTitle) && dayTitle.indexOf(today) > 0, dayTitle);
  const entryRows = qa('#view [data-entry]');
  ok('详情页列出当天的词', entryRows.length === 4, entryRows.length + ' 个');
  // 行里得有真文字：只数节点会漏掉「id 映射成字符串、w.korean 全空」这种
  const korean = entryRows.map(r => (r.querySelector('.r-title') || {}).textContent || '');
  ok('每行都写上了韩文原词', korean.every(t => /[가-힣]/.test(t)), korean.join(' '));
  ok('详情页的行能点进词条', entryRows.every(r => /^w\d+$/.test(r.dataset.entry)),
    entryRows.map(r => r.dataset.entry).join(','));
  const gramRows = qa('#view [data-go^="grammar/"]');
  ok('详情页也列出当天的语法', gramRows.length >= 1, gramRows.length + ' 条');
  const drill = q('[data-histdrill]');
  ok('有「把这天的词再练一遍」', !!drill, drill ? drill.textContent.trim() : '');

  console.log('\n== 再练一遍 ==');
  drill.click();
  await wait(500);
  const prog = (q('#study-wrap .study-top > div:last-child') || {}).textContent || '';
  ok('只排这一天的词（4 个）', /1\s*\/\s*4/.test(prog), prog.trim());
  const stem = (q('#study-wrap .flashcard .word') || q('#study-wrap .q-stem') || {}).textContent || '';
  ok('出的是学过的词', !!stem, stem.replace(/\s+/g, ' ').trim().slice(0, 30));
  if (q('#study-wrap [data-ses="close"]')) { q('#study-wrap [data-ses="close"]').click(); await wait(300); }

  ok('第一轮没有 JS 报错', s.errs.length === 0, s.errs.slice(0, 2).join(' | '));
  win.close();

  // ================= 第二轮：带着 140 天旧记录启动 =================
  console.log('\n== 记录不会无限长 ==');
  const seed = JSON.parse(win.localStorage.getItem(SKEY) || '{}');
  seed.hist = {};
  for (let i = 1; i <= 140; i++) seed.hist[dayKey(i)] = { n: ['w0001'], r: [] };
  seed.hist[dayKey(0)] = { n: ['w0002'], r: [] };
  s = await boot(JSON.stringify(seed));
  win = s.win; q = s.q; qa = s.qa; nav = s.nav; wait = s.wait;

  await nav('history');
  const beforeN = qa('[data-go^="history/"]').length;
  ok('启动时带着 141 天记录', beforeN === 141, beforeN + ' 天');

  // 学一个词触发 save，顺带触发裁剪
  await nav('home');
  q('[data-act="quick"]').click();
  await wait(400);
  const kb = q('[data-act="known-fast"]');
  if (kb) { kb.click(); await wait(400); }
  if (q('#study-wrap [data-ses="close"]')) { q('#study-wrap [data-ses="close"]').click(); await wait(300); }

  const after = JSON.parse(win.localStorage.getItem(SKEY) || '{}');
  const n = Object.keys(after.hist || {}).length;
  ok('超过 120 天会被裁掉', n <= 121, '现在 ' + n + ' 天');
  ok('今天还在', !!after.hist[dayKey(0)]);
  ok('最老的那天被删了', !after.hist[dayKey(140)]);

  ok('第二轮没有 JS 报错', s.errs.length === 0, s.errs.slice(0, 2).join(' | '));
  win.close();

  console.log('\n' + (bad ? ('✗ ' + bad + ' 条不通过') : '✓ 学习记录全部通过'));
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
