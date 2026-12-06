// 语法栏目交互回归：筛选、搜索、无匹配提示、详情导航、返回后状态保持、例句音频。
// 用法：node tools/check_grammar.js（需要本地服务跑在 8765）
const { JSDOM, VirtualConsole } = require('jsdom');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const BASE = 'http://127.0.0.1:8765/index.html';

(async () => {
  const errs = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errs.push('jsdomError: ' + (e.message || e)));
  const dom = await JSDOM.fromURL(BASE, {
    runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(win) {
      // 过注册闸门：写一个本机会话（token=local → 不连云端）
      try { win.localStorage.setItem('krlearn.sess', JSON.stringify({ u: 'selftest', token: 'local', created: Date.now() })); } catch (e) {}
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

  const t0 = Date.now();
  while (Date.now() - t0 < 15000) {
    if (/全库\s*\d+\s*词/.test((doc.querySelector('#view') || {}).textContent || '')) break;
    await wait(120);
  }

  const nav = async h => {
    win.location.hash = '#' + h;
    win.dispatchEvent(new win.Event('hashchange'));
    await wait(320);
  };
  const vis = () => [...doc.querySelectorAll('#g-list .g-item')]
    .filter(e => e.style.display !== 'none');
  const forms = arr => arr.map(e => e.querySelector('.g-form').textContent);
  const none = () => { const n = doc.querySelector('#g-none'); return n ? !n.hidden : null; };

  await nav('grammar');
  console.log('列表初始：', vis().length, '条 / 无匹配提示：', none());

  const s = doc.querySelector('#g-search');
  s.value = '想要';
  s.dispatchEvent(new win.Event('input'));
  console.log('搜「想要」：', vis().length, '条 ->', forms(vis()).join(' | '));

  s.value = '고 싶다';
  s.dispatchEvent(new win.Event('input'));
  console.log('搜「고 싶다」：', vis().length, '条 ->', forms(vis()).join(' | '));

  s.value = 'zzzz';
  s.dispatchEvent(new win.Event('input'));
  console.log('搜「zzzz」：', vis().length, '条 / 无匹配提示：', none());

  s.value = '';
  s.dispatchEvent(new win.Event('input'));
  doc.querySelector('[data-gf="中级"]').click();
  await wait(120);
  console.log('筛「中级」：', vis().length, '条 / 胶囊高亮：',
    doc.querySelector('.chip.on').textContent.trim());

  s.value = '即使';
  s.dispatchEvent(new win.Event('input'));
  console.log('中级 + 搜「即使」：', vis().length, '条 ->', forms(vis()).join(' | '));

  // 点第一条进详情
  vis()[0].click();
  await wait(360);
  console.log('详情页标题：', (doc.querySelector('#tb-title') || {}).textContent);
  console.log('  形态：', (doc.querySelector('.g-form-xl') || {}).textContent,
    '/ 接续：', (doc.querySelector('.kv-v') || {}).textContent);
  const boxes = [...doc.querySelectorAll('.g-card .ex-item')];
  console.log('  例句数：', boxes.length, '/ 带音频地址：',
    boxes.filter(b => b.dataset.play).length);
  console.log('  上一条按钮：', doc.querySelector('.g-nav .btn') ?
    doc.querySelector('.g-nav .btn').textContent.trim() : '(无)');

  // ---- 例句音频断言 ----
  let bad = 0;
  const urlsG = boxes.map(b => b.dataset.play || '');
  urlsG.forEach((u, i) => {
    if (!/^audio\/grammar\/ex\/g\d{3}_\d\.mp3$/.test(u)) { bad++; console.log('    ✗ 地址异常：' + JSON.stringify(u)); }
    else if (!fs.existsSync(path.join(ROOT, u))) { bad++; console.log('    ✗ 文件不存在：' + u); }
  });
  if (urlsG.length !== 3) { bad++; console.log('    ✗ 例句音频条数应为 3，实际 ' + urlsG.length); }
  console.log('  地址与文件：', bad ? bad + ' 处异常' : '全部正常');

  // 点整条框（不点喇叭），验证真的走到播放器并高亮
  boxes[0].click();
  await wait(80);
  const au = win.__krAudio ? win.__krAudio() : null;
  console.log('  点框后：src =', au && au.src, '/ 高亮块 =', au && au.playing);
  if (!au || !/_1\.mp3$/.test(au.src || '')) { bad++; console.log('    ✗ 点框没有触发第一条音频'); }
  if (!au || au.playing !== 1) { bad++; console.log('    ✗ 高亮块数量应为 1'); }

  console.log('  → 音频断言：', bad ? ('FAIL（' + bad + ' 项）') : 'PASS');

  // ---- 例句点词断言 ----
  // 例句必须被切成可点的 .kw；切完拼回去要和原句一字不差；点开要有释义和详情入口
  let kwBad = 0;
  // 上一步点框播放留下的高亮还没散掉，先等它结束再验证「点词不误触朗读」
  if (au) { try { au.pause && au.pause(); } catch (e) {} }
  await wait(420);
  const playingBefore = (win.__krAudio ? win.__krAudio() : {}).playing;
  const kws = [...doc.querySelectorAll('.g-card .ex-ko .kw')];
  console.log('  可点词数：', kws.length);
  if (kws.length < 3) { kwBad++; console.log('    ✗ 可点词太少，切词可能没生效'); }

  // 拼回去必须和原句一致（不能吞字、丢标点）
  const grammarJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/grammar.json'), 'utf8'));
  const curId = (doc.querySelector('[data-gdone]') || {}).dataset;
  const curG = curId ? grammarJson.find(g => g.id === curId.gdone) : null;
  if (curG) {
    [...doc.querySelectorAll('.g-card .ex-ko')].forEach((ko, i) => {
      const src = curG.ex[i] && curG.ex[i].kr;
      if (src && ko.textContent !== src) {
        kwBad++;
        console.log('    ✗ 第 ' + (i + 1) + ' 句切词后不一致：'
          + JSON.stringify(ko.textContent) + ' ≠ ' + JSON.stringify(src));
      }
    });
  }

  const pop = doc.querySelector('#kwpop');
  const words = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/words.json'), 'utf8'));
  const lex = win.__krLex ? win.__krLex() : { loaded: false };
  console.log('  切词表：' + (lex.loaded ? '已加载 ' + lex.forms + ' 形态 / ' + lex.lemmas + ' 原形' : '未加载 ✗'));
  if (!lex.loaded) { kwBad++; console.log('    ✗ grammar_lex.json 没加载'); }
  const pick = kws.find(k => words.some(w => w.korean === k.dataset.kw));
  if (!pick) { kwBad++; console.log('    ✗ 找不到能对上词库的词，无法验证浮层'); }
  else {
    pick.click();
    await wait(140);
    const open = pop && !pop.hidden;
    const zh = open ? ((pop.querySelector('.kwp-zh') || {}).textContent || '') : '';
    console.log('  点词「' + pick.textContent + '」→ 原形 ' + pick.dataset.kw
      + ' / 浮层 ' + (open ? '已弹出' : '未弹出') + ' / 释义：' + (zh || '(空)'));
    if (!open) { kwBad++; console.log('    ✗ 词卡没有弹出'); }
    else if (!zh.trim()) { kwBad++; console.log('    ✗ 词卡没有中文释义'); }
    else if (!pop.querySelector('[data-entry]')) { kwBad++; console.log('    ✗ 词卡缺「详情」入口'); }
    else {
      // 点词不能误触整句朗读：只比较点击前后的高亮数，不用绝对值
      const au2 = win.__krAudio ? win.__krAudio() : null;
      const playingAfter = au2 ? au2.playing : 0;
      console.log('    （点词是否误触朗读：高亮 ' + playingBefore + ' → ' + playingAfter
        + (playingAfter > playingBefore ? ' ✗' : ' ✓') + '）');
      if (playingAfter > playingBefore) { kwBad++; console.log('    ✗ 点词触发了整句播放'); }
    }
    doc.body.click();
    await wait(80);
    if (pop && !pop.hidden) { kwBad++; console.log('    ✗ 点空白处词卡没关闭'); }
  }
  console.log('  → 点词断言：', kwBad ? ('FAIL（' + kwBad + ' 项）') : 'PASS');

  // ---- 别混 / 易错点里的语法跳转 ----
  let linkBad = 0;
  await nav('grammar/g001');          // -고 싶다，「别混」里点名了 -(으)ㄹ래요
  const fromForm = (doc.querySelector('.g-form-xl') || {}).textContent;
  const glinks = [...doc.querySelectorAll('.glink')];
  console.log('  可点语法：' + (glinks.map(x => x.textContent).join(' / ') || '(无)'));
  if (!glinks.length) { linkBad++; console.log('    ✗ 「别混」里提到的语法没被识别'); }
  else {
    const goId = glinks[0].dataset.go;
    const txt = glinks[0].textContent;
    glinks[0].click();
    await wait(380);
    const nowForm = (doc.querySelector('.g-form-xl') || {}).textContent;
    console.log('  点「' + txt + '」→ ' + nowForm + '（' + win.location.hash + '）');
    if (win.location.hash !== '#' + goId) { linkBad++; console.log('    ✗ 没有跳到 ' + goId); }
    // 跳过去以后，页头应该是那条语法自己的写法（而不是还停在原页面）
    if (!nowForm || nowForm === fromForm) { linkBad++; console.log('    ✗ 目标页没换内容'); }

    // 跳过去以后按返回，应该回到原来那条，而不是直接退出到列表
    doc.querySelector('#btn-back').click();
    await wait(360);
    const backForm = (doc.querySelector('.g-form-xl') || {}).textContent;
    console.log('  按返回：' + backForm + '（' + win.location.hash + '）');
    if (backForm !== fromForm) { linkBad++; console.log('    ✗ 返回没回到原条目'); }
  }
  // 不能链自己
  await nav('grammar/g001');
  const selfLink = [...doc.querySelectorAll('.glink')].some(x => x.dataset.go === 'grammar/g001');
  console.log('  自己链自己：' + (selfLink ? '有 ✗' : '无 ✓'));
  if (selfLink) { linkBad++; }
  console.log('  → 语法跳转断言：', linkBad ? ('FAIL（' + linkBad + ' 项）') : 'PASS');

  // ---- 已学会断言 ----
  let doneBad = 0;
  const totalBefore = vis().length;

  // 先回到列表再进详情，避免沿用上面的筛选态
  await nav('grammar/g060');
  const learnBtn = doc.querySelector('[data-gdone]');
  if (!learnBtn) { doneBad++; console.log('    ✗ 详情页没有「标记为已学会」按钮'); }
  else {
    const gid = learnBtn.dataset.gdone;
    learnBtn.click();
    await wait(220);
    const btn2 = doc.querySelector('[data-gdone]');
    let stored = {};
    try { stored = JSON.parse(win.localStorage.getItem('krlearn.v1') || '{}').grammarDone || {}; } catch (e) {}
    console.log('  标记已学会：按钮变「' + (btn2 ? btn2.textContent.trim() : '?')
      + '」/ 存档 ' + (stored[gid] ? '已写入' : '未写入'));
    if (!btn2 || !/已学会/.test(btn2.textContent)) { doneBad++; console.log('    ✗ 按钮状态没切换'); }
    if (!stored[gid]) { doneBad++; console.log('    ✗ grammarDone 没落盘'); }

    // 回列表：该条应从主列表消失，折叠区出现
    doc.querySelector('#btn-back').click();
    await wait(340);
    const s2 = doc.querySelector('#g-search');
    if (s2) { s2.value = ''; s2.dispatchEvent(new win.Event('input')); }
    const chipAll = doc.querySelector('[data-gf="全部"]');
    if (chipAll) chipAll.click();
    await wait(140);
    const fold = doc.querySelector('.g-fold-btn');
    const inMain = [...doc.querySelectorAll('#g-list .g-item')]
      .some(it => it.dataset.go === 'grammar/' + gid);
    console.log('  返回列表：主列表 ' + vis().length + ' 条（之前 ' + totalBefore + '）'
      + ' / 仍在主列表 ' + inMain
      + ' / 折叠区「' + (fold ? fold.textContent.replace(/\s+/g, ' ').trim() : '(无)') + '」');
    if (inMain) { doneBad++; console.log('    ✗ 已学会的条目还留在主列表'); }
    if (!fold) { doneBad++; console.log('    ✗ 没有出现「已学会」折叠区'); }

    if (fold) {
      fold.click();
      await wait(220);
      const doneItems = [...doc.querySelectorAll('.g-list-done .g-item')];
      const found = doneItems.some(it => it.dataset.go === 'grammar/' + gid);
      console.log('  展开折叠区：' + doneItems.length + ' 条 / 含该条 ' + found);
      if (!found) { doneBad++; console.log('    ✗ 展开后找不到已学会条目'); }
    }

    // 「未学」筛选不能包含它
    const chipUndone = doc.querySelector('[data-gf="未学"]');
    if (chipUndone) {
      chipUndone.click();
      await wait(140);
      const still = [...doc.querySelectorAll('#g-list .g-item')]
        .filter(e => e.style.display !== 'none')
        .some(it => it.dataset.go === 'grammar/' + gid);
      console.log('  筛「未学」：可见 ' + vis().length + ' 条 / 含已学会 ' + still);
      if (still) { doneBad++; console.log('    ✗ 「未学」筛选没排除已学会条目'); }
    }

    // 收尾：取消标记，留干净存档
    await nav('grammar/' + gid);
    const b3 = doc.querySelector('[data-gdone]');
    if (b3) { b3.click(); await wait(160); }
  }
  console.log('  → 已学会断言：', doneBad ? ('FAIL（' + doneBad + ' 项）') : 'PASS');

  // ---- 例句里「这条语法」要高亮 ----
  // 用户要的是句子里的语法部分上色，不是给栏目/入口换个颜色。
  let hlBad = 0;
  await nav('grammar/g001');          // -고 싶다
  const hlBoxes = [...doc.querySelectorAll('.g-card .ex-ko')];
  const hlWords = [...doc.querySelectorAll('.g-card .ex-ko .g-hl')];
  const hlTexts = hlWords.map(x => x.textContent);
  console.log('  g001 例句高亮：' + hlWords.length + ' 处 -> ' + (hlTexts.join(' / ') || '(无)'));
  if (!hlWords.length) { hlBad++; console.log('    ✗ 例句里没有高亮'); }
  const hlPer = hlBoxes.map(b => [...b.querySelectorAll('.g-hl')].map(x => x.textContent).join(''));
  console.log('  每句标出的片段：' + (hlPer.join(' | ') || '(无)'));
  if (!hlPer.length || hlPer.some(t => !/싶/.test(t))) {
    hlBad++; console.log('    ✗ 高亮没落在「…고 싶어요」上：' + hlPer.join(' | '));
  }
  const perEx = hlBoxes.map(b => b.querySelectorAll('.g-hl').length);
  console.log('  每句高亮段数：' + perEx.join(','));
  if (perEx.some(n => n === 0)) { hlBad++; console.log('    ✗ 有例句没标到'); }
  // 整句都高亮 = 没标。只数「词」那一层，空格那些 raw 段不算
  if (hlBoxes.some(b => {
    const kws = b.querySelectorAll('.kw').length;
    return kws > 0 && kws === b.querySelectorAll('.kw.g-hl').length;
  })) {
    hlBad++; console.log('    ✗ 整句都被标了，等于没标');
  }
  // 高亮里的词块还得能点（raw 段本来就不是词，不查）
  if ([...doc.querySelectorAll('.g-card .ex-ko .kw.g-hl')].some(x => !x.dataset.kw)) {
    hlBad++; console.log('    ✗ 高亮块丢了 data-kw');
  }

  // 换一条语法，高亮位置要跟着变
  await nav('grammar/g100');          // -건만
  const hl2 = [...doc.querySelectorAll('.g-card .ex-ko .g-hl')].map(x => x.textContent);
  console.log('  g100 例句高亮：' + (hl2.join(' / ') || '(无)'));
  if (!hl2.length) { hlBad++; console.log('    ✗ 换一条语法就没有高亮了'); }
  else if (hl2.join('') === hlTexts.join('')) { hlBad++; console.log('    ✗ 高亮没跟着语法走'); }
  console.log('  → 例句语法高亮断言：', hlBad ? ('FAIL（' + hlBad + ' 项）') : 'PASS');

  // 全量覆盖：每条语法的每条例句都得标得出「这条语法在哪」
  // 数据里有 hi 就直接用；没有就靠 form 反推。两者都没有 = 这条语法永远没颜色。
  const cov = win.__krHl ? (() => {
    const all = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'grammar.json'), 'utf8'));
    let total = 0, hit = 0;
    const miss = [];
    all.forEach(g => (g.ex || []).forEach(e => {
      total++;
      if (win.__krHl(g.form, e.kr, e.hi)) hit++;
      else miss.push(g.id + ' ' + g.form + ' | ' + e.kr);
    }));
    return { total, hit, miss };
  })() : { total: 0, hit: 0, miss: [] };
  console.log('  全量覆盖率：' + cov.hit + ' / ' + cov.total + ' 句'
    + (cov.total ? '（' + Math.round(cov.hit / cov.total * 100) + '%）' : ''));
  if (cov.total && cov.hit < cov.total) {
    hlBad++;
    console.log('    ✗ 有 ' + (cov.total - cov.hit) + ' 句标不到：');
    cov.miss.slice(0, 8).forEach(x => console.log('      ' + x));
  }

  console.log('\nJS 错误：', errs.length ? errs.slice(0, 3) : '无');
  const ok = !errs.length && !bad && !kwBad && !doneBad && !linkBad && !hlBad;
  console.log('RESULT:', ok ? 'PASS' : 'FAIL');
  dom.window.close();
  process.exit(ok ? 0 : 1);
})();
