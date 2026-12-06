// 纯背模式回归：翻面就得记进度、重开不能回到第一张、开始背词不能变成复习
// 用法：node tools/check_pure.js（需要本地服务跑在 8765）
const { JSDOM, VirtualConsole } = require('jsdom');
const BASE = 'http://127.0.0.1:8765/index.html';
const SKEY = 'krlearn.v1';

const pad = n => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };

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
  const t0 = Date.now();
  while (Date.now() - t0 < 15000) {
    if (/全库\s*\d+\s*词/.test((q('#view') || {}).textContent || '')) break;
    await wait(120);
  }
  const nav = async h => { win.location.hash = '#' + h; win.dispatchEvent(new win.Event('hashchange')); await wait(400); };
  return { dom, win, doc, wait, q, errs, nav };
};

const cardWord = q => { const e = q('#study-wrap .flashcard .word'); return e ? e.textContent.trim() : ''; };
const pageNo = q => { const e = q('#study-wrap .study-top > div:last-child'); return e ? e.textContent.replace(/\s+/g, ' ').trim() : ''; };
const txt = (q, sel) => { const e = q(sel); return e ? e.textContent.replace(/\s+/g, ' ').trim() : ''; };

// 一张「已经学过、现在到期」的卡
const dueCard = (ko, when) => ({
  ko, due: when, stability: 3, difficulty: 5, elapsed_days: 2, scheduled_days: 2,
  reps: 2, lapses: 0, state: 2, last_review: when - 2 * 86400000,
  mastered: false, starred: false, wrong: 0,
});

