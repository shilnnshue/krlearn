// 学习记忆回归：进度落盘 → 关掉重开还在 → 备份能合并回来
// 用法：node tools/check_persist.js（需要本地服务跑在 8765）
const { JSDOM, VirtualConsole } = require('jsdom');
const fs = require('fs');
const path = require('path');
const BASE = 'http://127.0.0.1:8765/index.html';
const SKEY = 'krlearn.v1';

const boot = async (seed, bak) => {
  const errs = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errs.push('jsdomError: ' + (e.message || e)));
  const dom = await JSDOM.fromURL(BASE, {
    runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(win) {
      try { win.localStorage.clear(); } catch (e) {}
      if (bak) win.localStorage.setItem(SKEY + '.bak', bak);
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
  return { dom, win, doc, wait, q, errs };
};

(async () => {
  let bad = 0;
  const ok = (label, cond, extra) => {
    console.log('  ' + (cond ? '✓' : '✗') + ' ' + label + (extra ? '　' + extra : ''));
    if (!cond) bad++;
  };

  // ---------- 第一轮：学 3 个词，看有没有落盘 ----------
  console.log('== 第一轮：学 3 个词 ==');
  let s = await boot(null);
  let { win, doc, wait, q } = s;
  const nav = async h => {
    win.location.hash = '#' + h;
    win.dispatchEvent(new win.Event('hashchange'));
    await wait(400);
  };
  await nav('home');
  q('[data-act="quick"]').click();
  await wait(400);
  const learned = [];
  for (let i = 0; i < 3; i++) {
    const wd = q('#study-wrap .flashcard .word');
    if (!wd) break;
    learned.push(wd.textContent.trim());
    const b = q('[data-act="known-fast"]');
    if (!b) break;
    b.click();
    await wait(420);
  }
  const closeBtn = q('#study-wrap [data-ses="close"]');
  if (closeBtn) closeBtn.click();
  await wait(400);

  let db = JSON.parse(win.localStorage.getItem(SKEY) || '{}');
  const prog = db.progress || {};
  ok('答过的词写进了 localStorage', Object.keys(prog).length === 3, 'progress ' + Object.keys(prog).length + ' 条：' + learned.join(' '));
  ok('每条都存了韩文原词（换词库也能找回）', Object.values(prog).every(p => !!p.ko));
  ok('状态已经离开「新词」', Object.values(prog).every(p => p.state !== 0), 'state ' + Object.values(prog).map(p => p.state).join(','));
  ok('今天的学习量记了 3', ((db.log || {})[Object.keys(db.log || {})[0]] || {}).new === 3);
  // 首次打开时没有旧存档可留，这时候不该凭空写一份空副本
  ok('没有旧存档时不写空副本', !win.localStorage.getItem(SKEY + '.bak'));

  // ---------- 第二轮：同一个存档重开，首页要认得 ----------
  console.log('\n== 第二轮：重开（同一份存档） ==');
  s = await boot(win.localStorage.getItem(SKEY));
  win = s.win; doc = s.doc; wait = s.wait; q = s.q;
  await wait(600);
  const homeTxt = (q('.deck-prog') || {}).textContent.replace(/\s+/g, ' ').trim();
  ok('首页「已学」不是 0', /^3\s*\//.test(homeTxt), homeTxt);
  // 启动时先把上一版存档复制一份，主存档哪天被清掉还能从 .bak 捞回来
  const bak = win.localStorage.getItem(SKEY + '.bak');
  ok('启动时留了上一版副本', !!bak, bak ? '副本里有 ' + Object.keys(JSON.parse(bak).progress || {}).length + ' 条进度' : '');
  q('[data-act="start"]').click();
  await wait(500);
  const shown = (q('#study-wrap .flashcard .word') || {}).textContent.trim();
  ok('新开一轮不再给学过的词', !!shown && learned.indexOf(shown) < 0, '给了 ' + shown);
  const c2 = q('#study-wrap [data-ses="close"]');
  if (c2) c2.click();
  await wait(300);

  // ---------- 第三轮：恢复备份 ----------
  console.log('\n== 第三轮：恢复备份 ==');
  const words = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'words.json'), 'utf8'));
  const pick = words.find(w => learned.indexOf(w.korean) < 0);
  ok('找到一条没学过的词做备份样本', !!pick, pick ? pick.korean : '');
  const backup = {
    progress: {},
    grammarDone: { g001: 1700000000000 },
    log: { [Object.keys(JSON.parse(win.localStorage.getItem(SKEY)).log)[0]]: { new: 9, review: 4 } },
  };
  backup.progress[pick.id] = {
    ko: pick.korean, due: Date.now() + 86400000, stability: 12, difficulty: 5,
    elapsed_days: 0, scheduled_days: 2, reps: 4, lapses: 0, state: 2,
    last_review: Date.now() - 3600000, mastered: false, starred: false, wrong: 0,
  };
  // 再塞一条「更旧的同词进度」，合并时不该覆盖本机新的
  const localFirst = Object.keys(JSON.parse(win.localStorage.getItem(SKEY)).progress)[0];
  const localKo = JSON.parse(win.localStorage.getItem(SKEY)).progress[localFirst].ko;
  backup.progress['legacy-zzz'] = {
    ko: localKo, due: 1, stability: 1, difficulty: 9, elapsed_days: 0, scheduled_days: 1,
    reps: 0, lapses: 0, state: 0, last_review: 1, mastered: false, starred: false, wrong: 0,
  };

  await nav('settings');
  const restoreRow = q('[data-act="restore"]');
  ok('设置页有「恢复学习进度」入口', !!restoreRow);
  ok('设置页显示本机进度', /已学\s*3\s*词/.test((q('#view') || {}).textContent.replace(/\s+/g, ' ')));
  restoreRow.click();
  await wait(300);
  const ta = q('#sh-ta');
  ok('弹出恢复面板', !!ta);
  ta.value = JSON.stringify(backup);
  q('[data-sh="apply"]').click();
  await wait(500);
  ok('恢复后面板自动关掉', !q('#sheet'));
  db = JSON.parse(win.localStorage.getItem(SKEY));
  ok('备份里的新词补进来了', Object.values(db.progress).some(p => p.ko === pick.korean), '现在 ' + Object.keys(db.progress).length + ' 条');
  ok('语法「已学会」也补进来了', !!db.grammarDone.g001);
  ok('本机更新的那条没被旧备份覆盖', (db.progress[localFirst] || {}).reps >= 1, 'reps ' + (db.progress[localFirst] || {}).reps);
  ok('日志取较大值', Object.values(db.log)[0].new === 9, JSON.stringify(Object.values(db.log)[0]));

  // 坏输入不该炸
  restoreRow.click();
  await wait(250);
  q('#sh-ta').value = '不是 json';
  q('[data-sh="apply"]').click();
  await wait(200);
  ok('粘贴垃圾内容只提示、不崩', !!q('#sh-ta') && !!q('#toast'));
  q('[data-sh="close"]').click();
  await wait(150);
  ok('能手动关掉面板', !q('#sheet'));

  ok('没有 JS 报错', s.errs.length === 0, s.errs.slice(0, 2).join(' | '));

  // ---------- 第四轮：背到一半刷新，下次要能接着来 ----------
  // 用户最容易觉得「进度没记住」的时刻不是存档丢了，而是这一轮没走完 ——
  // 背到第 3 张关掉页面，重新点开始又从第 1 张排。
  console.log('\n== 第四轮：背到一半刷新能接着来 ==');
  let s2 = await boot(null);
  let w2 = s2.win, q2 = s2.q, wait2 = s2.wait;
  const nav2 = async h => {
    w2.location.hash = '#' + h;
    w2.dispatchEvent(new w2.Event('hashchange'));
    await wait2(400);
  };
  await nav2('home');
  q2('[data-act="quick"]').click();
  await wait2(500);
  for (let i = 0; i < 2; i++) {
    const b = q2('[data-act="known-fast"]');
    if (!b) break;
    b.click();
    await wait2(420);
  }
  // 不点关闭，直接读存档 —— 等价于用户把页面关掉 / 刷新
  const mid = JSON.parse(w2.localStorage.getItem(SKEY) || '{}');
  ok('中途存档里记了断点', !!(mid.sess && mid.sess.i > 0),
    mid.sess ? ('第 ' + mid.sess.i + ' / ' + mid.sess.ids.length + ' 个') : '无');
  ok('断点记的是这一轮的队列，不是整个词本', !!mid.sess && mid.sess.ids.length === 20,
    mid.sess ? mid.sess.ids.length + ' 个' : '');
  w2.close();

  s2 = await boot(JSON.stringify(mid));
  w2 = s2.win; q2 = s2.q; wait2 = s2.wait;
  const rb = q2('[data-act="resume"]');
  ok('首页出现「接着来」', !!rb, rb ? rb.textContent.replace(/\s+/g, ' ').trim() : '无');
  if (rb) {
    rb.click();
    await wait2(700);
    const pg = (q2('#study-wrap .study-top > div:last-child') || {}).textContent || '';
    ok('点进去直接落在断点那一张', /3\s*\/\s*20/.test(pg), pg.trim());
    const c3 = q2('#study-wrap [data-ses="close"]');
    if (c3) { c3.click(); await wait2(400); }
    const after = JSON.parse(w2.localStorage.getItem(SKEY) || '{}');
    // ✕ 只是「今天先到这」，不是「这一轮结束」—— 断点必须留着，否则又是从头来
    ok('中途 ✕ 关掉，断点留着', !!(after.sess && after.sess.i > 0),
      after.sess ? ('第 ' + after.sess.i + ' 个') : '被清掉了');
    const rb2 = q2('[data-act="resume"]');
    ok('关掉后首页还能「接着来」', !!rb2, rb2 ? rb2.textContent.replace(/\s+/g, ' ').trim() : '无');

    /* 续学的结算页要数**整轮**：先答了 2 张、续上再答 18 张。
       只存队列和下标的话，结算页会说「14 个」，可进度条明明是 20/20。 */
    if (rb2) {
      rb2.click();
      await wait2(650);
      for (let i = 0; i < 90; i++) {
        const t = (q2('#study-wrap .study-body') || {}).textContent || '';
        if (/完成/.test(t) && /标了/.test(t)) break;
        const kb = q2('[data-act="known-fast"]');
        if (kb) kb.click();
        await wait2(150);
      }
      const bigEl = q2('#study-wrap .study-body div[style*="font-size:54px"]');
      ok('续学之后结算页数的是整轮', !!bigEl && bigEl.textContent.trim() === '20',
        (bigEl ? bigEl.textContent.trim() : '无') + ' / 20');
      const cf2 = q2('#study-wrap .study-body [data-ses="close"]');
      if (cf2) { cf2.click(); await wait2(300); }
    }
  }
  ok('第四轮没有 JS 报错', s2.errs.length === 0, s2.errs.slice(0, 2).join(' | '));
  w2.close();

  // 走完整轮（结算页）就该把断点清掉，不然它会一直挂着
  console.log('\n== 第五轮：走完一轮不留断点 ==');
  let s3 = await boot(JSON.stringify({ settings: { newPerDay: 1 } }));
  let w3 = s3.win, q3 = s3.q, wait3 = s3.wait;
  q3('[data-act="quick"]').click();
  await wait3(500);
  const kb = q3('[data-act="known-fast"]');
  if (kb) { kb.click(); await wait3(600); }
  const endTxt = ((q3('#study-wrap .study-body') || {}).textContent || '').replace(/\s+/g, ' ').trim();
  // 快速自评现在按自评的口径说（「标了几个认识」），不再有「正确率」二字 ——
  // 这里只验「结算页出来了」，具体文案由 check_keys.js 那几条盯着。
  ok('一张卡也能走到结算页', /正确率|标了|跳过|过了/.test(endTxt), endTxt.slice(0, 30));
  const fin = JSON.parse(w3.localStorage.getItem(SKEY) || '{}');
  ok('走完后断点被清掉', !fin.sess);
  const cf = q3('#study-wrap [data-ses="close"]');
  if (cf) { cf.click(); await wait3(400); }
  ok('第五轮没有 JS 报错', s3.errs.length === 0, s3.errs.slice(0, 2).join(' | '));
  w3.close();

  // ---------- 第六轮：正式存档被清空，副本还在 → 自动捞回来 ----------
  // 用户说「学了单词一刷新就没了」。浏览器清一次站点数据、或者写满静默失败，
  // 主键就空了 —— 而一份完好的副本一直躺在 krlearn.v1.bak 里没人用。
  console.log('\n== 第六轮：主存档空了，副本还在 ==');
  const good = JSON.stringify({
    settings: { deck: 'yonsei1', newPerDay: 20 },
    progress: {
      w0001: { ko: '먹다', due: Date.now() + 86400000, stability: 5, difficulty: 5, elapsed_days: 0, scheduled_days: 2, reps: 2, lapses: 0, state: 2, last_review: Date.now() - 3600000, mastered: false, starred: false, wrong: 0 },
      w0002: { ko: '가다', due: Date.now() + 86400000, stability: 5, difficulty: 5, elapsed_days: 0, scheduled_days: 2, reps: 2, lapses: 0, state: 2, last_review: Date.now() - 3600000, mastered: false, starred: false, wrong: 0 },
      w0003: { ko: '오다', due: Date.now() + 86400000, stability: 5, difficulty: 5, elapsed_days: 0, scheduled_days: 2, reps: 2, lapses: 0, state: 2, last_review: Date.now() - 3600000, mastered: false, starred: false, wrong: 0 }
    },
    log: {}, hist: {}, notes: {}, sentStar: {}, grammarDone: {}, gprog: {}
  });
  let s4 = await boot(JSON.stringify({ settings: { deck: 'yonsei1', newPerDay: 20 }, progress: {} }), good);
  let w4 = s4.win, q4 = s4.q, wait4 = s4.wait;
  await wait4(600);
  const rec = JSON.parse(w4.localStorage.getItem(SKEY) || '{}');
  ok('主存档是空壳、副本有 3 个词 → 启动时自动恢复', Object.keys(rec.progress || {}).length === 3,
    '现在 ' + Object.keys(rec.progress || {}).length + ' 条');
  const recTxt = (q4('.deck-prog') || {}).textContent.replace(/\s+/g, ' ').trim();
  ok('恢复后首页认得出 3 个', /^3\s*\//.test(recTxt), recTxt);
  ok('提示了「已从本机副本恢复」', /副本/.test(((q4('#toast') || {}).textContent || '')));
  ok('第六轮没有 JS 报错', s4.errs.length === 0, s4.errs.slice(0, 2).join(' | '));
  w4.close();

  // ---------- 第七轮：清空进度要把副本一起删掉 ----------
  console.log('\n== 第七轮：清空进度后副本不复活 ==');
  let s5 = await boot(good, good);
  let w5 = s5.win, q5 = s5.q, wait5 = s5.wait;
  w5.confirm = () => true;
  w5.location.hash = '#settings'; w5.dispatchEvent(new w5.Event('hashchange'));
  await wait5(500);
  const resetBtn = q5('[data-act="reset"]');
  ok('设置页有「清空全部进度」', !!resetBtn);
  if (resetBtn) {
    resetBtn.click();
    await wait5(500);
    const afterReset = JSON.parse(w5.localStorage.getItem(SKEY) || '{}');
    ok('清空后正式存档没有进度', Object.keys(afterReset.progress || {}).length === 0);
    ok('清空后副本也删掉了（否则下次启动会复活）', !w5.localStorage.getItem(SKEY + '.bak'));
  }
  ok('第七轮没有 JS 报错', s5.errs.length === 0, s5.errs.slice(0, 2).join(' | '));
  w5.close();

  // ---------- 第八轮：语法背到一半关掉，续上要接上统计 ----------
  // 语法会话走的是 GSes，断点里也得带上 stats / gwrong ——
  // 只存队列和下标的话，续上走完 20 条，结算页会说「16 题」。
  console.log('\n== 第八轮：语法续学（结算页数整轮）==');
  let s6 = await boot(null);
  let w6 = s6.win, q6 = s6.q, wait6 = s6.wait;
  const nav6 = async h => {
    w6.location.hash = '#' + h;
    w6.dispatchEvent(new w6.Event('hashchange'));
    await wait6(400);
  };
  await nav6('grammar');
  const gsBtn = q6('[data-gstart]');
  ok('语法页有背诵入口', !!gsBtn);
  if (gsBtn) {
    gsBtn.click();
    await wait6(700);
    for (let k = 0; k < 3; k++) {
      const fl = q6('#study-wrap [data-g="flip"]');
      if (fl) { fl.click(); await wait6(280); }
      const kn = q6('#study-wrap [data-g="known"]');
      if (kn) { kn.click(); await wait6(320); }
      const op = q6('#study-wrap [data-gopt]');
      if (op) { op.click(); await wait6(320); }
      const nx = q6('#study-wrap [data-g="next"]');
      if (nx) { nx.click(); await wait6(320); }
    }
    const mid6 = JSON.parse(w6.localStorage.getItem(SKEY) || '{}');
    ok('语法断点记了统计', !!(mid6.sess && mid6.sess.g === 1 && mid6.sess.stats),
      mid6.sess ? ('第 ' + mid6.sess.i + ' 条 · 答对 ' + ((mid6.sess.stats || {}).right | 0)) : '无');
    const gc = q6('#study-wrap [data-g="close"]');
    if (gc) { gc.click(); await wait6(400); }
    w6.close();

    s6 = await boot(JSON.stringify(mid6));
    w6 = s6.win; q6 = s6.q; wait6 = s6.wait;
    const rb6 = q6('[data-act="resume"]');
    ok('语法也能「接着来」', !!rb6, rb6 ? rb6.textContent.replace(/\s+/g, ' ').trim() : '无');
    if (rb6) {
      rb6.click();
      await wait6(700);
      for (let i = 0; i < 260; i++) {
        const t = (q6('#study-wrap .study-body') || {}).textContent || '';
        if (/本次题数/.test(t)) break;
        /* 顺序要紧：答完之后选项还在（只是 locked），「下一题」必须排在选项前面，
           否则会对着已锁的选项反复点，原地打转。 */
        const nx = q6('#study-wrap [data-g="next"]');
        if (nx) { nx.click(); await wait6(190); continue; }
        const fl = q6('#study-wrap [data-g="flip"]');
        if (fl) { fl.click(); await wait6(170); continue; }
        const kn = q6('#study-wrap [data-g="known"]');
        if (kn) { kn.click(); await wait6(190); continue; }
        const op = q6('#study-wrap [data-gopt]');
        if (op) { op.click(); await wait6(190); continue; }
        await wait6(140);
      }
      const cells = [...s6.doc.querySelectorAll('#study-wrap .stat-grid .sg .n')].map(x => x.textContent.trim());
      const grest = (q6('#study-wrap .study-body') || {}).textContent || '';
      ok('语法续学结算也是整轮 20 题', cells[0] === '20', cells.join(' / ') + ' ｜ ' + grest.replace(/\s+/g, ' ').slice(0, 70));
      ok('语法续学的错题回顾也在', /这一轮错了/.test(grest) || cells[2] === '0',
        cells[2] === '0' ? '这一轮没答错' : '有错题回顾');
    }
  }
  ok('第八轮没有 JS 报错', s6.errs.length === 0, s6.errs.slice(0, 2).join(' | '));
  w6.close();

  // ---------- 第九轮：经典模式续学，往回翻看到的是「已作答」的只读回顾 ----------
  // rec 原来只在内存里，续学一清空，往回翻就变成一道没答过的新题 ——
  // 再答一遍等于同一个词在一轮里判两次。
  console.log('\n== 第九轮：续学后的「上一题」==');
  let s7 = await boot(null);
  let w7 = s7.win, q7 = s7.q, wait7 = s7.wait;
  const rkey = async k => {
    w7.document.body.dispatchEvent(new w7.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    await wait7(260);
  };
  await nav7home();
  async function nav7home() {
    w7.location.hash = '#home';
    w7.dispatchEvent(new w7.Event('hashchange'));
    await wait7(400);
  }
  const startBtn = q7('[data-act="start"]');
  ok('首页有「开始背词」', !!startBtn);
  if (startBtn) {
    startBtn.click();
    await wait7(700);
    for (let k = 0; k < 3; k++) {
      const fl = q7('#study-wrap [data-act="flip"]');
      if (fl) { fl.click(); await wait7(250); }
      const kn = q7('#study-wrap [data-act="known"]');
      if (kn) { kn.click(); await wait7(300); }
      const op = q7('#study-wrap .opt');
      if (op) { op.click(); await wait7(300); }
      const tiles = [...w7.document.querySelectorAll('#study-wrap .match-grid .m')];
      if (tiles.length) {
        const map = {};
        tiles.forEach(t => { if (t.classList.contains('done')) return; (map[t.dataset.oid] = map[t.dataset.oid] || []).push(t); });
        for (const pair of Object.values(map)) { for (const t of pair) { t.click(); await wait7(80); } }
        await wait7(300);
      }
      const nx = q7('#study-wrap [data-next]');
      if (nx) { nx.click(); await wait7(300); }
    }
    const mid7 = JSON.parse(w7.localStorage.getItem(SKEY) || '{}');
    ok('断点记了「答过哪些题」', !!mid7.sess && Array.isArray(mid7.sess.recSnap) && mid7.sess.recSnap.length >= 2,
      mid7.sess ? (mid7.sess.recSnap || []).length + ' 题' : '无');
    const c7 = q7('#study-wrap [data-ses="close"]');
    if (c7) { c7.click(); await wait7(400); }
    w7.close();

    s7 = await boot(JSON.stringify(mid7));
    w7 = s7.win; q7 = s7.q; wait7 = s7.wait;
    const rb7 = q7('[data-act="resume"]');
    ok('续学入口在', !!rb7, rb7 ? rb7.textContent.replace(/\s+/g, ' ').trim() : '无');
    if (rb7) {
      rb7.click();
      await wait7(700);
      // 正面 → 背面 → 出题（正面按 ← 是「不认识」，只有答题面才往回翻）
      await rkey('ArrowRight');
      await rkey('ArrowRight');
      await rkey('ArrowLeft');
      const tag = ((q7('#study-wrap .q-tag') || {}).textContent || '').trim();
      ok('续学往回翻是「已作答」的只读回顾', /已作答/.test(tag), tag || '没有 q-tag');
      const fb = ((q7('#study-wrap .feedback') || {}).textContent || '').replace(/\s+/g, ' ').trim();
      ok('回顾卡带着当时的选择', /你的选择/.test(fb) || /四组配对完成/.test(fb), fb.slice(0, 40));
      ok('回顾卡上没有可点的选项', !q7('#study-wrap .opt'));
      const c8 = q7('#study-wrap [data-ses="close"]');
      if (c8) { c8.click(); await wait7(300); }
    }
  }
  ok('第九轮没有 JS 报错', s7.errs.length === 0, s7.errs.slice(0, 2).join(' | '));
  w7.close();

  console.log('\n' + (bad ? ('✗ ' + bad + ' 条不通过') : '✓ 学习记忆全部通过'));
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
