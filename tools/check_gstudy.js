// 语法背诵模式回归：入口 → 讲解卡 → 测验 → 反馈 → 结算 → 进度落盘
// 用法：node tools/check_gstudy.js（需要本地服务跑在 8765）
const { JSDOM, VirtualConsole } = require('jsdom');
const fs = require('fs');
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
  // 光有 .kw 不够，点下去得真弹词卡，而且不能顺带把卡片翻回去 / 播朗读
  if (kws.length) {
    const before = qa('#study-wrap .playing').length;
    kws[0].click();
    await wait(240);
    const pop = q('#kwpop');
    ok('讲解卡里点词弹词卡', !!pop && pop.hidden === false,
      ((pop || {}).textContent || '').replace(/\s+/g, ' ').trim().slice(0, 32));
    ok('点词不触发朗读', qa('#study-wrap .playing').length === before);
    ok('点词后讲解卡还在', !!q('.grev-form'));
    if (q('#kwpop .kwp-x')) q('#kwpop .kwp-x').click();
    await wait(140);
    ok('能关掉词卡', q('#kwpop').hidden === true);
  }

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

  // 先摸清正确答案：随便点一个，被标成 .right 的那个 data-gopt 就是语法 id
  qa('#study-wrap .opt')[0].click();
  await wait(240);
  const rightOpt = qa('#study-wrap .opt').find(o => o.classList.contains('right'));
  const answerId = rightOpt && rightOpt.dataset.gopt;
  q('#study-wrap [data-g="close"]').click();
  await wait(260);

  console.log('\n== 结算页错题回顾 ==');
  // 关掉后还停在详情页，直接再开一轮，故意点错：挑 data-gopt 不等于 answerId 的
  q('[data-gtest]').click();
  await wait(400);
  const badOpt = qa('#study-wrap .opt').find(o => o.dataset.gopt !== answerId);
  ok('能挑到一个错项', !!answerId && !!badOpt, '正确答案 ' + answerId);
  badOpt.click();
  await wait(260);
  ok('判为答错', /答错/.test((q('#fb-slot .feedback') || {}).textContent || ''));

  q('#fb-slot [data-g="next"]').click();
  await wait(400);
  const resTxt = (q('#study-wrap .study-body') || {}).textContent || '';
  ok('进入结算页', /正确率/.test(resTxt));
  const wrongItems = qa('#study-wrap .g-wrong-item');
  ok('结算页列出这一轮错的', wrongItems.length === 1, wrongItems.length + ' 条');
  const restNum = +((resTxt.match(/还剩\s*(\d+)\s*条/) || [])[1] || -1);
  // 单条测验是初级条目：剩余数必须是「初级未学」，不能是全库。
  // 分母从数据里读，别写死 —— 初级从 70 补到 88 时，写死 70 的断言就假失败了。
  const lvN = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'grammar.json'), 'utf8'))
    .filter(g => g.level === '初级').length;
  ok('剩余统计按本轮等级算', restNum >= 0 && restNum <= lvN, '还剩 ' + restNum + ' 条 / 初级共 ' + lvN + ' 条');

  wrongItems[0].click();
  await wait(420);
  const oneProg = (q('#study-wrap .study-top > div:last-child') || {}).textContent || '';
  ok('点错题单开一轮', qa('#study-wrap .opt').length === 4 && /1 \/ 1/.test(oneProg),
    oneProg.trim());
  q('#study-wrap [data-g="close"]').click();
  await wait(260);

  // ---- 一整轮（20 题）全部作答，验「多条错题一起再练」----
  // 每题都点 A，答案随机落在 ABCD 上，20 题全对的概率是 4^-20，实际必然有错题。
  console.log('\n== 一轮 20 题 ==');
  await nav('grammar');
  q('[data-gstart]').click();
  await wait(400);
  let answered = 0, x2fSeen = 0, x2fBad = 0, x2fKw = 0, x2fKwBad = 0;
  for (let k = 0; k < 26; k++) {
    if (q('#study-wrap .g-wrong')) break;             // 已经到结算页
    if (q('[data-g="flip"]')) { q('[data-g="flip"]').click(); await wait(140); }
    if (q('[data-g="known"]')) { q('[data-g="known"]').click(); await wait(140); }
    const o = qa('#study-wrap .opt');
    if (!o.length) break;
    // 「看例句，选语法」：句子得有韩文，错误选项不能是这句本身就在用的语法。
    // 正确选项当然就是这句在用的那条，所以先点完拿到 .right，再把它排除掉。
    const tagTxt = (q('#study-wrap .q-tag') || {}).textContent || '';
    const isX2f = /看例句/.test(tagTxt);
    const sent = isX2f ? ((q('#study-wrap .q-stem .big') || {}).textContent || '') : '';
    // 题干里看不懂的词得能点开查，而且点了不能顺手把选项选上
    if (isX2f) {
      const kw = q('#study-wrap .q-stem .big .kw');
      if (kw) {
        x2fKw++;
        kw.click();
        await wait(200);
        if (!(q('#kwpop') && q('#kwpop').hidden === false)) x2fKwBad++;
        if (qa('#study-wrap .opt.right').length) x2fKwBad++;
        if (q('#kwpop .kwp-x')) q('#kwpop .kwp-x').click();
        await wait(140);
      }
    }
    o[0].click();
    answered++;
    await wait(160);
    if (isX2f) {
      x2fSeen++;
      if (!/[가-힣]/.test(sent)) x2fBad++;
      const right = o.find(b => b.classList.contains('right'));
      o.forEach(b => {
        if (b === right) return;
        const form = b.textContent.replace(/^[ABCD]/, '').trim();
        let core = form.split(' ').pop()
          .replace(/\(으\)/g, '').replace(/[()]/g, '').replace(/^[-–]+/, '');
        const parts = core.split('/').filter(Boolean);
        core = parts.length ? parts[parts.length - 1] : core;
        if (core && sent.indexOf(core) >= 0) x2fBad++;
      });
    }
    const nb = q('#fb-slot [data-g="next"]');
    if (!nb) break;
    nb.click();
    await wait(160);
  }
  const roundTxt = (q('#study-wrap .study-body') || {}).textContent || '';
  ok('走完一整轮', answered >= 20 && /正确率/.test(roundTxt), answered + ' 题');
  ok('出现过「看例句，选语法」', x2fSeen > 0, x2fSeen + ' 题');
  ok('例句题没有「这句本身在用」的干扰项', x2fBad === 0, x2fBad ? x2fBad + ' 处' : '干净');
  ok('例句题题干可点词查义', x2fKw > 0, x2fKw + ' 题有可点词');
  ok('题干点词不误选选项', x2fKwBad === 0, x2fKwBad ? x2fKwBad + ' 处异常' : '干净');
  const badItems = qa('#study-wrap .g-wrong-item');
  const wrongCnt = Number((roundTxt.replace(/.*这一轮错了\s*(\d+)\s*条.*/s, '$1')) || 0);
  // 列表最多列 4 条（再多会把「再来一轮」顶出屏幕），统计数仍按全量
  ok('错题列表不超过 4 条且统计一致', badItems.length === Math.min(wrongCnt, 4) && wrongCnt > 0,
    '列出 ' + badItems.length + ' 条 / 统计 ' + wrongCnt + ' 条');
  ok('超出 4 条时给出「还有 N 条」', wrongCnt <= 4 || !!q('.g-wrong-more'),
    (q('.g-wrong-more') || {}).textContent || '无');
  const retestAll = qa('[data-gretestall]');
  ok('错题多于一条才给「一起再练」', retestAll.length === (wrongCnt > 1 ? 1 : 0),
    wrongCnt > 1 ? '按钮在' : '错题 ' + wrongCnt + ' 条，不出按钮');
  if (retestAll.length) {
    retestAll[0].click();
    await wait(420);
    const p2 = (q('#study-wrap .study-top > div:last-child') || {}).textContent || '';
    ok('一起再练只排错的这几条', new RegExp('1\\s*/\\s*' + wrongCnt).test(p2), p2.trim());
  }
  if (q('#study-wrap [data-g="close"]')) q('#study-wrap [data-g="close"]').click();
  await wait(240);

  // ---- 搜索要能搜到「已学过」的条目 ----
  console.log('\n== 搜索已学过的条目 ==');
  await nav('grammar');
  const doneBox = q('#g-list-done');
  ok('折叠区始终渲染（只是收起）', !!doneBox && doneBox.hidden === true,
    doneBox ? doneBox.querySelectorAll('.g-item').length + ' 条已学过' : '没有折叠区');
  q('[data-gfold]').click();
  await wait(140);
  ok('点开折叠能看到已学过的条目', doneBox.hidden === false && doneBox.querySelectorAll('.g-item').length > 0);
  q('[data-gfold]').click();
  await wait(140);
  ok('再点收起', doneBox.hidden === true);

  const doneItem = doneBox.querySelector('.g-item');
  const doneForm = doneItem.querySelector('.g-form').textContent.trim();
  const inp = q('#g-search');
  inp.value = doneForm;
  inp.dispatchEvent(new win.Event('input'));
  await wait(200);
  ok('搜已学过的语法能搜到', doneBox.hidden === false && doneItem.style.display !== 'none', doneForm);
  ok('不会误报「没有匹配的语法」', q('#g-none').hidden === true);
  ok('折叠标题显示匹配数', /匹配\s*\d+/.test((q('#g-fold-txt') || {}).textContent || ''),
    (q('#g-fold-txt') || {}).textContent);

  inp.value = '';
  inp.dispatchEvent(new win.Event('input'));
  await wait(200);
  ok('清空搜索后回到收起状态', doneBox.hidden === true);

  console.log('\nJS 错误：', errs.length ? errs.slice(0, 3) : '无');
  const pass = !errs.length && !bad;
  console.log('RESULT:', pass ? 'PASS' : 'FAIL');
  dom.window.close();
  process.exit(pass ? 0 : 1);
})();