(async () => {
  let bad = 0;
  const ok = (label, cond, extra) => {
    console.log('  ' + (cond ? '✓' : '✗') + ' ' + label + (extra ? '　' + extra : ''));
    if (!cond) bad++;
  };

  // ---------- 一、纯背：轻点卡片翻面就要记进度 ----------
  console.log('== 一、纯背 · 轻点卡片翻面 ==');
  let s = await boot(null);
  let { win, q, wait, nav } = s;
  await nav('home');
  ok('首页有纯背入口', !!q('[data-act="pure"]'));
  q('[data-act="pure"]').click();
  await wait(500);
  const chip = txt(q, '#study-wrap .mode-chip');
  ok('纯背页顶部标着「纯背」，不是经典/快速', /纯背/.test(chip), chip || '（没有）');
  ok('纯背页没有切换模式的按钮', !q('#study-wrap [data-mode-tgl]'));

  const seen = [];
  for (let i = 0; i < 3; i++) {
    const w = cardWord(q);
    if (!w) break;
    seen.push(w);
    // 界面提示写的是「轻点翻面」，就走这条路
    const card = q('#study-wrap .flashcard');
    if (!card) break;
    card.click();
    await wait(500);
    const nb = q('#study-wrap [data-act="next-pure"]');
    if (!nb) break;
    nb.click();
    await wait(380);
  }
  let db = JSON.parse(win.localStorage.getItem(SKEY) || '{}');
  const prog = db.progress || {};
  ok('轻点翻面也记了进度', Object.keys(prog).length === 3, 'progress ' + Object.keys(prog).length + ' 条：' + seen.join(' '));
  ok('状态离开了「新词」', Object.values(prog).every(p => p.state !== 0), 'state ' + Object.values(prog).map(p => p.state).join(','));
  ok('排了下次复习时间', Object.values(prog).every(p => p.due > Date.now()), '最早的 ' + Math.round((Math.min(...Object.values(prog).map(p => p.due)) - Date.now()) / 3600000) + ' 小时后');
  const h = (db.hist || {})[today()] || {};
  ok('今天的记录里是这几个词', (h.n || []).length === 3 && (h.n || []).every(id => /^w/.test(id)), JSON.stringify(h.n));
  const close1 = q('#study-wrap [data-ses="close"]');
  if (close1) { close1.click(); await wait(350); }
  await nav('home');
  const todayTile = txt(q, '.stat2 .s.new .n');
  ok('首页「今日新学」跟着涨到 3', todayTile === '3', '今日新学 ' + todayTile);
  const seed1 = win.localStorage.getItem(SKEY);
  const firstOfRound = seen[0];
  win.close();

  // ---------- 二、重开：不能又回到第一张 ----------
  console.log('\n== 二、重开一轮不能又从第一张开始 ==');
  s = await boot(seed1); win = s.win; q = s.q; wait = s.wait; nav = s.nav;
  await nav('home');
  const homeTxt = txt(q, '.deck-prog');
  ok('首页认得出已学 3 个', /^3\s*\//.test(homeTxt), homeTxt);
  ok('首页有「接着来」', !!q('[data-act="resume"]'), txt(q, '[data-act="resume"]'));
  q('[data-act="pure"]').click();
  await wait(500);
  const now1 = cardWord(q);
  ok('重新点纯背，第一张换了词', !!now1 && now1 !== firstOfRound, firstOfRound + ' → ' + now1);
  ok('队列只剩没学过的（单轮封顶 20）', /1\s*\/\s*20/.test(pageNo(q)), pageNo(q));
  const close2 = q('#study-wrap [data-ses="close"]');
  if (close2) { close2.click(); await wait(300); }
  win.close();

  // ---------- 三、纯背结算页别报「正确率 100%」 ----------
  console.log('\n== 三、纯背结算页 ==');
  // 用一个只有 2 个词的自定义词本，才能两下翻完走到结算页。
  // 纯背不再看 newPerDay，所以不能靠「上限 2」来凑短队列了。
  const seed3 = JSON.stringify({
    settings: { deck: 'customT', mode: 'pure', newPerDay: 2 },
    customDecks: [{ id: 'customT', name: '测试词本', type: '自定义', words: ['w0001', 'w0002'] }],
  });
  s = await boot(seed3); win = s.win; q = s.q; wait = s.wait; nav = s.nav;
  await nav('home');
  q('[data-act="pure"]').click();
  await wait(450);
  for (let i = 0; i < 2; i++) {
    const card = q('#study-wrap .flashcard');
    if (!card) break;
    card.click(); await wait(450);
    const nb = q('#study-wrap [data-act="next-pure"]');
    if (!nb) break;
    nb.click(); await wait(420);
  }
  const resTxt = txt(q, '#study-wrap .study-body');
  ok('结算页不说「正确率」', !/正确率/.test(resTxt), resTxt.slice(0, 40));
  ok('结算页页码不写成 3 / 2', /^2\s*\/\s*2$/.test(pageNo(q)), pageNo(q));
  ok('结算页写清这一轮过了几个', /这一轮过了\s*2\s*个词/.test(resTxt), resTxt.slice(0, 40));
  ok('结算页分「新学 / 复习」', /新学/.test(resTxt) && /复习/.test(resTxt));
  const fin = JSON.parse(win.localStorage.getItem(SKEY) || '{}');
  ok('走完一轮断点被清掉', !fin.sess);
  const close3 = q('#study-wrap [data-ses="close"]');
  if (close3) { close3.click(); await wait(300); }
  win.close();

  // ---------- 四、「开始背词」= 学新词，不是复习 ----------
  console.log('\n== 四、「开始背词」不能变成复习模式 ==');
  const dueKo = '먹다';   // 词本第一张，给它一条到期进度
  const seed4 = JSON.stringify({
    settings: { deck: 'yonsei1', newPerDay: 20, mode: 'classic' },
    progress: { w0001: dueCard(dueKo, Date.now() - 3600000) },
  });
  s = await boot(seed4); win = s.win; q = s.q; wait = s.wait; nav = s.nav;
  await nav('home');
  const dueTile = txt(q, '.stat2 .s.due .n');
  ok('首页「等待复习」显示 1', dueTile === '1', dueTile);
  const label = txt(q, '[data-act="start"]');
  ok('主按钮文案写明是学新词', /开始背词\s*·\s*新学\s*\d+\s*个/.test(label), label);
  ok('主按钮下面提示复习另有入口', /另有\s*1\s*个到期的复习/.test(txt(q, '.start-hint')), txt(q, '.start-hint'));
  q('[data-act="start"]').click();
  await wait(500);
  const shown4 = cardWord(q);
  ok('点「开始背词」给的是没学过的词，不是到期那张', !!shown4 && shown4 !== dueKo, '给了 ' + shown4);
  ok('这一轮全是新词', /1\s*\/\s*20/.test(pageNo(q)), pageNo(q));
  const close4 = q('#study-wrap [data-ses="close"]');
  if (close4) { close4.click(); await wait(300); }
  win.close();

  // ---------- 五、纯背不受每日新词上限限制 ----------
  console.log('\n== 五、额度用完了，纯背照样给新词 ==');
  const seed5 = JSON.stringify({
    settings: { deck: 'yonsei1', newPerDay: 1, mode: 'pure' },
    progress: {
      w0001: dueCard(dueKo, Date.now() - 3600000),
      // w0002 今天已经背过（hist 里记着它），所以它既不在「新词」里，
      // 也不能让「今日新学」再涨一次 —— 否则翻面后数不出 1→2 的变化。
      w0002: Object.assign(dueCard('가다', Date.now() + 86400000), { state: 2, reps: 1 }),
    },
    hist: { [today()]: { n: ['w0002'], r: [], w: [] } },
    log: { [today()]: { new: 1, review: 0 } },
  });
  s = await boot(seed5); win = s.win; q = s.q; wait = s.wait; nav = s.nav;
  await nav('home');
  ok('今日新学已经满了', txt(q, '.stat2 .s.new .n') === '1' && /\/\s*1\s*$/.test(txt(q, '.stat2 .s.new .l')), txt(q, '.stat2 .s.new'));
  // 纯背是「先整体过一遍」，不该被额度卡住 —— 主按钮必须还是「开始背词」，不能变成「开始复习」
  const lbl5 = txt(q, '[data-act="start"]');
  ok('额度满了，主按钮还是「开始背词」不是「开始复习」', /开始背词\s*·\s*纯背\s*\d+\s*个新词/.test(lbl5), lbl5);
  q('[data-act="pure"]').click();
  await wait(500);
  const shown5 = cardWord(q);
  ok('纯背给的是新词，不是那张到期的', !!shown5 && shown5 !== dueKo, '给了 ' + shown5);
  ok('单轮仍是 20 个，不会一口气冲掉整个词本', /1\s*\/\s*20/.test(pageNo(q)), pageNo(q));
  // 翻一张 → 今日新学要涨到 2（超过上限 1），并且明确标出来
  const card5 = q('#study-wrap .flashcard');
  if (card5) { card5.click(); await wait(350); }
  const close5 = q('#study-wrap [data-ses="close"]');
  if (close5) { close5.click(); await wait(350); }
  await nav('home');
  ok('背过之后今日新学涨过上限', txt(q, '.stat2 .s.new .n') === '2', txt(q, '.stat2 .s.new'));
  ok('超过上限时标「已超」，不装作没超', /已超/.test(txt(q, '.stat2 .s.new .l')), txt(q, '.stat2 .s.new .l'));
  ok('首页说明了纯背不受上限限制', /纯背不受上限限制/.test(txt(q, '.start-hint')), txt(q, '.start-hint'));
  win.close();

  // ---------- 六、经典模式额度用完 → 「今天还想背」一键多给 ----------
  console.log('\n== 六、经典模式额度用完还有出口 ==');
  const seed6 = JSON.stringify({
    settings: { deck: 'yonsei1', newPerDay: 1, mode: 'classic' },
    hist: { [today()]: { n: ['w0002'], r: [], w: [] } },
    log: { [today()]: { new: 1, review: 0 } },
  });
  s = await boot(seed6); win = s.win; q = s.q; wait = s.wait; nav = s.nav;
  await nav('home');
  ok('额度满了主按钮变成复习/完成', !/开始背词/.test(txt(q, '[data-act="start"]')), txt(q, '[data-act="start"]'));
  ok('给出了「今天还想背」的按钮', !!q('[data-act="morenew"]'), txt(q, '[data-act="morenew"]'));
  q('[data-act="morenew"]').click();
  await wait(500);
  ok('点了就给新词', !!cardWord(q), cardWord(q));
  ok('这一轮 20 个', /1\s*\/\s*20/.test(pageNo(q)), pageNo(q));
  const close6 = q('#study-wrap [data-ses="close"]');
  if (close6) { close6.click(); await wait(300); }
  win.close();

  ok('全程没有 JS 报错', s.errs.length === 0, s.errs.slice(0, 2).join(' | '));

  console.log('\n' + (bad ? ('✗ ' + bad + ' 条不通过') : '✓ 纯背模式全部通过'));
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
