// 桌面键盘回归：← → 要跟左右滑动等价
//
// 用户报过「为什么左滑右滑 keyboard 无法控制左右」—— 触摸屏上能滑，
// 桌面没触摸屏就只能点按钮。这里把三个场景钉住：
//   ① 主栏目之间 → 往后一栏、← 往前一栏（首页再往左不动）
//   ② 子页（词条详情）← 回上一级
//   ③ 背词里 → 翻面、← 记作不认识；答题里 → 是下一题（跟手指方向故意相反）
// 顺带确认输入框里按方向键不会乱跳栏目。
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
      /* 模拟一台「鼠标 + 键盘的桌面」：fine 命中、coarse 不命中。
         两个都返回 false 不行 —— 代码会退到 'ontouchstart' in window 兜底，
         而这一项在 jsdom 里恒为 true，于是整台机器被判成手机，
         桌面专属的翻页钮根本不会挂载（踩过）。 */
      win.matchMedia = q => ({
        matches: /pointer:\s*fine/.test(q), media: q,
        addListener() {}, removeListener() {},
        addEventListener() {}, removeEventListener() {}, onchange: null,
      });
      win.scrollTo = () => {};
      win.HTMLElement.prototype.scrollTo = function () {};
      win.focus = () => {};   // jsdom 未实现，stub 掉，理由同上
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
  const hash = () => (win.location.hash || '').replace(/^#/, '');
  // 按键一律打在 body 上（真实场景焦点就在文档上），让它冒泡到 document 的监听
  const key = async (k, target) => {
    const el = target || doc.body;
    el.dispatchEvent(new win.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    await wait(300);
  };
  // 答题/背词页顶部的「第几张 / 共几张」
  const step = () => {
    const t = (q('#study-wrap .study-top') || {}).textContent || '';
    const m = t.replace(/\s+/g, '').match(/(\d+)\/(\d+)/);
    return m ? +m[1] : 0;
  };

  // ---- ① 主栏目之间 ----
  console.log('== 栏目切换 ==');
  await nav('home');
  ok('首页有「开始背词」', !!q('[data-act="start"]'));
  await key('ArrowRight');
  ok('→ 从首页切到字母表', hash() === 'alpha', '#' + hash());
  await key('ArrowRight');
  ok('→ 再到词典', hash() === 'dict', '#' + hash());
  await key('ArrowRight');
  ok('→ 再到语法', hash() === 'grammar', '#' + hash());
  await key('ArrowLeft');
  ok('← 退回词典', hash() === 'dict', '#' + hash());
  await key('ArrowLeft');
  await key('ArrowLeft');
  ok('← 连按两次回到首页', hash() === 'home', '#' + hash());
  await key('ArrowLeft');
  ok('首页再按 ← 不动（不是循环翻到设置）', hash() === 'home', '#' + hash());

  // ---- ② 子页返回 ----
  console.log('\n== 子页返回 ==');
  await nav('dict/w0001');
  ok('进到词条详情', hash() === 'dict/w0001', '#' + hash());
  await key('ArrowLeft');
  ok('详情页 ← 回词典列表', hash() === 'dict', '#' + hash());

  // ---- 两侧翻页钮：键盘拿不到焦点时的鼠标出口 ----
  //
  // 用户第二次说「keyboard 还是用不了」。代码本身没问题（CDP 打真实按键能翻），
  // 问题出在按键事件根本没到页面：内嵌预览的 iframe 不一定拿得到键盘焦点。
  // 所以除了 keydown 之外补了一条不依赖焦点的路 —— 左右两侧的小圆钮。
  // 这里钉住三件事：该出现的出现、不该出现的别装可点、点了和方向键走同一条路。
  console.log('\n== 两侧翻页钮 ==');
  await nav('home');
  ok('桌面端装了翻页钮', !!q('.pager'));
  ok('首页只留「下一页」（第一栏没有上一页）',
    !!q('[data-pager="1"]') && !q('[data-pager="1"]').classList.contains('hide') &&
    q('[data-pager="-1"]').classList.contains('hide'));
  q('[data-pager="1"]').click();
  await wait(380);
  ok('点右侧钮 → 字母表', hash() === 'alpha', '#' + hash());
  ok('字母表两个钮都在',
    !q('[data-pager="1"]').classList.contains('hide') &&
    !q('[data-pager="-1"]').classList.contains('hide'));
  q('[data-pager="-1"]').click();
  await wait(380);
  ok('点左侧钮 → 回首页', hash() === 'home', '#' + hash());
  await nav('dict/w0001');
  ok('子页只留「上一页」',
    q('[data-pager="1"]').classList.contains('hide') &&
    !q('[data-pager="-1"]').classList.contains('hide'));
  q('[data-pager="-1"]').click();
  await wait(380);
  ok('子页点左侧钮 → 回词典', hash() === 'dict', '#' + hash());

  // ---- 输入框里不接管 ----
  await nav('dict');
  const inp = q('#dict-input');
  if (inp) {
    inp.focus();
    await key('ArrowRight', inp);
    ok('在搜索框里按 → 不切栏目', hash() === 'dict', '#' + hash());
  } else {
    ok('词典页有搜索框', false, '没找到 #dict-input');
  }

  // ---- ③ 背词：→ 翻面、← 不认识 ----
  console.log('\n== 背词（正面 / 背面）==');
  await nav('home');
  q('[data-act="start"]').click();
  await wait(420);
  ok('进入背词，停在正面', !!q('#study-wrap .flashcard') && !q('#study-wrap [data-act="known"]'),
    '第 ' + step() + ' 张');
  const s1 = step();
  const hint = ((q('#study-wrap .tap-hint') || {}).textContent || '').replace(/\s+/g, '');
  ok('正面提示文案跟设备走（触摸说滑、桌面说键）',
    /左滑不认识/.test(hint) || /←\s*不认识/.test(hint), hint.slice(-18));

  await key('ArrowRight');
  ok('→ 在正面翻到释义面', !!q('#study-wrap [data-act="known"]'));
  const unknownBtn = q('#study-wrap [data-act="unknown"]');
  ok('背面有「不认识」按钮', !!unknownBtn);

  await key('ArrowLeft');
  await wait(260);
  const s2 = step();
  ok('← 在背面记作不认识并进下一张', s2 === s1 + 1 || !!q('#study-wrap [data-act="start"]') || !!q('#study-wrap .result'),
    s1 + ' → ' + s2);
  // 回到正面，才能接着测答题
  const backBtn = q('#study-wrap [data-ses="close"]');
  if (backBtn) { backBtn.click(); await wait(300); }

  // ---- 纯背模式正面没有「不认识」按钮 ----
  // 这种「当前阶段没有对应动作」的情况最危险：如果方向键直接掉到栏目切换，
  // 浮层还盖着、底下页面已经被换掉，等于把人踢出去。
  console.log('\n== 纯背（没有对应动作时不能乱跳）==');
  await nav('home');
  const pureBtn = q('[data-act="pure"]');
  if (!pureBtn) { ok('首页有「纯背模式」', false); }
  else {
    pureBtn.click();
    await wait(520);
    ok('进入纯背，停在正面', !!q('#study-wrap [data-act="flip"]'));
    await key('ArrowLeft');
    ok('纯背正面按 ← 不切栏目', hash() === 'home', '#' + hash());
    await key('ArrowRight');
    ok('纯背正面按 → 翻面', !!q('#study-wrap [data-act="next-pure"]'));
    /* 光验「能翻面」不够 —— 真机上是翻完之后 → 就悬空了：
       动作表只认 data-act="known"，纯背背面只有 next-pure，
       于是 arrowNav 拿不到动作、又把按键吞掉，卡片永远停在第一张。 */
    const pStep = step();
    await key('ArrowRight');
    ok('纯背背面按 → 进下一个词', step() === pStep + 1, pStep + ' → ' + step());
    const pClose = q('#study-wrap [data-ses="close"]');
    if (pClose) { pClose.click(); await wait(280); }
  }

  // ---- ④ 答题：→ 是下一题 ----
  console.log('\n== 答题（← 上一题 / → 下一题）==');
  await nav('home');
  const testBtn = q('[data-act="test"]');
  if (!testBtn) { ok('首页有「词汇测试」入口', false); }
  else {
    testBtn.click();
    await wait(500);
    ok('进入测验，停在答题面', !!q('#study-wrap .q-stem'), '第 ' + step() + ' 张');
    const tip = ((q('#study-wrap .study-swipetip') || {}).textContent || '').replace(/\s+/g, '');
    ok('答题页提示跟设备走', /上一题/.test(tip), tip.slice(0, 26));
    const q1 = step();
    await key('ArrowRight');
    const q2 = step();
    ok('→ 是下一题（不是上一题）', q2 === q1 + 1, q1 + ' → ' + q2);
    await key('ArrowLeft');
    const q3 = step();
    ok('← 是上一题', q3 === q1, q2 + ' → ' + q3);
    // 第一题再往左应该只给一句提示，不会崩
    await key('ArrowLeft');
    ok('第一题再按 ← 不越界', step() === 1, '第 ' + step() + ' 张');
    ok('没有 JS 报错', errs.length === 0, errs.slice(0, 2).join(' | '));
    const close = q('#study-wrap [data-ses="close"]');
    if (close) { close.click(); await wait(260); }
  }

  // ---- ⑤ 语法背诵：共用 #study-wrap，但按钮是 data-g ----
  console.log('\n== 语法背诵 ==');
  await nav('grammar');
  const gs = q('[data-gstart]');
  if (!gs) { ok('语法页有背诵入口', false); }
  else {
    gs.click();
    await wait(520);
    ok('进入语法背诵，停在正面', !!q('#study-wrap [data-g="flip"]'), '第 ' + step() + ' 条');
    await key('ArrowRight');
    ok('→ 翻到讲解页', !!q('#study-wrap [data-g="known"]'));
    const g1 = step();
    await key('ArrowLeft');
    const g2 = step();
    ok('← 记作「还没记住」并进下一条', g2 === g1 + 1 && !!q('#study-wrap [data-g="flip"]'), g1 + ' → ' + g2);
    // 最关键的一条：语法背诵里按方向键不能把底下的栏目换掉（浮层还盖着）
    ok('背语法时方向键不切栏目', hash() === 'grammar', '#' + hash());
    const gClose = q('#study-wrap [data-g="close"]');
    if (gClose) { gClose.click(); await wait(300); }
  }

  // ---- ⑤-b 语法测验里的数字键 / 回车 / →
  //
  // 语法背诵跟背词共用 #study-wrap，按钮却叫 data-g。keydown 里原来只有
  // `if (!Ses.on) return;` 一刀切，于是语法测验里按 1、按空格全是静音，
  // 可设置页明写着「1–4 选项 · 空格/回车 翻面与继续」。这条链一直没人验过。
  console.log('\n== 语法测验的键盘（数字键 / 回车 / →）==');
  await nav('grammar');
  const toQuiz = async () => {
    for (let i = 0; i < 10; i++) {
      if (q('#study-wrap [data-gopt]')) return true;
      await key('ArrowRight');
    }
    return !!q('#study-wrap [data-gopt]');
  };
  const gs2 = q('[data-gstart]');
  if (!gs2) { ok('语法页有背诵入口', false); }
  else {
    gs2.click();
    await wait(520);
    ok('能走到语法测验面', await toQuiz());
    const gOpts = qa('#study-wrap [data-gopt]');
    ok('语法测验面是四选一', gOpts.length === 4, gOpts.length + ' 个');
    const q0 = step();
    await key('1');
    ok('语法测验里按 1 能答题', !!q('#study-wrap .feedback'),
      ((q('#study-wrap .feedback') || {}).textContent || '').trim().slice(0, 16));
    await key('Enter');
    ok('答完按回车进下一题', step() === q0 + 1, q0 + ' → ' + step());
    const q1 = step();
    if (await toQuiz()) {
      await key('1');
      await key('ArrowRight');
      ok('答完按 → 也能进下一题', step() === q1 + 1, q1 + ' → ' + step());
    } else {
      ok('答完按 → 也能进下一题', false, '没回到测验面');
    }
    const gc2 = q('#study-wrap [data-g="close"]');
    if (gc2) { gc2.click(); await wait(300); }
  }

  // ---- ⑤-c 答完题 →「继续」----
  //
  // 这枚按钮是答完题才塞进 #fb-slot 的。以前只挂 onclick：DOM 一旦重建
  // （切模式、翻回来重绘、续学接回）它就成了一枚点不动的死按钮 —— 用户报的
  // 「答完 → 下一题点不动」就是这一类。现在统一走 document 上的事件委托，
  // 这里钉住两件事：按钮上没有内联 onclick；点一下确实进下一题。
  console.log('\n== 答完题 →「继续」==');
  await nav('home');
  const tbtn = q('[data-act="test"]');
  if (!tbtn) { ok('首页有「词汇测试」', false); }
  else {
    tbtn.click();
    await wait(520);
    const topt = q('#study-wrap .opt');
    if (!topt) { ok('词汇测试直接出题', false); }
    else {
      const tq0 = step();
      topt.click();
      await wait(320);
      const tnx = q('#study-wrap [data-next]');
      ok('答完有「继续」', !!tnx, tnx ? (tnx.textContent || '').trim() : '没找到');
      ok('「继续」不挂内联 onclick（走全局委托）', !!tnx && tnx.onclick === null,
        tnx ? String(tnx.onclick) : '');
      if (tnx) { tnx.click(); await wait(360); }
      ok('点「继续」进下一题', step() === tq0 + 1, tq0 + ' → ' + step());
    }
    const tclose = q('#study-wrap [data-ses="close"]');
    if (tclose) { tclose.click(); await wait(300); }
  }

  // ---- 全跳过：结算页不能给「0%」这种假评分 ----
  //
  // 经典模式下每张卡是「正面 → 背面 → 一道测验」，测验面上按 → 是「跳过」。
  // 一路按 → 走完 20 张，就是 20 题全跳过、一题没答 —— 这时原来标题是「0% 正确率」，
  // 读起来像全答错了。改成说清楚「多少个词跳过了测验」。
  console.log('\n== 结算页（一题没答时）==');
  await nav('home');
  const st = q('[data-act="start"]');
  if (st) {
    st.click();
    await wait(420);
    let sum = null;
    for (let i = 0; i < 80; i++) {
      doc.body.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
      await wait(70);
      const body = q('#study-wrap .study-body');
      const t = body ? (body.textContent || '') : '';
      if (/完成/.test(t) && /(正确率|跳过)/.test(t)) { sum = t; break; }
    }
    ok('一路按 → 能走到结算页', !!sum, sum ? sum.replace(/\s+/g, ' ').trim().slice(0, 28) : '没进结算');
    ok('全跳过时不摆「0%」', !!sum && !/0%/.test(sum));
    ok('全跳过时说清楚跳过了多少', !!sum && /跳过/.test(sum));
    const doneBtn = q('#study-wrap .study-body [data-ses="close"]');
    if (doneBtn) { doneBtn.click(); await wait(300); }
    await nav('home');
  } else {
    ok('首页有「开始背词」', false);
  }

  console.log('\n== 结算页（快速自评：一路按 → 全标认识）==');
  /* 快速自评的卡上韩文和中文是同时摆着的，点「认识」是自评、不是答题。
     以前结算页照搬测验那套，会给出「100% 正确率 / 答对 20」——
     看着像满分，实际上什么都没考。 */
  const cells = () => qa('#study-wrap .stat-grid .sg .n').map(x => x.textContent.trim());
  const bigNum = () => {
    const el = q('#study-wrap .study-body div[style*="font-size:54px"]');
    return el ? el.textContent.trim() : '';
  };
  const runQuick = async k => {
    await nav('home');
    const b = q('[data-act="quick"]');
    if (!b) { ok('首页有「快速自评」', false); return null; }
    b.click();
    await wait(500);
    const total = +(function () {
      const t = (q('#study-wrap .study-top') || {}).textContent || '';
      const m = t.replace(/\s+/g, '').match(/(\d+)\/(\d+)/);
      return m ? +m[2] : 0;
    })();
    let sum = null;
    for (let i = 0; i < 140; i++) {
      const body = q('#study-wrap .study-body');
      const t = body ? (body.textContent || '') : '';
      if (/完成/.test(t) && /标了/.test(t)) { sum = t; break; }
      doc.body.dispatchEvent(new win.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
      await wait(55);
    }
    const out = {
      total, sum: sum ? sum.replace(/\s+/g, ' ').trim() : '', cells: cells(), big: bigNum(),
      // 自评 / 纯背都不测验，顶上那个模式开关说的是「下次背词用哪种」，
      // 摆在这一轮里就是误导 —— 截图里显示成「经典」，可眼前明明是自评卡
      tgl: !!q('#study-wrap [data-mode-tgl]'),
      chip: ((q('#study-wrap .mode-chip') || {}).textContent || '').trim(),
    };
    const done = q('#study-wrap .study-body [data-ses="close"]');
    if (done) { done.click(); await wait(300); }
    return out;
  };

  const r1 = await runQuick('ArrowRight');
  ok('快速自评一路按 → 能走到结算页', !!(r1 && r1.sum), r1 && r1.sum ? r1.sum.slice(0, 30) : '没进结算');
  ok('自评结算不说「正确率」', !!(r1 && r1.sum) && !/正确率/.test(r1.sum));
  ok('自评结算说的是「标了几个认识」', !!(r1 && r1.sum) && /标了/.test(r1.sum));
  ok('全标认识时大字等于题数', !!(r1 && r1.total) && r1.big === String(r1.total), r1 ? r1.big + ' / ' + r1.total : '');
  ok('全标认识时「不认识」是 0', !!(r1 && r1.cells.length === 2) && r1.cells[1] === '0', r1 ? r1.cells.join(' / ') : '');
  ok('快速自评顶部不挂模式开关', !!(r1 && !r1.tgl), r1 ? '模式开关' + (r1.tgl ? '在' : '不在') : '');
  ok('快速自评顶部标的是「自评」', !!(r1 && r1.chip === '自评'), r1 ? '标签：' + r1.chip : '');

  console.log('\n== 结算页（快速自评：一路按 ← 全标不认识）==');
  const r2 = await runQuick('ArrowLeft');
  ok('快速自评一路按 ← 也能走完', !!(r2 && r2.sum), r2 && r2.sum ? r2.sum.slice(0, 30) : '没进结算');
  ok('全标不认识时不摆「0%」', !!(r2 && r2.sum) && !/0%/.test(r2.sum));
  ok('全标不认识时大字是 0', !!(r2 && r2.big === '0'), r2 ? r2.big : '');
  ok('全标不认识时两个格子加回去等于题数',
    !!(r2 && r2.total) && (+r2.cells[0] + +r2.cells[1]) === r2.total, r2 ? r2.cells.join(' + ') + ' = ' + r2.total : '');
  await nav('home');

  // ---- 提示文案两套都得在 ----
  // jsdom 里 'ontouchstart' in window 恒为 true，所以上面只能验「有一版」。
  // 这里直接查源码，确保桌面那版（键盘提示）没被后来的人删掉。
  console.log('\n== 提示文案 ==');
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'assets', 'app.js'), 'utf8');
  ok('桌面版背词提示还在', /'← 不认识　·　→ 看释义'/.test(src));
  ok('桌面版答题提示还在', /'← 上一题　·　→ 下一题'/.test(src));
  ok('设置页写了 ← → 的用途', /← → 切栏目/.test(src));

  // ---- 手机分支：粗指针下提示要写「左滑」 ----
  // 上面那个实例 matchMedia 全 false，等于桌面；这里再开一个只认 (pointer: coarse)，
  // 验的是「同一份代码在手机上真的会写滑动版」，而不是靠肉眼。
  console.log('\n== 手机分支（(pointer: coarse) 命中时写滑动版）==');
  const dom2 = await JSDOM.fromURL(BASE, {
    runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    beforeParse(win) {
      try { win.localStorage.clear(); } catch (e) {}
      win.fetch = (u, o) => fetch(new URL(u, BASE).href, o);
      win.HTMLMediaElement.prototype.play = () => Promise.resolve();
      win.HTMLMediaElement.prototype.pause = () => {};
      win.HTMLMediaElement.prototype.load = () => {};
      win.matchMedia = m => ({
        matches: /pointer:\s*coarse/.test(m), media: m,
        addListener() {}, removeListener() {},
        addEventListener() {}, removeEventListener() {}, onchange: null,
      });
      win.scrollTo = () => {};
      win.HTMLElement.prototype.scrollTo = function () {};
      // jsdom 没实现 window.focus()，不 stub 会往 virtualConsole 里塞一条
      // not-implemented，最后「无 JS 报错」那条断言就无辜挂掉
      win.focus = () => {};
    },
  });
  {
    const d2 = dom2.window.document;
    const t1 = Date.now();
    while (Date.now() - t1 < 15000) {
      if (/全库\s*\d+\s*词/.test((d2.querySelector('#view') || {}).textContent || '')) break;
      await wait(120);
    }
    const st2 = d2.querySelector('[data-act="start"]');
    if (st2) {
      st2.click();
      await wait(650);
      const h2 = d2.querySelector('#study-wrap .tap-hint');
      const txt = h2 ? h2.textContent.replace(/\s+/g, ' ').trim() : '';
      ok('粗指针下提示写「左滑」', /左滑不认识/.test(txt), txt.slice(-18));
    } else {
      ok('手机实例能进背词', false);
    }
    dom2.window.close();
  }

  console.log('\nRESULT: ' + (bad === 0 ? 'PASS' : 'FAIL (' + bad + ')'));
  process.exit(bad === 0 ? 0 : 1);
})().catch(e => { console.error('✗ 崩溃：', e && e.stack || e); process.exit(1); });
