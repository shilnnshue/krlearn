// 学习记录回归：按天记 id / 错题单独记 / 回看 / 单独再练 / 只留 120 天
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

  // ================= 第一轮：学 4 个 + 故意错 1 个 =================
  // 每日新词上限压到 5，一轮就只有 5 张卡，跑完能立刻看到结算页
  let s = await boot(JSON.stringify({ settings: { newPerDay: 5 } }));
  let { win, q, qa, nav, wait } = s;

  console.log('== 学 4 个词 + 故意错 1 个 ==');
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
  // 第 5 个点「不认识」：要进错题记录，也要进 FSRS 的 Again 排期
  const wd5 = q('#study-wrap .flashcard .word');
  const missedKo = wd5 ? wd5.textContent.trim() : '';
  const un = q('[data-act="unknown"]');
  ok('快速模式有「不认识」', !!un);
  if (un) { un.click(); await wait(460); }

  console.log('\n== 结算页「只练这次错的」 ==');
  const resTxt = (q('#study-wrap .study-body') || {}).textContent.replace(/\s+/g, ' ').trim();
  // 快速自评的结算页改成自评口径了（标了几个认识 / 不认识），没有「正确率」。
  ok('走完一轮到结算页', /正确率|标了/.test(resTxt), resTxt.slice(0, 40));
  const rwBtn = q('#study-wrap [data-reswrong]');
  ok('结算页有「只练这次不认识的」', !!rwBtn, rwBtn ? rwBtn.textContent.trim() : '无');
  ok('按钮数字是错的个数（1 个）', !!rwBtn && /1\s*个/.test(rwBtn.textContent), rwBtn ? rwBtn.textContent.trim() : '');
  if (rwBtn) {
    rwBtn.click();
    await wait(500);
    const rp = (q('#study-wrap .study-top > div:last-child') || {}).textContent || '';
    ok('只排答错的那 1 个', /1\s*\/\s*1/.test(rp), rp.trim());
    // hist 会话对已学的词直接出题（不走正面卡），有题面/选项就算正常
    const hasQ = !!(q('#study-wrap .flashcard') || q('#study-wrap .q-stem'));
    ok('确实出了一道题', hasQ);
  }
  const c = q('#study-wrap [data-ses="close"]');
  if (c) c.click();
  await wait(300);

  const db = JSON.parse(win.localStorage.getItem(SKEY) || '{}');
  const today = Object.keys(db.hist || {})[0];
  ok('今天写进了 hist', !!today, today || '无');
  const h0 = (db.hist || {})[today] || {};
  ok('记下了具体是哪些词', (h0.n || []).length === 5, (h0.n || []).join(','));
  ok('id 是单词的 w 前缀', (h0.n || []).every(id => /^w\d+$/.test(id)));
  ok('答错的词单独记了一份', (h0.w || []).length === 1, (h0.w || []).join(',') || '无');
  const missId = (h0.w || [])[0];
  ok('「不认识」进了错题计数', !!missId && (db.progress[missId] || {}).wrong >= 1,
    missId ? 'wrong ' + (db.progress[missId] || {}).wrong : '');
  // 以前 answer(0) 在 FSRS 里取不到排期，等于什么都没发生；现在按 Again 走，卡片必须有变化
  const mp = missId ? (db.progress[missId] || {}) : {};
  ok('「不认识」真的进了排期', mp.reps >= 1 && mp.due > Date.now(),
    'reps ' + mp.reps + ' / due 在 ' + Math.round((mp.due - Date.now()) / 60000) + ' 分钟后');
  ok('答错的那个词记的是刚才那张卡', learned.indexOf(missedKo) < 0, missedKo);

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
  const dayRec = (db2.hist || {})[today] || {};
  ok('语法 id 也进了同一天的记录', ((dayRec.n || []).concat(dayRec.r || [])).some(id => /^g\d+$/.test(id)),
    ((dayRec.n || []).concat(dayRec.r || [])).filter(id => /^g/.test(id)).join(',') || '无');

  console.log('\n== 记录页 ==');
  await nav('stats');
  const goRow = q('[data-go="history"]');
  ok('统计页有「每天学了什么」入口', !!goRow);
  goRow.click();
  await wait(400);
  const rows = qa('[data-go^="history/"]');
  ok('记录页列出今天', rows.length === 1, rows.length + ' 天');
  const rowTxt = (rows[0] || {}).textContent.replace(/\s+/g, ' ').trim();
  ok('行上词和语法分开数', /今天/.test(rowTxt) && /新学\s*5\s*词/.test(rowTxt) && /语法\s*1\s*条/.test(rowTxt), rowTxt);
  // 语法那题点是随机的，可能对也可能错，所以错题数按存档里的实际值比
  const missAll = (dayRec.w || []);
  const missWords = missAll.filter(id => /^w/.test(id));
  ok('行上标出当天错了几个', new RegExp('错\\s*' + missAll.length).test(rowTxt),
    '行上 ' + (rowTxt.match(/错\s*\d+/) || ['无'])[0] + ' / 存档 ' + missAll.length);

  rows[0].click();
  await wait(400);
  const dayTitle = (q('#view .sec-title') || {}).textContent.replace(/\s+/g, ' ').trim();
  ok('详情页标题是「今天 + 日期」', /今天/.test(dayTitle) && dayTitle.indexOf(today) > 0, dayTitle);
  const entryRows = qa('#view [data-entry]');
  ok('详情页列出当天的词', entryRows.length === 5, entryRows.length + ' 个');
  // 行里得有真文字：只数节点会漏掉「id 映射成字符串、w.korean 全空」这种
  const korean = entryRows.map(r => (r.querySelector('.r-title') || {}).textContent || '');
  ok('每行都写上了韩文原词', korean.every(t => /[가-힣]/.test(t)), korean.join(' '));
  ok('详情页的行能点进词条', entryRows.every(r => /^w\d+$/.test(r.dataset.entry)),
    entryRows.map(r => r.dataset.entry).join(','));
  const gramRows = qa('#view [data-go^="grammar/"]');
  ok('详情页也列出当天的语法', gramRows.length >= 1, gramRows.length + ' 条');
  const pills = qa('#view .row .pill.acc');
  ok('答错的每一行都标了「答错」', pills.length === missAll.length && missAll.length >= 1,
    pills.length + ' 个标记 / 存档 ' + missAll.length);

  console.log('\n== 只练错的 ==');
  const badBtn = q('[data-histdrill][data-histwrong]');
  ok('有「只练这天错的」按钮', !!badBtn, badBtn ? badBtn.textContent.trim() : '');
  ok('按钮只数单词、不把语法算进去', !!badBtn && badBtn.textContent.indexOf(String(missWords.length)) > 0,
    '词 ' + missWords.length + ' 个');
  const allBtn = qa('[data-histdrill]:not([data-histwrong])');
  ok('另有「都过一遍」的按钮', allBtn.length === 1, allBtn[0] ? allBtn[0].textContent.trim() : '');
  if (badBtn) {
    badBtn.click();
    await wait(500);
    const p1 = (q('#study-wrap .study-top > div:last-child') || {}).textContent || '';
    ok('只排答错的那几个', new RegExp('1\\s*/\\s*' + missWords.length).test(p1), p1.trim());
    if (q('#study-wrap [data-ses="close"]')) { q('#study-wrap [data-ses="close"]').click(); await wait(300); }
  }

  console.log('\n== 全部再练一遍 ==');
  const allBtn2 = q('[data-histdrill]:not([data-histwrong])');
  if (allBtn2) {
    allBtn2.click();
    await wait(500);
    const p2 = (q('#study-wrap .study-top > div:last-child') || {}).textContent || '';
    ok('排这天的 5 个词', /1\s*\/\s*5/.test(p2), p2.trim());
    const stem = (q('#study-wrap .flashcard .word') || q('#study-wrap .q-stem') || {}).textContent || '';
    ok('出的是学过的词', !!stem, stem.replace(/\s+/g, ' ').trim().slice(0, 30));
    if (q('#study-wrap [data-ses="close"]')) { q('#study-wrap [data-ses="close"]').click(); await wait(300); }
  }

  console.log('\n== 错题集显示最近错在哪天 ==');
  await nav('list/wrong');
  const wrow = q('#view .row');
  const wsub = wrow ? wrow.textContent.replace(/\s+/g, ' ').trim() : '';
  ok('错题集列出这个词', !!wrow, wsub.slice(0, 40));
  ok('行上写了最近错是哪天', /最近错\s*今天/.test(wsub), wsub);

  console.log('\n== 首页那块显示「今天学了几个」，不是「还剩几个」 ==');
  // 以前显示的是 newRemain()，学满额度就变成 0 —— 看着像「今天啥也没学、进度没记住」
  await nav('home');
  const newTile = q('[data-act="new"]');
  const tileTxt = newTile ? newTile.textContent.replace(/\s+/g, ' ').trim() : '';
  ok('显示今日新学的累计数', /^5\s*今日新学/.test(tileTxt), tileTxt);
  ok('不再是 0', !/^0\s/.test(tileTxt), tileTxt);
  ok('不再显示「/ 上限」这个分母', !/\//.test(tileTxt), tileTxt);

  console.log('\n== 词条页摊开这个词的记忆轨迹 ==');
  const rowOf = t => qa('#view .row').find(r => {
    const h = r.querySelector('.r-title');
    return h && h.textContent.trim() === t;
  });
  const valOf = r => ((r && r.querySelector('.r-val')) || {}).textContent || '';
  if (missId) {
    await nav('entry/' + missId);
    const fRow = rowOf('首次学习'), rRow = rowOf('最近复习'), mRow = rowOf('最近答错');
    ok('有「首次学习」一行', !!fRow, valOf(fRow).replace(/\s+/g, ' ').trim());
    ok('首次学习就是今天', /今天/.test(valOf(fRow)), valOf(fRow).replace(/\s+/g, ' ').trim());
    ok('有「最近复习」一行', !!rRow, valOf(rRow).trim());
    ok('最近复习是今天', /今天/.test(valOf(rRow)), valOf(rRow).trim());
    ok('有「最近答错」一行', !!mRow, valOf(mRow).trim());
    ok('最近答错是今天', /今天/.test(valOf(mRow)), valOf(mRow).trim());
  }

  // 语法不该占今天的新词额度：学完 5 个词 + 1 条语法，新词额度应该只被词用掉
  await nav('home');
  const tile2 = q('[data-act="new"]');
  const tile2Txt = tile2 ? tile2.textContent.replace(/\s+/g, ' ').trim() : '';
  ok('背过语法也不会把新词额度算多', /^5[^\d]/.test(tile2Txt), tile2Txt);

  ok('第一轮没有 JS 报错', s.errs.length === 0, s.errs.slice(0, 2).join(' | '));
  win.close();

  // ================= 第二轮：带着 140 天旧记录启动 =================
  console.log('\n== 记录不会无限长 ==');
  const seed = JSON.parse(win.localStorage.getItem(SKEY) || '{}');
  // 第一轮把新词上限压到 5 并用完了，这一轮得放开，不然没有新词可学、也就不会触发 save
  seed.settings = Object.assign({}, seed.settings, { newPerDay: 20 });
  seed.hist = {};
  for (let i = 1; i <= 140; i++) seed.hist[dayKey(i)] = { n: ['w0001'], r: [], w: [] };
  seed.hist[dayKey(0)] = { n: ['w0002'], r: [], w: [] };
  s = await boot(JSON.stringify(seed));
  win = s.win; q = s.q; qa = s.qa; nav = s.nav; wait = s.wait;

  await nav('history');
  const beforeN = qa('[data-go^="history/"]').length;
  ok('启动时带着 141 天记录', beforeN === 141, beforeN + ' 天');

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
