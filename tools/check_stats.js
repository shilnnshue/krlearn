// 统计口径回归：数字必须跟「点进去看到的那一页」对得上
//
// 起因：首页的「生词本」数和统计页的「错题在册」数，原来数的是**全部词本**，
// 可点进去的列表（viewList）只列**当前词本**的词。换过词本的人会看到
// 「生词本 12」点进去 0 个 —— 数字对不上列表，比不显示这个数字更伤信任。
// 现在三处统一走 starredCount() / wrongCount()。
//
// 顺带钉住「连续天数」：今天还没开始学不算断（早上打开看到 0 会以为自己白学了）。
//
// 用法：node tools/check_stats.js（需要本地服务跑在 8765）
const { JSDOM, VirtualConsole } = require('jsdom');
const BASE = process.env.KR_BASE || 'http://127.0.0.1:8765/index.html';
const SKEY = 'krlearn.v1';

const boot = async (seed) => {
  const errs = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errs.push('jsdomError: ' + (e.message || e)));
  const dom = await JSDOM.fromURL(BASE, {
    runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(win) {
      try { win.localStorage.clear(); } catch (e) {}
      try { win.localStorage.setItem('krlearn.sess', JSON.stringify({ u: 'selftest', token: 'local', created: Date.now() })); } catch (e) {}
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
  return { dom, win, doc, wait, q, nav, errs };
};

const dayKey = (back) => {
  const d = new Date(); d.setDate(d.getDate() - back);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
};

/* 只存在于「国语院 C」、不在延世 1 里的两个真词 —— 模拟「以前在别的词本里收过 / 错过」。
   w0115 신청하다（只收藏、还没学）、w0135 운명（答错过） */
const OUTSIDE = {
  w0115: { starred: true, state: 0 },
  w0135: { wrong: 3, state: 2 },
};
function progOf(o) {
  return Object.assign({
    due: Date.now() + 86400000, stability: 1, difficulty: 5, elapsed_days: 0,
    scheduled_days: 1, reps: 1, lapses: 0, state: 2, last_review: null,
    mastered: false, starred: false, wrong: 0,
  }, o);
}

(async () => {
  let bad = 0;
  // 注意顺序是 (条件, 说明, 附带信息) —— 写反了字符串永远 truthy，会全绿还看不出来
  const ok = (cond, label, extra) => {
    console.log('  ' + (cond ? '✓' : '✗') + ' ' + label + (extra ? '　' + extra : ''));
    if (!cond) bad++;
  };

  // 页面上「N 个」这种标题统一这么读
  const listCount = async (q, nav, hash) => {
    await nav(hash);
    const t = ((q('#view .sec-title') || {}).textContent || '');
    const m = t.match(/(\d+)\s*个/);
    return { n: m ? +m[1] : -1, t: t.replace(/\s+/g, ' ').trim() };
  };
  // 统计页某个格子上的数字（按标签找）
  const statCell = (q, label) => {
    const cells = [...q('#view').querySelectorAll('.stat-grid .sg')];
    const hit = cells.find(c => ((c.querySelector('.l') || {}).textContent || '').trim() === label);
    return hit ? +(((hit.querySelector('.n') || {}).textContent) || '0') : null;
  };
  // 首页某一行右边的数字（空着就是 0）
  const homeVal = (q, go) => {
    const row = q('#view [data-go="' + go + '"]');
    const el = row ? row.querySelector('.r-val') : null;
    const t = el ? el.textContent.trim() : '';
    return t === '' ? 0 : (+t || 0);
  };

  // ---------- 一、生词本跟着人走，错题集按词本 ----------
  // 生词本是「我收进来了、还没学」的个人清单：在延世 1 里收的词，切到全库也得找得到，
  // 反过来在别的词本里收的词，回到延世 1 也不该「收藏不见了」。
  // 错题集不一样 —— 它要按当前词本专项练，混进别的词本的错题反而乱。
  console.log('\n== 一、生词本跨词本，错题集仍按词本 ==');
  {
    const progress = {};
    Object.keys(OUTSIDE).forEach(k => { progress[k] = progOf(OUTSIDE[k]); });
    const s = await boot(JSON.stringify({ settings: { deck: 'yonsei1' }, progress }));
    const { q, nav } = s;

    await nav('home');
    const homeStar = homeVal(q, 'list/starred');
    ok(homeStar === 1, '首页「生词本」数到别的词本里收的词', homeStar + ' 个');

    const sl = await listCount(q, nav, 'list/starred');
    ok(sl.n === homeStar, '首页生词本数 = 生词本列表条数', homeStar + ' / ' + sl.t);
    ok(/신청하다/.test((q('#view') || {}).textContent || ''), '切到延世 1 也看得到那条收藏',
      sl.t);

    const wl = await listCount(q, nav, 'list/wrong');
    await nav('stats');
    const cell = statCell(q, '错题在册');
    ok(cell === wl.n, '统计页「错题在册」= 错题集条数', cell + ' / ' + wl.t);
    ok(cell === 0, '别的词本考过的错题不在这里冒出来', '错题在册 ' + cell);
    ok(s.errs.length === 0, '没有 JS 错误', s.errs.slice(0, 2).join(' | ') || '无');
    s.dom.window.close();
  }

  // ---------- 二、当前词本里真收藏一个：首页 / 列表都该是 1 ----------
  console.log('\n== 二、当前词本里收藏一个词，三个地方一起变 ==');
  {
    const s = await boot(JSON.stringify({ settings: { deck: 'yonsei1' } }));
    const { q, nav, wait, win } = s;
    await nav('entry/w0001');
    const star = q('#view [data-star]');
    ok(!!star, '词条页有「加入生词本」开关');
    if (star) { star.click(); await wait(260); }
    const store = JSON.parse(win.localStorage.getItem(SKEY) || '{}');
    ok(!!(store.progress && store.progress.w0001 && store.progress.w0001.starred),
      '存档里 w0001 标成了收藏', store.progress && store.progress.w0001 ? String(store.progress.w0001.starred) : '无');

    await nav('home');
    const homeStar = homeVal(q, 'list/starred');
    ok(homeStar === 1, '首页「生词本」是 1', homeStar + '');
    const sl = await listCount(q, nav, 'list/starred');
    ok(sl.n === 1, '生词本列表里也是 1 个', sl.t);
    ok(s.errs.length === 0, '没有 JS 错误', s.errs.slice(0, 2).join(' | ') || '无');
    s.dom.window.close();
  }

  // ---------- 三、连续天数：今天还没学，不算断 ----------
  console.log('\n== 三、连续天数（今天还没开始学） ==');
  const streakOf = async (log) => {
    const s = await boot(JSON.stringify({ settings: { deck: 'yonsei1' }, log }));
    await s.nav('stats');
    const n = statCell(s.q, '连续天数');
    s.dom.window.close();
    return n;
  };
  {
    const a = await streakOf({ [dayKey(0)]: { new: 3, review: 1 }, [dayKey(1)]: { new: 2, review: 0 }, [dayKey(2)]: { new: 1, review: 0 } });
    ok(a === 3, '今天学了 → 今天也算一天', a + ' 天');
    const b = await streakOf({ [dayKey(1)]: { new: 2, review: 0 }, [dayKey(2)]: { new: 1, review: 0 } });
    ok(b === 2, '今天还没学 → 从昨天往前数，不算断', b + ' 天');
    const c = await streakOf({ [dayKey(3)]: { new: 1, review: 0 } });
    ok(c === 0, '昨天前天都空 → 真的断了', c + ' 天');
    const d = await streakOf({ [dayKey(0)]: { new: 1, review: 0 } });
    ok(d === 1, '只有今天 → 1 天', d + ' 天');
  }

  // ---------- 四、走完一轮纯背：首页 / 统计页 / 记录页 三处数字一致 ----------
  // 这三个页面各写了一遍「今天学了几个」，最容易各说各的。
  console.log('\n== 四、纯背走完 20 个，三个页面说的是同一个数 ==');
  {
    const s = await boot(JSON.stringify({ settings: { deck: 'yonsei1', newPerDay: 20 } }));
    const { q, nav, wait, win } = s;
    const key = async (k) => {
      win.document.body.dispatchEvent(new win.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
      await wait(70);
    };
    await nav('home');
    const pure = q('#view [data-act="pure"]');
    ok(!!pure, '首页有「纯背模式」');
    if (pure) pure.click();
    await wait(500);
    for (let i = 0; i < 90; i++) {
      const body = (q('#study-wrap .study-body') || {}).textContent || '';
      if (/过了|标了|跳过|正确率/.test(body) && q('#study-wrap [data-ses="close"]')) break;
      await key('ArrowRight');
    }
    const endTxt = ((q('#study-wrap .study-body') || {}).textContent || '').replace(/\s+/g, ' ').trim();
    ok(/过了/.test(endTxt), '纯背走到结算页', endTxt.slice(0, 24));
    const close = q('#study-wrap [data-ses="close"]');
    if (close) { close.click(); await wait(400); }

    await nav('home');
    const homeLearned = homeVal(q, 'list/learned');
    ok(homeLearned === 20, '首页「已背单词」= 20', homeLearned + ' 个');

    await nav('stats');
    const todayLine = (q('#view .chart-box') || {}).textContent || '';
    const mNew = todayLine.replace(/\s+/g, ' ').match(/今日：新 (\d+)/);
    const statNew = mNew ? +mNew[1] : -1;
    ok(statNew === homeLearned, '统计页「今日：新」= 首页已背', statNew + ' / ' + homeLearned);

    await nav('history');
    const firstRow = q('#view .card .row');
    const rowTxt = firstRow ? (firstRow.textContent || '').replace(/\s+/g, ' ').trim() : '';
    const mRow = rowTxt.match(/新学 (\d+) 词/);
    ok(!!mRow && +mRow[1] === homeLearned, '记录页今天那行「新学 N 词」= 首页已背',
      rowTxt.slice(0, 40) || '没有记录行');
    ok(s.errs.length === 0, '没有 JS 错误', s.errs.slice(0, 2).join(' | ') || '无');
    s.dom.window.close();
  }

  // ---------- 五、语法：手动标过「已学会」的，不能再被推回复习 ----------
  // 「标记为已学会」的潜台词是「这条我认了，别再推给我」。以前它只挡住了「学新」
  // （gFresh 走 gSeen），没挡住复习（gDue 只看 gprog）—— 标完下一轮背诵照样排在最前面，
  // 按钮还写着「先复习 1 条」，看着像那个开关根本没用。
  console.log('\n== 五、语法：标了「已学会」就不再进复习 ==');
  const gSeed = (o) => Object.assign({
    due: Date.now() - 86400000, stability: 1, difficulty: 5, elapsed_days: 1,
    scheduled_days: 1, reps: 2, lapses: 0, state: 2, last_review: Date.now() - 86400000, mastered: false,
  }, o || {});
  const subTxt = (q) => ((q('#view .g-start-sub') || {}).textContent || '').replace(/\s+/g, ' ').trim();
  const btnTxt = (q) => ((q('#view [data-gstart]') || {}).textContent || '').replace(/\s+/g, ' ').trim();
  const numOf = (t, k) => {
    const m = t.match(new RegExp(k + '\\s*(\\d+)'));
    return m ? +m[1] : -1;
  };
  {
    const s = await boot(JSON.stringify({
      settings: { deck: 'yonsei1' },
      grammarDone: { g001: Date.now() - 1000 },   // 手动标「已学会」
      gprog: { g001: gSeed() },                   // 但以前练过，进度已到期
    }));
    const { q, nav, wait } = s;
    await nav('grammar');
    const sub = subTxt(q);
    ok(numOf(sub, '到期待复习') === 0, '标了「已学会」的语法不算进「到期待复习」', sub);
    ok(/已学过\s*1/.test(sub), '它仍然算在「已学过」里（不是从册子里消失）', sub);
    ok(!/先复习/.test(btnTxt(q)), '按钮不再说「先复习」', btnTxt(q));

    const st = q('#view [data-gstart]');
    if (st) { st.click(); await wait(600); }
    const front = ((q('#study-wrap') || {}).textContent || '').replace(/\s+/g, ' ').trim();
    ok(!/-고 싶다/.test(front), '它不会被排进这一轮', front.slice(0, 40) || '没开起来');
    ok(s.errs.length === 0, '没有 JS 错误', s.errs.slice(0, 2).join(' | ') || '无');
    s.dom.window.close();
  }

  // ---------- 六、语法：等级筛选后，顶上的数和列表必须是同一档 ----------
  // 筛到「初级」还写「未学 243 · 到期待复习 8 · 已学过 11」，可眼前只有 88 条初级，
  // 8 条到期还全在高级里，按钮却写「学新 20 条」—— 数字跟下面列的不是一个口径。
  console.log('\n== 六、语法：等级筛选后三个数跟列表同口径 ==');
  {
    const gp = {};
    // g096~g103 是高级（id 不按等级连排，别按序号猜）
    for (let i = 96; i <= 103; i++) gp['g' + String(i).padStart(3, '0')] = gSeed();
    const s = await boot(JSON.stringify({
      settings: { deck: 'yonsei1' },
      grammarDone: { g001: 1, g002: 1, g003: 1 },   // 三条初级标了已学会
      gprog: gp,
    }));
    const { q, nav, wait } = s;
    const chip = (name) => [...q('#view').querySelectorAll('[data-gf]')].find(b => b.dataset.gf === name);
    const chipN = (name) => { const b = chip(name); return b ? +((b.textContent || '').match(/(\d+)/) || [])[1] : -1; };
    await nav('grammar');

    chip('初级').click(); await wait(220);
    const subL = subTxt(q);
    const cL = chipN('初级');
    ok(numOf(subL, '未学') + numOf(subL, '已学过') === cL,
      '筛「初级」：未学 + 已学过 = 初级总条数', numOf(subL, '未学') + ' + ' + numOf(subL, '已学过') + ' vs ' + cL);
    ok(numOf(subL, '到期待复习') === 0, '筛「初级」：到期数只数初级（那 8 条在高级）', subL);
    ok(!/先复习/.test(btnTxt(q)), '筛「初级」：按钮不说「先复习」', btnTxt(q));
    const foldTxt = ((q('#view #g-fold-txt') || {}).textContent || '').trim();
    const foldRows = [...q('#view').querySelectorAll('#g-list-done .g-item')]
      .filter(it => it.style.display !== 'none').length;
    ok(/已学过\s*3\s*条/.test(foldTxt) && foldRows === 3, '折叠区标题数 = 里面露着的条数',
      foldTxt + ' / 露着 ' + foldRows + ' 条');

    chip('高级').click(); await wait(220);
    const subH = subTxt(q);
    const cH = chipN('高级');
    ok(numOf(subH, '未学') + numOf(subH, '已学过') === cH,
      '筛「高级」：未学 + 已学过 = 高级总条数', numOf(subH, '未学') + ' + ' + numOf(subH, '已学过') + ' vs ' + cH);
    ok(numOf(subH, '到期待复习') === 8 && /先复习\s*8/.test(btnTxt(q)),
      '筛「高级」：到期 8 条，按钮也说到期 8 条', subH + ' || ' + btnTxt(q));

    chip('全部').click(); await wait(220);
    const subA = subTxt(q);
    ok(numOf(subA, '未学') + numOf(subA, '已学过') === 254,
      '切回「全部」：两个数加起来是全库 254 条', subA);

    // 这一档一条都没学过，就别留一个「✓ 已学过 0 条」的折叠条占着地方
    chip('中级').click(); await wait(220);
    const foldMid = q('#view #g-fold');
    ok(!foldMid || foldMid.hidden === true, '筛到一条没学过的档：不显示「已学过 0 条」的折叠条',
      foldMid ? (foldMid.hidden ? '藏起来了' : '还露着') : '整个不渲染');

    ok(s.errs.length === 0, '没有 JS 错误', s.errs.slice(0, 2).join(' | ') || '无');
    s.dom.window.close();
  }

  // ---------- 七、收藏了又学过的词：不再当生词摆着，收进折叠区 ----------
  // 「生词本」顾名思义是待学的词。学过之后还跟没学的混在一列，等于同一个词
  // 同时出现在「生词本」和「已背单词」两个列表里 —— 用户会觉得生词本永远清不完。
  console.log('\n== 七、生词本里学过的词收进折叠区 ==');
  {
    const s = await boot(JSON.stringify({
      settings: { deck: 'yonsei1' },
      progress: {
        w0001: progOf({ starred: true, state: 2 }),   // 먹다：收过、已经学了
        w0002: progOf({ starred: true, state: 0 }),   // 가다：收过、还没学
      },
    }));
    const { q, nav, wait } = s;
    // 只数真正露着的行：折叠区是 hidden 的，querySelectorAll 会把里面的一起抓出来
    const visRows = () => [...q('#view').querySelectorAll('.card .row')].filter(n => {
      for (let e = n; e; e = e.parentElement) if (e.hidden) return false;
      return true;
    }).map(n => ((n.querySelector('.r-title') || {}).textContent || '').trim());

    await nav('home');
    const homeStar = homeVal(q, 'list/starred');
    ok(homeStar === 1, '首页只数「还没学」的那 1 个', homeStar + ' 个');

    await nav('list/starred');
    const title = ((q('#view .sec-title') || {}).textContent || '').replace(/\s+/g, ' ').trim();
    ok(/1\s*个待学/.test(title) && /已学过\s*1/.test(title), '标题把两个数都写出来', title);
    const rows = visRows();
    ok(rows.length === 1 && rows[0] === '가다', '主列表只剩没学过的那一个', JSON.stringify(rows));

    const fold = q('#view [data-act="starfold"]');
    ok(!!fold && /已学过\s*1\s*个/.test(fold.textContent || ''), '学过的收进折叠区',
      fold ? fold.textContent.replace(/\s+/g, ' ').trim() : '没有折叠条');
    if (fold) { fold.click(); await wait(320); }
    const rows2 = visRows();
    ok(rows2.length === 2 && rows2.indexOf('먹다') >= 0, '展开还在，收藏没被删掉', JSON.stringify(rows2));
    ok(s.errs.length === 0, '没有 JS 错误', s.errs.slice(0, 2).join(' | ') || '无');
    s.dom.window.close();
  }

  console.log('\n' + (bad ? 'RESULT: FAIL（' + bad + ' 项）' : 'RESULT: PASS'));
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
