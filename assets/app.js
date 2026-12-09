/* 한글·学 —— 识别型韩语学习应用
 * 零构建：原生 JS + ts-fsrs(UMD) + 预生成 TTS 音频
 */
(function () {
'use strict';

/* ==================== 常量 ==================== */
/* 存档键。就这一把：进度只存在这台设备的浏览器里，没有账号、没有分仓。
   曾经按账号存过（krlearn.v1.<用户名>），boot() 里会把最新的那份搬回来。 */
let SKEY = 'krlearn.v1';
const R = FSRS.Rating, ST = FSRS.State;
const F = FSRS.fsrs(FSRS.generatorParameters({
  enable_fuzz: false, enable_short_term: false, request_retention: 0.9, maximum_interval: 365
}));

const ICON = {
  spk: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M15.5 8.5a5 5 0 010 7"/></svg>',
  chev: '<svg class="chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>',
  search: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
  close: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>',
  heart: '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.8 5.1a5.4 5.4 0 00-7.7 0L12 6.2l-1.1-1.1a5.4 5.4 0 10-7.7 7.7l1.1 1.1L12 21.5l7.7-7.6 1.1-1.1a5.4 5.4 0 000-7.7z"/></svg>',
};

/* ==================== 工具 ==================== */
const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const shuffle = a => { const x = a.slice(); for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1));[x[i], x[j]] = [x[j], x[i]]; } return x; };
const pick = a => a[Math.floor(Math.random() * a.length)];
const pad2 = n => String(n).padStart(2, '0');
const todayStr = () => { const d = new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); };
const dayStr = (dt) => { const d = new Date(dt); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); };

let toastT;
function toast(msg) {
  const el = $('#toast'); el.textContent = msg; el.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), 1800);
}

/* ==================== 存储 ==================== */
const DEFAULTS = {
  settings: {
    deck: 'yonsei1', theme: 'auto', accent: 'jade', newPerDay: 20, mode: 'classic',
    roman: true, showZh: true,
    /* 翻面就念一遍单词 —— 这是个韩语背词应用，听发音是核心动作，
       默认关着的话，翻完一片安静，用户只会以为朗读坏了（报过）。
       连读例句仍然默认关：每张卡三句话连着念，太吵。 */
    autoWord: true,
    autoSent: false, ttsFallback: true,
  },
  progress: {}, log: {}, notes: {}, sentStar: {}, customDecks: [],
  // 语法「已学会」：{ gid: 时间戳 }。学过的默认从列表里折叠起来，避免每次重头翻。
  grammarDone: {},
  // 语法的抽认卡进度：{ gid: 与单词同结构的 FSRS 卡片 }。
  // 和 grammarDone 分开：grammarDone 是「我认了，别再烦我」的人工标记，
  // gprog 是背诵模式自己算出来的复习排期。两者任一成立都算「学过」。
  gprog: {},
  // 每天「具体学了哪些」：{ '2026-12-06': { n: ['w0342','g012'], r: ['w0007'] } }
  // DB.log 只记数量（画柱状图用），这里记 id —— 才能按天回看、单独再练。
  // 单词 id 以 w 开头、语法以 g 开头，同一个数组里靠前缀分。
  hist: {},
  // 断点续学：{ day, g, kind, level, ids: [...], i }。这一轮没走完就关页面时留着，
  // 下次进来给一张「接着来」，而不是重新排一遍队列。
  sess: null,
  meta: { updatedAt: 0 }        // 云同步用：谁的时间戳新谁说了算
};
let DB = JSON.parse(JSON.stringify(DEFAULTS));

function load() {
  try {
    const raw = localStorage.getItem(SKEY);
    if (raw) {
      const o = JSON.parse(raw);
      DB = Object.assign({}, DEFAULTS, o);
      DB.settings = Object.assign({}, DEFAULTS.settings, o.settings || {});
      DB.meta = Object.assign({}, DEFAULTS.meta, o.meta || {});
      ['progress', 'log', 'notes', 'sentStar', 'grammarDone', 'gprog', 'hist'].forEach(k => { DB[k] = o[k] || {}; });
      DB.customDecks = o.customDecks || [];
      /* 「自动读单词」以前默认是关的，老存档里都写死了 false，光改默认值救不到他们 ——
         翻面后照样一片安静。这里补一次：没见过这个标记就把开关打开。
         但如果用户自己动过那个开关（meta.autoTouched），就别再替他改主意。 */
      if (!DB.meta.autoV) {
        DB.meta.autoV = 1;
        if (!DB.meta.autoTouched && DB.settings.autoWord === false) DB.settings.autoWord = true;
        save();
      }
    }
  } catch (e) { console.warn('load failed', e); }
}
/* 存档写成功了吗？——写进去立刻读回来比一比。
   iOS 隐私模式、站点数据被禁、磁盘配额满的时候，setItem 会「静默成功但读不到」，
   表现出来就是「每次刷新都从头再来」。这种情况必须当场喊出来，不能假装一切正常。 */
let STORE_OK = true;
let storeWarned = false;
let lastSavedRaw = '';

function storeSelfTest() {
  try {
    const k = SKEY + '.probe';
    localStorage.setItem(k, '1');
    STORE_OK = localStorage.getItem(k) === '1';
    localStorage.removeItem(k);
  } catch (e) { STORE_OK = false; }
  return STORE_OK;
}

function save() {
  try {
    DB.meta = DB.meta || { updatedAt: 0 };
    DB.meta.updatedAt = Date.now();
    const raw = JSON.stringify(DB);
    localStorage.setItem(SKEY, raw);
    // 只比长度：整串比一遍太慢，而「写进去被清掉」通常连长度都对不上
    if ((localStorage.getItem(SKEY) || '').length !== raw.length) throw new Error('readback');
    lastSavedRaw = raw;
    STORE_OK = true;
  } catch (e) {
    STORE_OK = false;
    if (!storeWarned) {
      storeWarned = true;
      toast('进度没能保存 · 浏览器不允许写本机存储');
    }
  }
}

/* 同一个网址开了两个标签页时，后保存的那个会被前一个的旧内存覆盖 ——
   典型症状就是「刚背的又没了、刷新回到同一批」。别人保存了就跟着重新读一遍。 */
function watchOtherTabs() {
  window.addEventListener('storage', e => {
    if (!e || e.key !== SKEY || !e.newValue || e.newValue === lastSavedRaw) return;
    load();
    if (!(typeof Ses !== 'undefined' && Ses.on) && !(typeof GSes !== 'undefined' && GSes.on)) render();
  });
}

/* ---------- 存档备份与迁移 ----------
   进度只存在这一个浏览器的 localStorage 里，所以它比想象中脆：
   换手机、换浏览器、换个网址打开（本地 127.0.0.1 / github.io / file://）都是另一份空存档。
   两条退路：每次启动留一份上一版副本；导出的 JSON 能合并回来。 */
const BKEY = SKEY + '.bak';

function backupArchive() {
  try {
    const cur = localStorage.getItem(SKEY);
    if (!cur) return;                               // 主存档已经没了，别拿空值覆盖旧副本
    if (localStorage.getItem(BKEY) === cur) return; // 内容没变就不重复写
    localStorage.setItem(BKEY, cur);
  } catch (e) {}
}

/* 主存档是空的、但上一版副本还在 —— 直接捞回来。
   以前只写副本、从不读它：浏览器清一次站点数据（或写满了静默失败），
   进度就真没了，而一份完好的副本就躺在旁边没人用。
   注意：清空进度时必须把副本一起删掉，否则下次启动会「复活」被删的数据。 */
function recoverFromBak() {
  try {
    const bak = localStorage.getItem(BKEY);
    if (!bak) return false;
    const cur = localStorage.getItem(SKEY);
    if (cur) {
      let o = null;
      try { o = JSON.parse(cur); } catch (e) { o = null; }
      const n = o ? Object.keys(o.progress || {}).length : 0;
      if (n > 0) return false;        // 主存档里有进度，不用动
    }
    const b = JSON.parse(bak);
    if (!b || !Object.keys(b.progress || {}).length) return false;
    localStorage.setItem(SKEY, bak);
    return true;
  } catch (e) { return false; }
}

/* 合并两份进度表：同一条留「学得更靠后」的那份，其余原样并进来。
   整份覆盖会把本机刚学的抹掉，而备份常常是几天前从另一台设备导出的。 */
function mergeProg(a, b) {
  const out = Object.assign({}, a || {});
  Object.keys(b || {}).forEach(k => {
    const x = out[k], y = b[k];
    if (!y) return;
    if (!x) { out[k] = y; return; }
    const lx = x.last_review || 0, ly = y.last_review || 0;
    if (ly > lx || (ly === lx && (y.reps || 0) > (x.reps || 0))) out[k] = y;
  });
  return out;
}

/* 把一份备份并进本机。返回补回来的词数。 */
function applyRestore(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('不是有效的备份文件');
  if (!obj.progress && !obj.gprog && !obj.grammarDone) throw new Error('这份文件里没有学习进度');
  const before = learnedCount();
  // 备份里的 word id 可能来自旧词库，先按韩文原词对齐到当前词条
  const byKo = {};
  DATA.words.forEach(w => { if (!byKo[w.korean]) byKo[w.korean] = w.id; });
  const rem = {};
  Object.keys(obj.progress || {}).forEach(id => {
    const p = obj.progress[id];
    if (!p) return;
    rem[(p.ko && byKo[p.ko]) || id] = p;
  });
  DB.progress = mergeProg(DB.progress, rem);
  DB.gprog = mergeProg(DB.gprog, obj.gprog);
  DB.grammarDone = Object.assign({}, obj.grammarDone || {}, DB.grammarDone || {});
  // 学习记录按天并集，同一天同一个 id 只留一份
  const rh = obj.hist || {};
  Object.keys(rh).forEach(d => {
    const cur = DB.hist[d] = DB.hist[d] || { n: [], r: [] };
    ['n', 'r', 'w'].forEach(k => {
      cur[k] = cur[k] || [];
      (rh[d][k] || []).forEach(id => { if (cur[k].indexOf(id) < 0) cur[k].push(id); });
    });
  });
  DB.notes = Object.assign({}, obj.notes || {}, DB.notes || {});
  DB.sentStar = Object.assign({}, obj.sentStar || {}, DB.sentStar || {});
  const rl = obj.log || {};
  Object.keys(rl).forEach(d => {
    const cur = DB.log[d] || { new: 0, review: 0 };
    DB.log[d] = {
      new: Math.max(cur.new || 0, rl[d].new || 0),
      review: Math.max(cur.review || 0, rl[d].review || 0)
    };
  });
  save(); render();
  return learnedCount() - before;
}

function closeSheet() { const s = $('#sheet'); if (s) s.remove(); }

function openRestoreSheet() {
  closeSheet();
  const el = document.createElement('div');
  el.id = 'sheet';
  el.innerHTML = `
  <div class="sh-mask" data-sh="close"></div>
  <div class="sh-card">
    <div class="sh-h"><b>恢复学习进度</b><button class="tb-btn" data-sh="close" aria-label="关闭">${ICON.close}</button></div>
    <div class="sh-sub">把之前「导出学习进度」得到的 JSON 粘贴进来，或者选文件。<b>本机已有的进度不会被覆盖</b>，只补上缺的部分。</div>
    <textarea id="sh-ta" class="sh-ta" spellcheck="false" placeholder="在这里粘贴备份内容"></textarea>
    <div class="sh-row">
      <button class="btn btn-ghost" data-sh="file">选择文件</button>
      <button class="btn btn-primary" data-sh="apply">恢复</button>
    </div>
    <input type="file" id="sh-file" accept=".json,application/json" style="display:none">
    <div class="sh-tip">进度只存在这台设备的这个浏览器里。换手机、换浏览器，或者换成另一个网址打开（本地地址和 github.io 算两个地方），都会从零开始 —— 只能靠这里搬过去。</div>
  </div>`;
  document.body.appendChild(el);
  const ta = $('#sh-ta');
  el.addEventListener('click', e => {
    const t = e.target && e.target.closest ? e.target.closest('[data-sh]') : null;
    if (!t) return;
    const k = t.dataset.sh;
    if (k === 'close') { closeSheet(); return; }
    if (k === 'file') { const fi = $('#sh-file'); if (fi) fi.click(); return; }
    if (k === 'apply') {
      const txt = (ta.value || '').trim();
      if (!txt) { toast('先粘贴备份内容'); return; }
      let obj;
      try { obj = JSON.parse(txt); } catch (err) { toast('这段内容不是有效的 JSON'); return; }
      try {
        const add = applyRestore(obj);
        closeSheet();
        toast(add > 0 ? ('已补回 ' + add + ' 个词的进度') : '已合并，本机没有缺的进度');
      } catch (err) { toast(err.message || '恢复失败'); }
    }
  });
  const fi = $('#sh-file');
  if (fi) fi.onchange = () => {
    const f = fi.files && fi.files[0]; if (!f) return;
    const r = new FileReader();
    r.onload = () => { ta.value = String(r.result || ''); toast('已读入，点「恢复」生效'); };
    r.onerror = () => toast('读取失败');
    r.readAsText(f);
  };
  setTimeout(() => { try { ta.focus(); } catch (e) {} }, 120);
}

/* 存档体检：把「进度存在哪儿、存了多少、副本还在不在」一次摊开。
   用户说「学了单词一刷新就没了」时，九成不是存档写坏了，而是换了地址 ——
   127.0.0.1 / localhost / 8766 端口 / 手机上用局域网 IP，每一个都是独立的一份存档。
   光说「会丢」没用，得让他自己看见当前是哪个地址、里面有多少条。 */
function openArchiveSheet() {
  closeSheet();
  const stat = k => {
    try {
      const raw = localStorage.getItem(k);
      if (!raw) return { n: 0, g: 0, size: 0, at: 0 };
      const o = JSON.parse(raw);
      return {
        n: Object.keys(o.progress || {}).length,
        g: Object.keys(o.grammarDone || {}).length,
        size: raw.length,
        at: (o.meta && o.meta.updatedAt) || 0,
      };
    } catch (e) { return { n: 0, g: 0, size: 0, at: 0 }; }
  };
  const main = stat(SKEY), bak = stat(BKEY);
  const kb = n => (n > 1024 ? (n / 1024).toFixed(1) + ' KB' : n + ' B');
  const when = t => {
    if (!t) return '—';
    const d = new Date(t);
    return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  };
  const host = location.host || '';
  const isLocalhost = /^localhost/i.test(host);
  const el = document.createElement('div');
  el.id = 'sheet';
  el.innerHTML = `
  <div class="sh-mask" data-ar="close"></div>
  <div class="sh-card">
    <div class="sh-h"><b>存档体检</b><button class="tb-btn" data-ar="close" aria-label="关闭">${ICON.close}</button></div>
    <div class="sh-sub">进度只存在「这一个网址 + 这一个浏览器」下面。下面这行就是当前的存档位置。</div>
    <div class="ar-kv"><span>存档位置</span><b>${esc(location.origin)}</b></div>
    <div class="ar-kv"><span>正式存档</span><b>${main.n} 词 · 语法 ${main.g} 条 · ${kb(main.size)}</b></div>
    <div class="ar-kv"><span>本机副本</span><b>${bak.n} 词 · ${kb(bak.size)}</b></div>
    <div class="ar-kv"><span>最后保存</span><b>${esc(when(main.at))}</b></div>
    <div class="ar-kv"><span>能否写入</span><b style="color:${STORE_OK ? 'var(--ok)' : 'var(--warn)'}">${STORE_OK ? '可以' : '被浏览器拦住了'}</b></div>
    ${isLocalhost ? `<div class="ar-warn">你现在用的是 <b>localhost</b>。它和 <b>127.0.0.1</b> 在浏览器眼里是两个不同的网站，各存各的进度 —— 换一个打开就会看到「进度没了」。固定用「启动.bat」打开的那个地址。</div>` : ''}
    ${bak.n > main.n ? `<div class="ar-warn">副本里的进度比正式存档多 ${bak.n - main.n} 个词。浏览器可能清过正式存档。</div>
      <div class="sh-row"><button class="btn btn-primary" data-ar="usebak">用副本恢复（${bak.n} 个词）</button></div>` : ''}
    <div class="sh-tip">换手机、换浏览器、换端口（8765 → 8766）、换地址（本地 / github.io），都是另一份空存档。要搬过去用「设置 → 导出学习进度」。</div>
  </div>`;
  document.body.appendChild(el);
  el.addEventListener('click', e => {
    const t = e.target && e.target.closest ? e.target.closest('[data-ar]') : null;
    if (!t) return;
    const k = t.dataset.ar;
    if (k === 'close') { closeSheet(); return; }
    if (k === 'usebak') {
      try {
        const raw = localStorage.getItem(BKEY);
        if (!raw) { toast('没有可用的副本'); return; }
        localStorage.setItem(SKEY, raw);
        load(); closeSheet(); render();
        toast('已从副本恢复 ' + learnedCount() + ' 个词');
      } catch (err) { toast('恢复失败'); }
    }
  });
}

/* 设置页那两行的文案：让「记忆到底存到哪了」看得见 */
function persistLine() {
  const t = DB.meta && DB.meta.updatedAt;
  const g = grammarAll().filter(x => gSeen(x)).length;
  const head = '已学 ' + learnedCount() + ' 词 · 语法 ' + g + ' 条';
  // 全新存档还没存过，别写成「最后保存 —」，那看着像坏了
  if (!t) return head + ' · 还没开始学';
  const d = new Date(t);
  const when = (d.getMonth() + 1) + '/' + d.getDate() + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  return head + ' · 最后保存 ' + when;
}
function persistSize() {
  try {
    const raw = localStorage.getItem(SKEY);
    if (!raw) return '空';
    const n = new Blob([raw]).size;
    return n > 1024 ? (n / 1024).toFixed(1) + ' KB' : n + ' B';
  } catch (e) { return ''; }
}

/* 进度迁移
   词库从 774 扩到 5926 时 word id 整体重排过。progress 是按 id 存的，
   不搬就会把「背过 5 遍的词」记到另一个词头上。策略：
   1) 每条进度都存 ko（韩文原词），以后无论 id 怎么变都能按词回查；
   2) 老存档没有 ko，就用 legacy.json（旧 id → 韩文）补。 */
function migrateIds() {
  const lm = DATA.legacy || {};
  const byKo = {};
  DATA.words.forEach(w => { if (!byKo[w.korean]) byKo[w.korean] = w.id; });
  const out = {};
  let moved = 0;
  Object.keys(DB.progress).forEach(id => {
    const p = DB.progress[id];
    const ko = p.ko || lm[id];
    if (!ko) { out[id] = p; return; }        // 自建词或查不到，原样留着
    const nid = byKo[ko] || id;
    if (nid !== id) moved++;
    out[nid] = Object.assign({}, p, { ko });
  });
  DB.progress = out;
  if (moved) { save(); console.info('[迁移] 校正 ' + moved + ' 条进度到新词条'); }
}

/* 词库总览：首页用。只看当前词本容易误判成「就这一百来个词」 */
function libStats() {
  return {
    // 口径跟词本一致：一个韩文原形算一个词，不然首页写 5926、切到词本却只有 641，
    // 两个数对不上，看着像哪里算错了。
    all: dedupeByKo(DATA.words).length,
    ex: DATA.words.reduce((a, w) => a + (w.examples || []).length, 0),
    decks: allDecks().length,
  };
}

/* ==================== 数据 ==================== */
const DATA = { letters: null, words: [], decks: [], conj: {}, wordMap: {} };

function allDecks() { return [...DATA.decks, ...DB.customDecks]; }
function curDeck() { return allDecks().find(d => d.id === DB.settings.deck) || allDecks()[0]; }

/* 词本里的「一个词」= 一个韩文原形，不是一个 id。
   词库里同形不同义被拆成了多条：그 既是「那个」也是「他」，이 有四个义项，
   国语院 A 级 709 条里有 61 组这样的。按 id 判断「背过没背过」，
   就会出现「这个词明明背过了，下一轮又冒出来」—— 用户的原话是「有毒一样反复出现」。
   所以这里按韩文原形去重，一个词形只算一个词。
   已经有进度的那条优先留下，免得用户背过的那条被剔掉、换个 id 重新来一遍。 */
function dedupeByKo(list) {
  const byKo = new Map();
  list.forEach(w => {
    if (!w) return;
    const cur = byKo.get(w.korean);
    if (!cur) { byKo.set(w.korean, w); return; }
    const pc = DB.progress[cur.id], pw = DB.progress[w.id];
    const learnedCur = pc && pc.state !== ST.New;
    const learnedNew = pw && pw.state !== ST.New;
    if (!learnedCur && learnedNew) byKo.set(w.korean, w);
  });
  return Array.from(byKo.values());
}
function deckWords() {
  const d = curDeck(); if (!d) return [];
  return dedupeByKo((d.words || []).map(id => DATA.wordMap[id]).filter(Boolean));
}
/* 某个词本按词形去重后有多少个词（首页分母、词本页数字都用它） */
function deckSize(d) {
  if (!d) return 0;
  return dedupeByKo((d.words || []).map(id => DATA.wordMap[id]).filter(Boolean)).length;
}
/* 同形词：同一个韩文写法、不同 id 的其它条目。
   词库里 그 既是「那个」也是「他」，이 有四个义项。背的时候只给一条，
   用户会以为「这个词刚才不是背过吗」。卡片上把它标出来，
   看到「同形 3 义」就知道是同一个写法的另一个意思，不是重复出题。 */
let KO_INDEX = null;
function koIndex() {
  if (KO_INDEX) return KO_INDEX;
  const m = new Map();
  (DATA.words || []).forEach(w => {
    const a = m.get(w.korean);
    if (a) a.push(w); else m.set(w.korean, [w]);
  });
  KO_INDEX = m;
  return m;
}
function homographs(w) {
  if (!w) return [];
  return (koIndex().get(w.korean) || []).filter(x => x.id !== w.id);
}
/* 正面只放一个极小的「同形 N 义」角标，别抢字的戏 */
function homoChip(w) {
  const hs = homographs(w);
  if (!hs.length) return '';
  return `<span class="homo-tag">同形 ${hs.length + 1} 义</span>`;
}
/* 背面把其它义项列出来，用同一个暖橙色标 —— 一眼看出「不是重复，是另一个意思」 */
function homoLine(w) {
  const hs = homographs(w);
  if (!hs.length) return '';
  return `<div class="homo-row">
    <span class="homo-tag">同形 ${hs.length + 1} 义</span>
    <span class="homo-mean">还有：${hs.map(x => esc(x.chinese)).join(' / ')}</span>
  </div>`;
}

function word(id) { return DATA.wordMap[id]; }

/* ==================== SRS ==================== */
function emptyProg() {
  const c = FSRS.createEmptyCard(new Date());
  return {
    due: c.due.getTime(), stability: c.stability, difficulty: c.difficulty,
    elapsed_days: 0, scheduled_days: 0, reps: 0, lapses: 0, state: c.state,
    last_review: null, mastered: false, starred: false, wrong: 0
  };
}
function progOf(id) { return DB.progress[id] || null; }

function grade(id, rating) {
  const p = DB.progress[id] || emptyProg();
  const card = {
    due: new Date(p.due), stability: p.stability, difficulty: p.difficulty,
    elapsed_days: p.elapsed_days, scheduled_days: p.scheduled_days,
    reps: p.reps, lapses: p.lapses, state: p.state,
    last_review: p.last_review ? new Date(p.last_review) : undefined
  };
  let rec;
  try { rec = F.repeat(card, new Date())[rating]; }
  catch (e) { console.warn('srs err', e); rec = null; }
  const c = rec ? rec.card : card;
  const np = Object.assign({}, p, {
    due: c.due.getTime(), stability: c.stability, difficulty: c.difficulty,
    elapsed_days: c.elapsed_days, scheduled_days: c.scheduled_days,
    reps: c.reps, lapses: c.lapses, state: c.state,
    last_review: Date.now()
  });
  if (rating === R.Again) np.wrong = (np.wrong || 0) + 1;
  else np.wrong = Math.max(0, (np.wrong || 0) - 1);
  const wRec = DATA.wordMap[id];
  if (wRec) np.ko = wRec.korean;      // 存韩文原词，词库以后再扩也不怕 id 变
  DB.progress[id] = np;
  return np;
}

function dueWords() {
  const now = Date.now();
  return deckWords().filter(w => {
    const p = DB.progress[w.id];
    return p && !p.mastered && p.state !== ST.New && p.due <= now;
  }).sort((a, b) => DB.progress[a.id].due - DB.progress[b.id].due);
}
function freshWords() {
  return deckWords().filter(w => { const p = DB.progress[w.id]; return !p || p.state === ST.New; });
}
function todayLog() { return DB.log[todayStr()] || { new: 0, review: 0 }; }
/* 今天新学了几个「词」。语法也走 bumpLog，会算进 log.new 里，
   但语法不该占今天的新词额度，所以按 hist 里的 w 前缀重新数一遍。
   老存档没有 hist 就退回 log 的计数。 */
function todayNewWords() {
  const t = todayStr();
  const h = DB.hist && DB.hist[t];
  if (!h) return todayLog().new || 0;
  return (h.n || []).filter(id => id.charAt(0) === 'w').length;
}
/* 一轮给多少个新词。
   这个数以前被当成「每天最多学多少」——背满 20 个，主按钮就变成「开始复习」，
   想接着学只能去设置里把数字往上调。用户的原话是「不像老是调那个数字了」。
   现在它只是「这一轮给多少」：想接着背就再点一次，不用动设置。 */
function roundSize() {
  return Math.max(1, Math.min(DB.settings.newPerDay, freshWords().length));
}
function learnedCount() {
  return deckWords().filter(w => { const p = DB.progress[w.id]; return p && p.state !== ST.New; }).length;
}
function masteredCount() {
  return deckWords().filter(w => { const p = DB.progress[w.id]; return p && p.mastered; }).length;
}
/* 生词本 / 错题的个数，首页和统计页原来各写了一遍，口径还不一样：
   首页数的「生词本」是全部词本，统计页数的「错题在册」也是全部词本，
   可点进去的列表（viewList）只列当前词本的词 ——
   换过词本的人会看到「生词本 12」「错题在册 9」，点进去是 0 个：
   数字对不上列表，比数字不显示更让人不信任。
   统一收敛到这两个函数，跟旁边「本词本已学 / 已掌握」同一口径。 */
/* 生词本 = 「我收进来了、还没学」的词。
   - 收藏是个人清单，跟着人走、不跟词本走：在延世 1 里收的词，切到「全库」也得找得到
     （以前只列当前词本的词，换个词本就成了「收藏不见了」）。
   - 学过的就不该再当生词摆着了。但不能让它凭空消失 —— 收进页面底部的折叠区，
     想回看还在。
   「学过」跟 learnedCount 用同一把尺：有进度且 state 不是 New。 */
function starredAll() {
  return Object.keys(DB.progress || {})
    .filter(id => DB.progress[id] && DB.progress[id].starred)
    .map(id => word(id))
    .filter(Boolean);
}
function isWordLearned(w) {
  const p = DB.progress[w.id];
  return !!(p && p.state !== ST.New);
}
/* 首页那个数字 = 待学的个数，跟点进去主列表的条数一致。
   学过的那些在折叠区，标题上也写着「已学过 N」，两个数自己就能对上。 */
function starredCount() {
  return starredAll().filter(w => !isWordLearned(w)).length;
}
function wrongCount() {
  return deckWords().filter(w => DB.progress[w.id] && DB.progress[w.id].wrong > 0).length;
}
function bumpLog(kind, id, miss) {
  const t = todayStr();
  DB.log[t] = DB.log[t] || { new: 0, review: 0 };
  DB.log[t][kind] = (DB.log[t][kind] || 0) + 1;
  // 顺带记下「今天具体学了哪些」：学习记录页要按天回看，光有数量回看不了。
  // miss = 这一题答错了/不认识，单独记一份，方便「只练这天错的」。
  if (id) {
    DB.hist = DB.hist || {};
    const h = DB.hist[t] = DB.hist[t] || { n: [], r: [], w: [] };
    const arr = h[kind === 'new' ? 'n' : 'r'] = h[kind === 'new' ? 'n' : 'r'] || [];
    if (arr.indexOf(id) < 0) arr.push(id);       // 同一天同一个词只记一次
    if (miss) {
      h.w = h.w || [];
      if (h.w.indexOf(id) < 0) h.w.push(id);
    }
  }
  pruneHist();
  save();
}

/* 记录只留最近 120 天：一天最多几百个 id，不留口子会一直涨 */
const HIST_DAYS = 120;
function pruneHist() {
  const keys = Object.keys(DB.hist || {});
  if (keys.length <= HIST_DAYS) return;
  keys.sort();                                    // YYYY-MM-DD 字典序就是时间序
  keys.slice(0, keys.length - HIST_DAYS).forEach(k => { delete DB.hist[k]; });
}
function intervalText(id) {
  const p = DB.progress[id];
  if (!p) return '';
  if (p.mastered) return '已掌握';
  const d = p.due - Date.now();
  if (d <= 0) return '现在到期';
  const day = Math.round(d / 86400000 * 10) / 10;
  if (day < 1) return Math.max(1, Math.round(d / 3600000)) + ' 小时后';
  return Math.round(day) + ' 天后';
}

/* ==================== 音频 ==================== */
const AU = new Audio();
AU.preload = 'auto';
let curSpkBtn = null;
let AQ = [], aqTimer = null;
function aqNext() {
  if (!AQ.length) return;
  const it = AQ.shift();
  playSrc(it.src, it.el || null, it.text || '');
}
function playSeq(items) { audioStop(); AQ = items.slice(); aqNext(); }
function aqStop() { AQ = []; if (aqTimer) { clearTimeout(aqTimer); aqTimer = null; } }

/* ---------- 联网朗读兜底 ----------
 * 正常情况全部走预生成的 mp3（16219 条，零延迟、离线可用、发音统一）。
 * 只有这条音频**真的取不到**时才退到浏览器自带的 speechSynthesis，
 * 典型场景是用户自己导入的词库（那些词没有对应 mp3）。
 * 音色不如 edge-tts 的 SunHi，但总比点了没反应好，而且完全不影响已有音频。
 */
const HAS_TTS = typeof window !== 'undefined' && 'speechSynthesis' in window;
let curSayText = '';          // 当前这条「应该念什么」，mp3 缺失时用它
function koVoice() {
  if (!HAS_TTS) return null;
  const vs = window.speechSynthesis.getVoices() || [];
  // 语音列表首次调用往往是空的、异步才填好；为空时只设 lang，让浏览器自己挑
  return vs.find(v => /^ko[-_]?KR/i.test(v.lang)) || vs.find(v => /^ko\b/i.test(v.lang)) || null;
}
function speechStop() {
  curSayText = '';
  if (!HAS_TTS) return;
  try { window.speechSynthesis.cancel(); } catch (e) {}
}
function speechSay(text, btn) {
  if (!HAS_TTS || !text) return false;
  if (DB.settings && DB.settings.ttsFallback === false) return false;
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'ko-KR';
    const v = koVoice();
    if (v) u.voice = v;
    u.rate = 0.92;               // 跟 edge-tts 那边的 rate=-10% 对齐
    if (curSpkBtn && curSpkBtn !== btn) curSpkBtn.classList.remove('playing');
    if (btn) { btn.classList.add('playing'); curSpkBtn = btn; }
    u.onend = u.onerror = () => {
      if (btn) btn.classList.remove('playing');
      if (curSpkBtn === btn) curSpkBtn = null;
      if (AQ.length) aqTimer = setTimeout(() => { aqTimer = null; aqNext(); }, 300);
    };
    window.speechSynthesis.speak(u);
    return true;
  } catch (e) { return false; }
}

// 硬停：清队列 + 掐断正在响的那一条。mp3 和兜底朗读都得停，
// 只清队列的话当前那条会一直念到结尾（翻页、切页、退出都必须走这个）。
function audioStop() {
  aqStop();
  speechStop();
  try { AU.pause(); AU.currentTime = 0; } catch (e) {}
  if (curSpkBtn) { curSpkBtn.classList.remove('playing'); curSpkBtn = null; }
  document.querySelectorAll('.sent-box.playing').forEach(el => el.classList.remove('playing'));
}
AU.addEventListener('ended', () => {
  if (curSpkBtn) { curSpkBtn.classList.remove('playing'); curSpkBtn = null; }
  if (AQ.length) { aqTimer = setTimeout(() => { aqTimer = null; aqNext(); }, 300); }
});

// 音频根路径。
//   同域部署（音频跟页面在同一域名下）→ 空字符串，走相对路径，和以前完全一样。
//   音频放 Cloudflare R2 / 别的 CDN → 在 index.html 里设 window.KR_AUDIO_BASE。
// 拆 R2 只需要改那一行配置，这里以下全是零改动。
const AUDIO_BASE = (() => {
  let b = String((typeof window !== 'undefined' && window.KR_AUDIO_BASE) || '').trim();
  if (b && !b.endsWith('/')) b += '/';
  return b;
})();
// 用户可能填到站点根 https://x.r2.dev/，也可能填到 audio 目录 https://x.r2.dev/audio/。
// 后者不要再补 audio/，否则会拼成 audio/audio/...。两种填法都给对。
const _aPre = /(^|\/)audio\/$/.test(AUDIO_BASE) ? '' : 'audio/';
const _ap = p => AUDIO_BASE + _aPre + p;

const URLS = {
  word: id => _ap('words/' + id + '.mp3'),
  sent: (id, i) => _ap('sent/' + id + (i ? '_' + i : '') + '.mp3'),
  letter: (t, i) => _ap('letters/' + t + pad2(i) + '.mp3'),
  syl: (l, v) => _ap('syl/s' + pad2(l) + pad2(v) + '.mp3'),
  conj: (id, i) => _ap('conj/' + id + '/' + pad2(i) + '.mp3'),
  gex: (id, i) => _ap('grammar/ex/' + id + '_' + i + '.mp3'),
};
function playSrc(src, btn, text) {
  curSayText = text || (btn && btn.dataset ? (btn.dataset.saytext || '') : '') || '';
  try {
    AU.pause(); AU.currentTime = 0; AU.src = src;
    const p = AU.play();
    if (p && p.catch) p.catch(err => {
      // NotAllowedError = 自动播放被浏览器拦了，不是音频缺失，绝不能拿来念
      if (err && err.name === 'NotAllowedError') return;
      // 音频真的取不到（导入词 / 还没生成）→ 用浏览器朗读顶一下
      if (speechSay(curSayText, btn)) return;
      toast('音频未生成或缺失');
    });
    if (curSpkBtn) curSpkBtn.classList.remove('playing');
    if (btn) { btn.classList.add('playing'); curSpkBtn = btn; }
  } catch (e) { toast('无法播放'); }
}
function spk(src, size, tag, text) {
  const s = size || 30;
  const t = tag || 'button';
  // 放在 <button> 选项里时必须用 span —— button 不能嵌套 button，
  // 浏览器会把内层提出来，变成每个选项下面挂个孤零零的喇叭。
  const role = t === 'span' ? ' role="button"' : '';
  // data-saytext 是「这条该念什么」，只在 mp3 缺失时用；有音频就完全用不到
  const say = text ? ' data-saytext="' + esc(text) + '"' : '';
  return '<' + t + ' class="spk" data-play="' + esc(src) + '"' + role + say +
    ' style="width:' + s + 'px;height:' + s + 'px">' + ICON.spk + '</' + t + '>';
}
// 调试钩子：给验收脚本读播放状态用（只读，不影响任何功能）
window.__krAudio = () => ({ paused: AU.paused, pos: +AU.currentTime.toFixed(2), queue: AQ.length,
                            src: (AU.src || '').split('/').pop(),
                            playing: document.querySelectorAll('.playing').length,
                            tts: HAS_TTS ? window.speechSynthesis.speaking : null,
                            say: curSayText });
// 语法点词用的只读钩子：验收脚本靠它确认切词表加载成功、以及某个词还原成什么
window.__krLex = () => ({
  loaded: !!LEX.map,
  forms: LEX.map ? Object.keys(LEX.map).length : 0,
  lemmas: LEX.lemma ? LEX.lemma.size : 0,
  has: word => lexLookup(word),
});
// 例句语法高亮的只读钩子：验收脚本用它确认「这条语法在这句里标到了哪几个字」
window.__krHl = (form, sent, hi) => {
  if (hi) {
    const at = sent.lastIndexOf(hi);
    if (at >= 0) return hi;
  }
  const s = gMarkCharSpan(sent, form);
  return s ? sent.slice(s[0], s[1]) : null;
};
// 只读钩子：当前这一轮的队列（验收脚本用它确认「背过的词没被塞回来」）
window.__krQueue = () => (typeof Ses !== 'undefined' && Ses.on ? Ses.queue.slice() : []);

document.addEventListener('click', e => {
  // 例句里的可点词：只弹词卡，不触发整句朗读
  if (e.target.closest('.kw')) return;
  const b = e.target.closest('[data-play]');
  if (!b) return;
  e.stopPropagation();
  aqStop();                       // 手动点 = 打断自动朗读
  playSrc(b.dataset.play, b);
});

/* ---------- 点词浮层 ----------
   点例句里的 .kw → 取其 data-kw（原形）在词库里找 → 浮一张小卡。
   找不到词条（助词/系词这种补充词）就只提示一句，不弹空卡。
------------------------------------ */
let kwCur = null;                 // 当前被点开的词，用来加高亮 / 关闭时清掉

/* 例句里点到的短片段，多半是助词或词尾（는 / 을 / 니 / 습…）。
   它们本来就没有独立词条，弹「未收录，可能是不规则活用」只会让人困惑，
   直接说清楚「这是语法成分」更省事。 */
const KW_PART = new Set(['은', '는', '이', '가', '을', '를', '의', '에', '에서',
  '에게', '한테', '으로', '로', '와', '과', '도', '만', '부터', '까지', '보다',
  '마다', '밖에', '조차', '마저', '랑', '이랑', '께', '쯤', '나', '이나',
  '에는', '에도', '에서도', '에서는', '으로는', '으로도', '라고', '라는', '이라는']);
const KW_END = new Set(['니', '습', '으', '록', '든', '며', '서', '면', '고', '지',
  '게', '겠', '었', '았', '시', '신', '실', '냐', '자', '죠', '네', '다', '까',
  '요', '던', '더', '리', '려', '러', '워', '해']);

// 点词卡「详情」时如果正处在背词 / 背语法里，先把全屏学习层收掉，
// 否则跳过去的是被盖住的底层页面，看起来像点了没反应。
function kwLeaveStudy() {
  const word = typeof Ses !== 'undefined' && Ses.on;
  const gram = typeof GSes !== 'undefined' && GSes.on;
  if (!word && !gram) return false;
  if (word) Ses.on = false;
  if (gram) GSes.on = false;
  audioStop();
  const box = $('#study-wrap');
  if (box) { box.style.display = 'none'; box.innerHTML = ''; }
  return true;
}

function kwPopHide() {
  const p = $('#kwpop');
  if (p) { p.hidden = true; p.classList.remove('on'); }
  if (kwCur) { kwCur.classList.remove('on'); kwCur = null; }
}

function kwPopShow(el) {
  const pop = $('#kwpop');
  if (!pop) return;
  if (kwCur === el && !pop.hidden) { kwPopHide(); return; }   // 再点同一个词 = 收起
  if (kwCur) kwCur.classList.remove('on');
  kwCur = el;
  el.classList.add('on');

  const lemma = el.dataset.kw;
  const form = el.dataset.kwform || lemma || el.textContent || '';
  const w = lemma ? lemmaEntry(lemma) : null;
  // 词库里没有独立词条时的兜底释义（이다 / 처럼 / 밖에 … 这类功能词）
  const gloss = (!w && lemma && LEX.gloss) ? LEX.gloss[lemma] : '';

  let head, body, foot;
  if (w) {
    head = `<span class="kwp-ko">${esc(w.korean)}</span>
      ${w.romanization ? `<span class="kwp-rom">${esc(w.romanization)}</span>` : ''}
      <span class="kwp-pos">${esc(w.pos || '')}</span>`;
    body = esc(w.chinese);
    foot = `<button class="kwp-go" data-entry="${esc(w.id)}">详情 ›</button>
      <button class="kwp-x">关闭</button>`;
  } else if (gloss) {
    // 助词 / 系词 / 依存名词：词库里没有独立词条，但意思说得清，
    // 总比弹一句「暂时没有单独的词条」然后什么都没给强。
    head = `<span class="kwp-ko">${esc(lemma)}</span><span class="kwp-pos">功能词</span>`;
    body = esc(gloss);
    foot = `<button class="kwp-x">关闭</button>`;
  } else if (KW_PART.has(form) || KW_END.has(form)) {
    // 助词 / 词尾：本来就没有独立词条，说清楚就行，别让人以为词库坏了
    head = `<span class="kwp-ko">${esc(form)}</span><span class="kwp-pos">${KW_PART.has(form) ? '助词' : '词尾'}</span>`;
    body = KW_PART.has(form)
      ? '助词：接在名词后面表示格 / 主题 / 并列，本身不单独成词。'
      : '词尾：动词形容词的活用成分，本身不单独成词。';
    foot = `<button class="kwp-x">关闭</button>`;
  } else {
    // 真没收录（专有名词 / 外来语 / 不规则活用）：也要有个出口，
    // 直接带着这个词跳到词典搜索，别让人点了等于没点。
    head = `<span class="kwp-ko">${esc(form)}</span><span class="kwp-pos">未收录</span>`;
    body = '词库里没有这个词形，可能是专有名词、外来语，或者不规则活用。';
    foot = `<button class="kwp-go kwp-dict">在词典里查 ›</button>
      <button class="kwp-x">关闭</button>`;
  }

  pop.innerHTML = `
    <div class="kwp-head">${head}</div>
    ${w && form !== w.korean ? `<div class="kwp-from">句中形式：<b>${esc(form)}</b></div>` : ''}
    <div class="kwp-zh">${body}</div>
    <div class="kwp-foot">${foot}</div>`;
  pop.hidden = false;
  pop.classList.add('on');

  // 定位：优先放在词的上方（不挡后面几条例句），上面放不下才翻到下方，
  // 左右夹在视口内。例句是竖排的，往下弹很容易盖住下一句，所以默认朝上。
  const r = el.getBoundingClientRect();
  const pw = Math.min(260, window.innerWidth - 24);
  pop.style.width = pw + 'px';
  const ph = pop.offsetHeight || 120;
  let left = r.left + r.width / 2 - pw / 2;
  left = Math.max(12, Math.min(left, window.innerWidth - pw - 12));
  let top = r.top - ph - 8;
  if (top < 12) top = Math.min(r.bottom + 8, window.innerHeight - ph - 12);
  if (top < 12) top = 12;
  pop.style.left = left + 'px';
  pop.style.top = top + 'px';

  pop.querySelector('.kwp-x').onclick = kwPopHide;
  const goBtn = pop.querySelector('.kwp-go');
  if (goBtn) goBtn.onclick = () => {
    kwPopHide();
    // 背词 / 背语法是全屏浮层（z-index 50），直接在它下面切路由，用户点「详情」
    // 会像没反应一样。所以先退出学习层再跳，别让人以为按钮坏了。
    kwLeaveStudy();
    if (goBtn.classList.contains('kwp-dict')) { dictQ = form; go('dict'); }
    else go('entry', w.id);
  };
}

document.addEventListener('click', e => {
  const kw = e.target.closest('.kw');
  if (kw) {
    e.stopPropagation();
    kwPopShow(kw);
    return;
  }
  const pop = $('#kwpop');
  if (pop && !pop.hidden && !e.target.closest('#kwpop')) kwPopHide();
}, true);

document.addEventListener('keydown', e => { if (e.key === 'Escape') kwPopHide(); });

/* ==================== 状态标签 ==================== */
function statePill(w) {
  const p = DB.progress[w.id];
  if (!p || p.state === ST.New) return '<span class="pill">未学</span>';
  if (p.mastered) return '<span class="pill ok">已掌握</span>';
  if (p.due <= Date.now()) return '<span class="pill acc">待复习</span>';
  return '<span class="pill">学习中</span>';
}

/* ==================== 路由 ==================== */
let route = { name: 'home', arg: null };
let slideDir = 0;              // 1 = 新页从右边进（前进）；-1 = 从左边进（返回）；0 = 不做动画
// 语法详情之间从「别混」链接跳过去的来路。返回时先回上一条，
// 不然看完对比想回去，一按返回就被甩回整个列表，位置全丢。
let gTrail = [];
const TITLES = {
  home: '한글·学', alpha: '字母与发音', dict: '词典', stats: '学习统计',
  settings: '设置', list: '列表', entry: '词条', note: '我的笔记', sent: '收藏句子', deck: '切换词本',
  grammar: '语法', support: '赞赏', history: '学习记录'
};
function go(name, arg, push, dir) {
  if (name !== 'grammar' || !arg) gTrail.length = 0;   // 不在详情页之间了，来路作废
  route = { name, arg: arg || null };
  slideDir = dir || 0;
  if (push !== false) { try { history.pushState(route, '', '#' + name + (arg ? '/' + encodeURIComponent(arg) : '')); } catch (e) {} }
  render();
  $('#view').parentElement.scrollTop = 0;
  window.scrollTo(0, 0);
  document.documentElement.scrollTop = 0;
}
window.addEventListener('popstate', e => {
  if (e.state && e.state.name) { route = e.state; slideDir = -1; render(); }
  else { route = { name: 'home' }; slideDir = -1; render(); }
});
window.addEventListener('hashchange', () => {
  const h = (location.hash || '').replace(/^#/, '');
  if (!h) return;
  const [n, a] = h.split('/');
  route = { name: n || 'home', arg: a ? decodeURIComponent(a) : null };
  render();
  window.scrollTo(0, 0);
});
// 返回上一级。向右滑和顶栏返回键共用这一套，别写两份逻辑。
function doBack(dir) {
  const n = route.name;
  if (n === 'home') return;
  if (n === 'entry') return go('dict', null, true, dir);
  if (n === 'dict' && route.arg) return go('dict', null, true, dir);
  if (n === 'grammar' && route.arg) {
    const prev = gTrail.pop();
    if (prev) return go('grammar', prev, true, dir);
    return go('grammar', null, true, dir);
  }
  if (n === 'support') return go('settings', null, true, dir);
  if (n === 'note' || n === 'sent' || n === 'deck') return go('settings', null, true, dir);
  go('home', null, true, dir);
}
$('#btn-back').addEventListener('click', () => doBack(-1));
$('#btn-theme').addEventListener('click', () => {
  const order = ['auto', 'light', 'dark'];
  const i = order.indexOf(DB.settings.theme);
  DB.settings.theme = order[(i + 1) % 3];
  save(); applyTheme();
  toast({ auto: '跟随系统', light: '浅色模式', dark: '深色模式' }[DB.settings.theme]);
});

/* ==================== 主题 ==================== */
function applyTheme() {
  const s = DB.settings;
  const dark = s.theme === 'dark' || (s.theme === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.dataset.accent = s.accent || 'jade';
}
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (DB.settings.theme === 'auto') applyTheme();
});

/* ==================== 渲染入口 ==================== */
function render() {
  audioStop();                       // 换页即静音，别把上一页的朗读带过来
  const v = $('#view');
  const tb = $('#topbar');
  $('#btn-back').classList.toggle('hidden', route.name === 'home');
  tb.classList.toggle('scrolled', window.scrollY > 4);

  switch (route.name) {
    case 'home': v.innerHTML = viewHome(); break;
    case 'alpha': v.innerHTML = viewAlpha(); break;
    case 'dict': v.innerHTML = route.arg ? viewEntry(route.arg) : viewDict(); break;
    case 'entry': v.innerHTML = viewEntry(route.arg); break;
    case 'stats': v.innerHTML = viewStats(); break;
    case 'history': v.innerHTML = route.arg ? viewHistoryDay(route.arg) : viewHistory(); break;
    case 'settings': v.innerHTML = viewSettings(); break;
    case 'list': v.innerHTML = viewList(route.arg); break;
    case 'note': v.innerHTML = viewNotes(); break;
    case 'sent': v.innerHTML = viewSent(); break;
    case 'deck': v.innerHTML = viewDecks(); break;
    case 'grammar': v.innerHTML = route.arg ? viewGrammarDetail(route.arg) : viewGrammar(); break;
    case 'support': v.innerHTML = viewSupport(); break;
    default: v.innerHTML = viewHome();
  }
  $('#tb-title').textContent = TITLES[route.name] || '한글·学';
  syncTabbar();
  bindView();

  // 转场：先把跟手时残留的内联 transform 清掉，再加一次性动画 class
  v.style.transform = '';
  v.style.opacity = '';
  v.style.transition = '';
  if (slideDir) {
    const cls = slideDir > 0 ? 'sl-next' : 'sl-prev';
    v.classList.remove('sl-next', 'sl-prev');
    void v.offsetWidth;             // 强制回流，否则同一个 class 连加两次不会重播
    v.classList.add(cls);
    setTimeout(() => v.classList.remove(cls), 320);
    slideDir = 0;
  }
  syncPager();                      // 换了页，两侧翻页钮能不能点跟着变
}

/* ==================== 首页 ==================== */
function viewHome() {
  const d = curDeck();
  const ls = libStats();
  const total = deckSize(d);
  const learned = learnedCount();
  const due = dueWords().length;
  const nr = roundSize();          // 这一轮给几个新词
  const todayNew = todayNewWords();
  const freshTotal = freshWords().length;
  const gAll = DATA.grammar || [];
  const gLearned = gAll.filter(g => gSeen(g)).length;
  // 首页那些「0」一律不显示 —— 满屏的 0 只是噪音，不提供任何信息
  const starredN = starredCount();
  const wrongN = wrongCount();

  // 主按钮只有一个意思：接着背新词。
  // 以前它是「有到期复习就先复习」，于是纯背/学新词的人一点就满屏旧词；
  // 后来又按「每日额度」把它变成「今天的任务完成了」—— 照样点不动。
  // 现在只要词本还有没背过的，它就一直给新词，背完一轮再点就是下一批。
  const pureMode = DB.settings.mode === 'pure';
  const startLabel = nr > 0
    ? (pureMode ? '开始背词 · 纯背 ' + nr + ' 个新词' : '开始背词 · 新学 ' + nr + ' 个')
    : (due > 0 ? '开始复习 · 到期 ' + due + ' 个' : '这个词本的新词都背过了');

  return `
  <div class="hero">
    <div class="deck-name">${esc(d ? d.name : '未选择词本')}　·　${esc(d ? d.type : '')}</div>
    <div class="deck-prog"><b>${learned}</b><span>/ ${total} 词已学</span></div>
    <div class="lib-line">全库 <b>${ls.all}</b> 词 · ${ls.ex} 条例句 · ${ls.decks} 个词本
      <span class="lib-go" data-go="deck">换词本 ›</span></div>
  </div>

  <div class="stat2">
    <div class="s due ${due > 0 ? 'click' : 'zero'}" data-act="review" data-longpress="due">
      <div class="n">${due}</div><div class="l">等待复习${due > 0 ? '（长按顺延）' : ''}</div>
      ${due > 0 ? '<span class="s-go">›</span>' : ''}
    </div>
    <div class="s new click" data-act="new">
      <div class="n">${todayNew}</div><div class="l">今日新学</div>
      <span class="s-go">›</span>
    </div>
  </div>

  ${freshTotal === 0 && total > 0 ? `
  <div class="deck-done">「${esc(d.name)}」${total} 词都学过了
    <span class="lib-go" data-go="deck">换下一个词本 ›</span></div>` : ''}

  ${(() => {
    const rp = resumePoint();
    if (!rp) return '';
    const n = rp.ids.length - rp.i;
    /* 续上之后是哪种卡要能一眼看出来：纯背、自评、经典这三种卡片长得不一样，
       只说「上次背词」的话，点进去容易被突然出现的自评卡弄懵。 */
    const rk = rp.g ? '背语法'
      : (rp.kind === 'pure' ? '纯背' : (rp.kind === 'quick' ? '自评' : '背词'));
    return `<button class="btn btn-ghost btn-block resume-btn" data-act="resume">
      上次${rk}到第 ${rp.i} 个 · 还剩 ${n} 个，接着来 ›
    </button>`;
  })()}

  <button class="btn btn-primary btn-block mainbtn" data-act="start">${startLabel}</button>
  ${due > 0 && nr > 0 ? `<div class="start-hint">另有 ${due} 个到期的复习，点上面「等待复习」单独练</div>` : ''}
  ${nr > 0 && todayNew >= DB.settings.newPerDay ? `<div class="start-hint">今天已经背了 ${todayNew} 个 · 想接着背就再点一次上面那个</div>` : ''}

  <div class="quick">
    <button class="btn btn-ghost" data-act="pure">纯背模式</button>
    <button class="btn btn-ghost" data-act="quick">快速自评</button>
    <button class="btn btn-ghost" data-act="test">词汇测试</button>
  </div>

  <div class="sec-title">学习</div>
  <div class="card">
    <div class="row click" data-go="list/learned">
      <div class="r-main"><div class="r-title">已背单词</div><div class="r-sub">点开看全部，能单独再练</div></div>
      <div class="r-val">${learned || ''}</div>${ICON.chev}</div>
    <div class="row click" data-go="list/starred">
      <div class="r-main"><div class="r-title">生词本</div><div class="r-sub">收进来还没学的词 · 学过的收进去</div></div>
      <div class="r-val">${starredN || ''}</div>${ICON.chev}</div>
    <div class="row click" data-go="list/wrong">
      <div class="r-main"><div class="r-title">错题集</div><div class="r-sub">答错过的词，答对一次就少一个</div></div>
      <div class="r-val">${wrongN || ''}</div>${ICON.chev}</div>
    <div class="row click" data-go="list/mastered">
      <div class="r-main"><div class="r-title">已掌握</div><div class="r-sub">复习间隔已经拉长的词</div></div>
      <div class="r-val">${masteredCount() || ''}</div>${ICON.chev}</div>
  </div>

  <div class="sec-title">工具</div>
  <div class="card">
    <div class="row click" data-go="grammar">
      <div class="r-main">
        <div class="r-title">语法 <span class="pill">背诵</span></div>
        <div class="r-sub">接续 · 意思 · 例句 · 背诵测验</div>
      </div>
      <div class="r-val">${gAll.length ? gLearned + '/' + gAll.length : ''}</div>${ICON.chev}
    </div>
    <div class="row click" data-go="history">
      <div class="r-main"><div class="r-title">学习记录</div><div class="r-sub">每天学了哪些 · 可单独再练</div></div>
      <div class="r-val">${histDays().length ? histDays().length + ' 天' : ''}</div>${ICON.chev}</div>
    <div class="row click" data-go="stats">
      <div class="r-main"><div class="r-title">数据统计</div><div class="r-sub">学习量 · 连续天数</div></div>${ICON.chev}</div>
    <div class="row click" data-go="note">
      <div class="r-main"><div class="r-title">我的笔记</div></div>
      <div class="r-val">${Object.keys(DB.notes).length || ''}</div>${ICON.chev}</div>
    <div class="row click" data-go="sent">
      <div class="r-main"><div class="r-title">收藏句子</div></div>
      <div class="r-val">${Object.keys(DB.sentStar).length || ''}</div>${ICON.chev}</div>
    <!-- 这几项在手机上已经有底部导航，只在没有底栏的宽屏上露出来，
         否则首页等于把同一套入口抄了两遍。 -->
  </div>

  <div class="card desk-only">
    <div class="row click" data-go="alpha"><div class="r-main"><div class="r-title">字母与发音</div><div class="r-sub">谚文 40 字母 · 音节构建器</div></div>${ICON.chev}</div>
    <div class="row click" data-go="dict"><div class="r-main"><div class="r-title">查词</div><div class="r-sub">韩文 / 中文 · 变位表 · 例句</div></div>${ICON.chev}</div>
    <div class="row click" data-go="settings"><div class="r-main"><div class="r-title">用户设置</div></div>${ICON.chev}</div>
  </div>

  ${STORE_OK
    /* 正常态就是一行状态，别让它能点 —— 以前这行挂着 data-act 又长得跟正文一样，
       点一下莫名弹出「存档体检」，看着像误触。体检在「设置」里有正经入口。
       真存不了的时候反过来：必须能点，还得明说点了能看怎么办。 */
    ? `<div class="persist-line">${esc(persistLine())}</div>`
    : `<div class="persist-line bad" data-act="archinfo">⚠ 这台浏览器不允许保存进度 —— 刷新就会从头再来（点这里看怎么办）</div>`}

  <div class="pay-cta click" data-go="support">
    <span class="pay-cta-ico">${ICON.heart}</span>
    <span class="pay-cta-txt"><b>赞赏支持</b><i>全部功能免费，想请我喝杯咖啡就点这里</i></span>
    ${ICON.chev}
  </div>
  `;
}

/* ==================== 学习会话 ==================== */
/* rec       每个题号(i)的作答记录，用于左右滑动回看已答过的题
   quizOf    每个题号第一次出的题，滑回来还是同一道（不会重新抽题型）
   stamp     每次换题 +1，用来作废「答对后自动跳下一题」的定时器 */
const Ses = {
  on: false, queue: [], i: 0, kind: 'new', phase: '', cur: null, quiz: null,
  res: null, stats: null, deck: null, rec: {}, quizOf: {}, stamp: 0
};

function startSession(kind, list, startAt) {
  if (typeof GSes !== 'undefined' && GSes.on) GSes.on = false;   // 别两层会话叠在一起
  const mode = DB.settings.mode;
  const resumeIn = kind === 'resume';     // kind 会被还原成纯背/经典，先记一笔
  let st0 = null, miss0 = null;           // 续学时要接上上一段的统计和错题
  let q = [];
  if (kind === 'resume') {
    // 断点续学：队列顺序不能打乱，否则「第几张」就对不上了。
    // 但断点里可能混着「其实已经背过了」的词（在别的入口背的、或者断点是旧版本留下的），
    // 那就把它们剔掉 —— 续学不是重播，背过的别再让人看一遍。
    const byId = {};
    DATA.words.forEach(w => { byId[w.id] = w; });
    const all = (list || []).map(id => byId[id]).filter(Boolean);
    /* 断点里的前段可能其实已经背过了（页面开着的时候在别处背了几张、
       或者断点是旧版本留下的）。把起点往后挪到第一张没背过的，
       别让人续学的时候又把刚背的看一遍。
       注意不能把队列本身裁短 —— 页码是按 ids 下标算的，裁了就对不上了。 */
    let k = Math.max(0, startAt || 0);
    const learned = w => { const p = DB.progress[w.id]; return !!p && p.state !== ST.New; };
    while (k < all.length && learned(all[k])) k++;
    if (k >= all.length) { q = []; }
    else { q = all; startAt = k; }
    /* 还原成当时那种模式。续学如果一直挂着 'resume' 这个 kind，
       nextCard() 认不出 'pure'，会按经典模式出四选一 —— 明明是纯背，续上却变成测验。 */
    const sk = (DB.sess && DB.sess.kind) || 'new';
    if (sk !== 'test' && sk !== 'resume') kind = sk;
    st0 = (DB.sess && DB.sess.stats) || null;
    miss0 = (DB.sess && DB.sess.miss) || null;
  }
  else if (kind === 'hist') {
    // 学习记录页「把这天的词再练一遍」：按给定 id 出题，顺序打乱
    const byId = {};
    DATA.words.forEach(w => { byId[w.id] = w; });
    q = shuffle((list || []).map(id => byId[id]).filter(Boolean));
  }
  else if (kind === 'new') q = freshWords().slice(0, roundSize());
  else if (kind === 'review') q = dueWords();
  else if (kind === 'quick') q = (dueWords().length ? dueWords() : freshWords().slice(0, roundSize()));
  else if (kind === 'test') q = shuffle(deckWords()).slice(0, Math.min(10, deckWords().length));
  else if (kind === 'wrong') q = deckWords().filter(w => { const p = DB.progress[w.id]; return p && p.wrong > 0; });
  else if (kind === 'pure') {
    // 纯背也是「背新词」，跟经典模式一样按「每轮给多少」取。
    // 不再看每日额度：背完一轮再点一次就是下一批。
    q = freshWords().slice(0, roundSize());
    if (!q.length) {
      q = dueWords();
      if (!q.length) {
        toast('「' + (curDeck() ? curDeck().name : '这个词本') + '」的新词都背过了 · 去「切换词本」看看别的');
        return;
      }
    }
  }

  if (!q.length) {
    const dn = curDeck() ? curDeck().name : '这个词本';
    if (kind === 'review') toast('现在没有到期的单词');
    else if (kind === 'hist') toast('这一天没有可练的单词');
    else if (resumeIn) toast('这一轮已经走完了');
    else if (kind === 'new' || kind === 'pure') toast('「' + dn + '」的新词都背过了 · 换一个词本试试');
    else toast('没有到期的复习，新词也背完了');
    return;
  }
  Object.assign(Ses, {
    on: true, queue: q.map(w => w.id), i: Math.max(0, startAt || 0), kind,
    /* selfN / quizN 分开数：一个是「你自己说记不记得」，一个是「这道题答对没有」。
       结算页那套「正确率」只对后者成立，混着数就会把自评说成考试成绩。
       续学时这几个数从断点里接上，否则结算页只认最后这一段。 */
    stats: {
      right: st0 ? st0.right | 0 : 0,
      wrong: st0 ? st0.wrong | 0 : 0,
      selfN: st0 ? st0.selfN | 0 : 0,
      quizN: st0 ? st0.quizN | 0 : 0,
      newN: st0 ? st0.newN | 0 : 0,
      revN: st0 ? st0.revN | 0 : 0,
    },
    phase: '', cur: null, quiz: null, marked: false,
    rec: {}, quizOf: {}, stamp: 0, miss: miss0 ? miss0.slice() : []
  });
  /* 把「上一段已经答过的题」接回来：往回翻看到的是只读回顾，而不是一道没答过的新题。
     quiz 只留渲染回顾卡要用的字段（type / answerForm），选项表不再还原。 */
  if (resumeIn && Array.isArray(DB.sess && DB.sess.recSnap)) {
    DB.sess.recSnap.forEach(pair => {
      if (!Array.isArray(pair)) return;
      const idx = pair[0] | 0, r = pair[1] || {};
      Ses.rec[idx] = {
        quiz: r.t ? { type: r.t, answerForm: r.f || null } : null,
        correct: !!r.c,
        picked: r.p == null ? null : r.p,
        pickedText: r.pt || '',
      };
    });
  }
  $('#study-wrap').style.display = 'flex';
  nextCard();
}

function endSession() {
  audioStop();
  Ses.on = false;
  // 注意：这里**不能**清断点。✕ 关掉 = 「今天先到这」，下次要能接着来；
  // 只有真的走到结算页（showSummary）才算这一轮结束。
  $('#study-wrap').style.display = 'none';
  $('#study-wrap').innerHTML = '';
  const s = Ses.stats;
  const done = s ? (s.right + s.wrong) : 0;
  const rp = resumePoint();
  toast(done
    ? ('本次 ' + done + ' 题　正确 ' + s.right + (rp ? '　·　首页可以接着来' : ''))
    : '已结束');
  render();
}

/* ---------- 断点续学 ----------
   「每次刷新都从头再来」最常见的场景不是进度丢了，而是**这一轮还没走完**：
   20 张卡背到第 6 张关掉页面，下次重新点开始，队列又从头排。
   所以把「这一轮的队列 + 走到第几张」也存下来，下次给一张「继续」的卡。 */
function saveSessionPoint() {
  const on = (typeof Ses !== 'undefined' && Ses.on) ? Ses
    : ((typeof GSes !== 'undefined' && GSes.on) ? GSes : null);
  if (!on || !on.queue || !on.queue.length) return;
  if (on.kind === 'test') { clearSessionPoint(); return; }   // 测验是随手测的，不值得续
  if (on.i >= on.queue.length) { clearSessionPoint(); return; }
  DB.sess = {
    day: todayStr(), g: on === GSes ? 1 : 0, kind: on.kind,
    level: on.level || null, ids: on.queue.slice(), i: on.i, ts: Date.now(),
    /* 续上之后结算页要数「整轮」的量，不能只数剩下这一段 ——
       只存队列和下标的话，背到第 6 个关掉、续着走完 20 个，
       结算页会说「这一轮 14 个」，可进度条明明是 20/20。
       错题（miss / gwrong）同理：不带上，续学后「只练这次错的」会漏人。 */
    stats: on.stats ? {
      right: on.stats.right | 0, wrong: on.stats.wrong | 0,
      selfN: on.stats.selfN | 0, quizN: on.stats.quizN | 0,
      newN: on.stats.newN | 0, revN: on.stats.revN | 0,
    } : null,
    miss: (on.miss || []).slice(0, 80),
    gwrong: (on.gwrong || []).slice(0, 80),
    /* 答过哪些题也要带上。不存的话，续学之后往回翻，那道题会重新变成「没答」——
       再答一遍等于同一个词在一轮里判两次（reps 涨两次、错题列表还可能重复）。 */
    recSnap: on === Ses ? Object.keys(on.rec).map(k => {
      const r = on.rec[k];
      if (!r) return null;
      const q = r.quiz || null;
      return [+k, {
        c: r.correct ? 1 : 0,
        p: r.picked == null ? null : r.picked,
        t: q ? (q.type || null) : null,
        f: q ? (q.answerForm || null) : null,
        pt: q && q.type !== 'match' ? reviewPickText(q, r.picked) : '',
      }];
    }).filter(Boolean) : null,
  };
  save();
}

function clearSessionPoint() {
  if (!DB.sess) return;
  DB.sess = null;
  save();
}

/* 断点留 24 小时。用「过了多久」而不是「是不是同一天」——
   23:50 背到一半、00:10 回来，队列不该白白作废。 */
const RESUME_TTL = 24 * 3600 * 1000;
function resumePoint() {
  const s = DB.sess;
  if (!s || !s.ids || !s.ids.length) return null;
  if (Date.now() - (s.ts || 0) > RESUME_TTL) return null;
  if (!(s.i > 0) || s.i >= s.ids.length) return null;
  return s;
}

function nextCard() {
  if (Ses.i >= Ses.queue.length) return showSummary();
  saveSessionPoint();          // 记下「走到第几张」，刷新后能接着来
  Ses.stamp++;
  Ses.cur = word(Ses.queue[Ses.i]);
  Ses.quiz = null;
  const p = progOf(Ses.cur.id);
  const isNew = !p || p.state === ST.New;

  if (Ses.kind === 'test') {
    Ses.phase = 'quiz';
    Ses.quiz = makeQuiz(Ses.cur, true);
    Ses.quizOf[Ses.i] = Ses.quiz;
    renderStudy();
    return;
  }
  if (Ses.kind === 'pure') {
    Ses.phase = 'front';
    Ses.marked = false;
    renderStudy();
    return;
  }
  if (Ses.kind === 'quick') {
    Ses.phase = 'quick';
    renderStudy();
    return;
  }
  if (isNew && Ses.kind === 'new') {
    Ses.phase = DB.settings.mode === 'quick' ? 'quick' : 'front';
  } else {
    Ses.phase = 'quiz';
    Ses.quiz = makeQuiz(Ses.cur, false);
    Ses.quizOf[Ses.i] = Ses.quiz;
  }
  renderStudy();
}

/* 答题阶段的左右滑动换题。
   左滑（dir=1）→ 下一题：当前这题没答就当作「跳过」，不判对错、不动复习进度；
   右滑（dir=-1）→ 上一题：已答过的显示只读回顾卡，没答过的把原题原样放回来。
   跳过的题仍留在队列里，所以进度条不动、编号照旧。 */
function quizSlide(dir) {
  if (!Ses.on) return;
  if (Ses.phase !== 'quiz' && Ses.phase !== 'quiz-review') return;
  if (Ses.phase === 'quiz') {
    const q = Ses.quiz;
    if (q && q.type === 'match' && q.done > 0 && !Ses.rec[Ses.i]) {
      // 连连看盘面已经开了一半：离开前把选中状态放掉，回来不会有悬空的引用
      q.pick = null;
    }
  }
  const j = Ses.i + dir;
  if (j < 0) { toast('已经是第一题'); return; }
  if (j >= Ses.queue.length) { Ses.stamp++; showSummary(); return; }

  Ses.stamp++;
  Ses.i = j;
  Ses.cur = word(Ses.queue[j]);
  const rec = Ses.rec[j];
  if (rec) {
    Ses.quiz = rec.quiz;
    Ses.phase = 'quiz-review';
  } else {
    Ses.quiz = Ses.quizOf[j] || makeQuiz(Ses.cur, Ses.kind === 'test');
    Ses.quizOf[j] = Ses.quiz;
    Ses.phase = 'quiz';
  }
  renderStudy();
}

function makeQuiz(w, isTest) {
  const types = ['q4k', 'q4z', 'listen'];
  if (!isTest) types.push('match');          // 连连看是复习题，模拟测试不掺
  if (DATA.conj[w.id]) types.push('conj');
  const type = pick(types);
  if (type === 'match') {
    const q = buildMatch(w);
    if (q) return q;
  }
  if (type === 'conj') {
    const q = buildConj(w);
    if (q) return q;
  }
  if (type === 'listen') {
    const q = buildQ4(w, 'listen');
    if (q) return q;
  }
  if (type === 'q4z') return buildQ4(w, 'z2k');
  return buildQ4(w, 'k2z');
}

function buildQ4(w, dir) {
  const pool = deckWords().filter(x => x.id !== w.id);
  let distract = shuffle(pool.filter(x => x.pos === w.pos)).slice(0, 3);
  if (distract.length < 3) {
    distract = distract.concat(shuffle(pool.filter(x => x.pos !== w.pos && !distract.find(d => d.id === x.id))).slice(0, 3 - distract.length));
  }
  if (distract.length < 3) return fallbackQ4(w);
  const opts = shuffle([w].concat(distract));
  return { type: 'q4', dir, word: w, opts, answerId: w.id };
}
function fallbackQ4(w) {
  // 词本太小：跨全库取干扰项
  const pool = DATA.words.filter(x => x.id !== w.id);
  const distract = shuffle(pool).slice(0, 3);
  return { type: 'q4', dir: 'k2z', word: w, opts: shuffle([w].concat(distract)), answerId: w.id };
}

function buildConj(w) {
  const cj = DATA.conj[w.id];
  if (!cj || cj.rows.length < 5) return null;
  const row = pick(cj.rows);
  const others = shuffle(cj.rows.filter(r => r.form !== row.form)).slice(0, 3);
  if (others.length < 3) return null;
  return {
    type: 'conj', word: w, row,
    opts: shuffle([row].concat(others)).map(r => ({ form: r.form, tag: r.tag })),
    answerForm: row.form
  };
}

/* 连连看：当前词 + 3 个同词性干扰词，左右两列各 4 块，全部配对完才结算 */
function buildMatch(w) {
  const pool = deckWords().filter(x => x.id !== w.id);
  let others = shuffle(pool.filter(x => x.pos === w.pos)).slice(0, 3);
  if (others.length < 3) {
    const rest = shuffle(pool.filter(x => !others.find(o => o.id === x.id)));
    others = others.concat(rest.slice(0, 3 - others.length));
  }
  if (others.length < 3) return null;
  const set = [w].concat(others);
  return {
    type: 'match', word: w, answerId: w.id,
    left: shuffle(set.map(x => ({ id: x.id, text: x.korean }))),
    right: shuffle(set.map(x => ({ id: x.id, text: x.chinese }))),
    pick: null, done: 0, miss: false
  };
}

function autoReadBack(w) {
  const st = DB.settings || {};
  if (!st.autoWord && !st.autoSent) return;
  const seq = [];
  if (st.autoWord) seq.push({ src: URLS.word(w.id), el: null, text: w.korean });
  if (st.autoSent) {
    (w.examples || []).forEach((e, i) => {
      seq.push({ src: URLS.sent(w.id, i + 1), el: document.getElementById('sb' + i), text: e.ko });
    });
  }
  if (seq.length) playSeq(seq);
}

/* 语法讲解卡翻面后的自动朗读。
   语法形态本身没有音频（`-아/어요` 这种带标注符号的形态念不出来），能念的只有例句，
   所以「自动读单词」这一档在语法这边落在**第一条例句**上：翻面就出声，但只念一句，
   不会一翻面就哗啦啦三句。开了「自动读例句」才整组连着念完，跟单词卡一个规矩。 */
function gAutoRead(g) {
  const st = DB.settings || {};
  if (!st.autoWord && !st.autoSent) return;
  if (!g || !g.ex || !g.ex.length) return;
  const list = st.autoSent ? g.ex : g.ex.slice(0, 1);
  playSeq(list.map((e, i) => ({ src: URLS.gex(g.id, i + 1), el: null, text: e.kr })));
}

function renderStudy() {
  audioStop();
  const box = $('#study-wrap');
  const total = Ses.queue.length;
  const pct = total ? Math.round(Ses.i / total * 100) : 0;
  // 走到结算页时 Ses.i 已经等于 total，直接 i+1 会写成「3 / 2」。
  const stepNo = Ses.phase === 'result' ? total : Math.min(Ses.i + 1, total);

  /* 快速自评和纯背都不测验，模式开关在这里没有意义 —— 那个 chip 显示的是
     「下次开始背词用哪种模式」，跟眼前这一轮无关：在自评卡上顶着「经典」两个字，
     最容易让人以为自己在背词（截图一验就露）。改成跟纯背一样的静态标签。 */
  const canTgl = Ses.kind !== 'test' && Ses.kind !== 'pure' && Ses.kind !== 'quick';
  const staticChip = Ses.kind === 'pure'
    ? '<span class="mode-chip static" title="纯背：翻面就算过了一遍，不测验">纯背</span>'
    : (Ses.kind === 'quick'
      ? '<span class="mode-chip static" title="快速自评：自己说认不认识，不测验">自评</span>' : '');
  const top = `
  <div class="study-top">
    <button class="tb-btn" data-ses="close">${ICON.close}</button>
    <div class="prog"><div class="bar"><i style="width:${pct}%"></i></div></div>
    ${canTgl ? `<button class="mode-chip" data-mode-tgl="1" title="点一下切换">${DB.settings.mode === 'quick' ? '快速' : '经典'}</button>` : staticChip}
    <div style="font-size:12.5px;color:var(--muted);font-variant-numeric:tabular-nums;flex-shrink:0">${stepNo} / ${total}</div>
  </div>`;

  let body = '';
  const w = Ses.cur;
  const pure = Ses.kind === 'pure';
  const exsC = w.examples || [];

  if (Ses.phase === 'front') {
    body = `
      <div class="study-body center">
        <div class="flashcard" data-flip="1" data-say="${esc(URLS.word(w.id))}" data-saytext="${esc(w.korean)}" data-copy="${esc(w.korean)}">
          <div class="word kr">${esc(w.korean)}</div>
          ${homoChip(w)}
          <div class="tap-hint">轻点翻面　·　双击听发音　·　长按复制<br><span style="opacity:.8">${HAS_TOUCH ? '左滑不认识　·　右滑看释义' : '← 不认识　·　→ 看释义'}</span></div>
        </div>
        ${pure ? `<div class="study-actions">
          <button class="btn btn-primary btn-block" data-act="flip">翻面看释义</button>
        </div>` : `<div class="study-actions g2">
          <button class="btn btn-ghost" data-act="unknown">不认识</button>
          <button class="btn btn-primary" data-act="flip">显示释义</button>
        </div>`}
      </div>`;
  } else if (Ses.phase === 'back') {
    body = `
      <div class="study-body center">
        <div class="flashcard" data-say="${esc(URLS.word(w.id))}" data-saytext="${esc(w.korean)}" data-copy="${esc(w.korean)}" style="min-height:0;flex:0 0 auto;justify-content:flex-start">
          <div class="word kr" style="font-size:clamp(38px,10vw,58px)">${esc(w.korean)}</div>
          <div style="margin-top:12px">${spk(URLS.word(w.id), 34, null, w.korean)}</div>
          <div class="meaning">${esc(w.chinese)}</div>
          <div class="pos"><span class="pill acc">${esc(w.pos)}</span> ${w.topik ? '<span class="pill">TOPIK ' + w.topik + '</span>' : ''}</div>
          ${homoLine(w)}
          ${exsC.map((e, ei) => `
          <div class="sent-box" id="sb${ei}" data-play="${esc(URLS.sent(w.id, ei + 1))}">
            <div style="display:flex;gap:10px;align-items:flex-start">
              <div style="flex:1">
                <div class="ko kr">${exSentenceHtml(e.ko)}</div>
                <div class="zh">${esc(e.zh)}</div>
              </div>
              ${spk(URLS.sent(w.id, ei + 1), 30, null, e.ko)}
            </div>
          </div>`).join('')}
        </div>
        ${pure ? `<div class="study-actions">
          <button class="btn btn-primary btn-block" data-act="next-pure">下一个 →</button>
        </div>` : `<div class="study-actions g2">
          <button class="btn btn-ghost" data-act="unknown">不认识</button>
          <button class="btn btn-primary" data-act="known">认识，测一下</button>
        </div>`}
        <div class="mini-acts">
          <button class="btn btn-chip" data-act="note">＋ 记笔记</button>
          <button class="btn btn-chip" data-act="star">${DB.progress[w.id] && DB.progress[w.id].starred ? '★ 已收藏' : '☆ 收藏'}</button>
        </div>
      </div>`;
  } else if (Ses.phase === 'quick') {
    body = `
      <div class="study-body center">
        <div class="flashcard" data-say="${esc(URLS.word(w.id))}" data-saytext="${esc(w.korean)}" data-copy="${esc(w.korean)}">
          <div class="word kr">${esc(w.korean)}</div>
          <div style="margin-top:14px">${spk(URLS.word(w.id), 36, null, w.korean)}</div>
          <div class="meaning" style="margin-top:22px">${esc(w.chinese)}</div>
          <div class="pos"><span class="pill">${esc(w.pos)}</span></div>
          ${homoLine(w)}
        </div>
        <div class="study-swipetip">${HAS_TOUCH ? '左滑不认识　·　右滑认识' : '← 不认识　·　→ 认识'}</div>
        <div class="study-actions g2">
          <button class="btn btn-ghost" data-act="unknown">不认识</button>
          <button class="btn btn-primary" data-act="known-fast">认识</button>
        </div>
      </div>`;
  } else if (Ses.phase === 'quiz') {
    body = renderQuizBody();
  } else if (Ses.phase === 'quiz-review') {
    body = renderQuizReview();
  } else if (Ses.phase === 'result') {
    body = renderResult();
  }

  box.innerHTML = top + body;
  bindStudy();
}

/* 答题页底部：滑动提示 + 跳过。作答后跳过就没意义了，pickOption 里会把它摘掉 */
function quizFoot() {
  return `<div class="study-swipetip">${HAS_TOUCH ? '左滑跳过　·　右滑回看上一题' : '← 上一题　·　→ 下一题'}</div>
    <button class="quiz-skip" data-act="skip">跳过这题</button>`;
}

function renderQuizBody() {
  const q = Ses.quiz; if (!q) return '<div class="study-body"><div class="empty">题目生成失败</div></div>';
  const w = q.word;

  if (q.type === 'conj') {
    return `
    <div class="study-body center">
      <div class="q-stem">
        <div class="q-tag">变位 · ${esc(q.row.label)}</div>
        <div class="big kr">${esc(w.korean)}</div>
        <div style="font-size:13.5px;color:var(--muted);margin-top:8px">选出「${esc(q.row.label)}」的正确形式</div>
      </div>
      <div class="opts" data-qt="conj">
        ${q.opts.map((o, i) => `<button class="opt" data-opt="${esc(o.form)}"><span class="idx">${'ABCD'[i]}</span><span class="txt kr" style="font-size:20px">${esc(o.form)}</span></button>`).join('')}
      </div>
      <div id="fb-slot"></div>
      ${quizFoot()}
    </div>`;
  }

  if (q.type === 'match') {
    q.pick = null;                       // DOM 重建，旧的选中元素引用作废
    const left = q.left.map(t =>
      `<button class="m kr-side${t.done ? ' done' : ''}" data-side="L" data-oid="${esc(t.id)}">${esc(t.text)}</button>`).join('');
    const right = q.right.map(t =>
      `<button class="m${t.done ? ' done' : ''}" data-side="R" data-oid="${esc(t.id)}">${esc(t.text)}</button>`).join('');
    return `
    <div class="study-body center">
      <div class="q-stem" style="padding:10px 0 18px">
        <div class="q-tag">连连看 · 配对韩文与释义</div>
        <div id="mk-hint" style="font-size:13px;color:var(--muted)">还剩 <b id="mk-left">${4 - q.done}</b> 组　·　左右各点一个</div>
      </div>
      <div class="match-grid" data-qt="match">
        <div class="mg-col">${left}</div>
        <div class="mg-col">${right}</div>
      </div>
      <div id="fb-slot"></div>
      ${q.done ? '' : quizFoot()}
    </div>`;
  }

  const dir = q.dir;
  let stemHtml = '';
  if (dir === 'k2z') {
    stemHtml = `<div class="q-tag">看韩文选释义</div>
      <div class="big kr">${esc(w.korean)}</div>
      <div style="margin-top:14px">${spk(URLS.word(w.id), 36, null, w.korean)}</div>`;
  } else if (dir === 'z2k') {
    stemHtml = `<div class="q-tag">看释义选韩文</div>
      <div class="big" style="font-size:26px">${esc(w.chinese)}</div>
      <div style="font-size:12.5px;color:var(--muted);margin-top:8px">${esc(w.pos)}</div>`;
  } else {
    stemHtml = `<div class="q-tag">听音选义</div>
      <div style="margin:6px 0">${spk(URLS.word(w.id), 64, null, w.korean)}</div>
      <div style="font-size:12.5px;color:var(--muted)">可反复重听</div>`;
  }

  const opts = q.opts.map((o, i) => {
    const label = dir === 'z2k' ? o.korean : o.chinese;
    const krCls = dir === 'z2k' ? ' kr' : '';
    const spkBtn = dir === 'z2k' ? spk(URLS.word(o.id), 28, 'span', o.korean) : '';
    return `<button class="opt" data-opt="${esc(o.id)}">
      <span class="idx">${'ABCD'[i]}</span>
      <span class="txt${krCls}" ${dir === 'z2k' ? 'style="font-size:19px"' : ''}>${esc(label)}</span>
      ${spkBtn}</button>`;
  }).join('');

  return `
  <div class="study-body center">
    <div class="q-stem">${stemHtml}</div>
    <div class="opts" data-qt="q4">${opts}</div>
    <div id="fb-slot"></div>
    ${quizFoot()}
  </div>`;
}

/* 已答过的题：只读回顾，不重放选项（重放会让人再点一遍、偷偷重复计分） */
function reviewPickText(q, picked) {
  if (!q || picked == null) return '';
  if (q.type === 'q4') {
    const o = (q.opts || []).find(x => x.id === picked);
    return o ? (o.korean + '　' + o.chinese) : '';
  }
  if (q.type === 'conj') return picked;
  return '';
}

function renderQuizReview() {
  const rec = Ses.rec[Ses.i];
  if (!rec) return renderQuizBody();          // 理论上不会走到
  const w = Ses.cur, q = rec.quiz, ok = rec.correct;
  const isMatch = q && q.type === 'match';
  /* 续学接上的回顾卡只有精简版 quiz（没有选项表），当时选的那一项文字
     得一起存下来，否则「你的选择」那行会空掉。 */
  const picked = isMatch ? '' : (rec.pickedText || reviewPickText(q, rec.picked));
  const ans = isMatch
    ? '四组配对完成'
    : (q && q.type === 'conj' ? q.answerForm : (w.korean + '　' + w.chinese));

  return `
  <div class="study-body center">
    <div class="q-stem" style="padding-bottom:18px">
      <div class="q-tag">第 ${Ses.i + 1} 题 · 已作答</div>
      <div class="big kr">${esc(w.korean)}</div>
      <div style="font-size:14px;color:var(--muted);margin-top:8px">
        ${esc(w.chinese)}<span class="pill" style="margin-left:8px">${esc(w.pos)}</span>
      </div>
    </div>
    <div class="feedback ${ok ? 'good' : 'bad'}" style="width:100%">
      <div class="fb-line">${ok ? '✓ 当时答对了' : '✕ 当时答错了'}</div>
      ${picked ? '<div class="fb-detail kr">你的选择：' + esc(picked) + '</div>' : ''}
      <div class="fb-detail kr">正确答案：${esc(ans)}</div>
    </div>
    <div class="study-actions g2" style="margin-top:16px">
      <button class="btn btn-ghost" data-slide="-1"${Ses.i === 0 ? ' disabled style="opacity:.4"' : ''}>← 上一题</button>
      <button class="btn btn-primary" data-slide="1">${Ses.i >= Ses.queue.length - 1 ? '看结果 →' : '下一题 →'}</button>
    </div>
    <div class="study-swipetip" style="padding-top:10px">${HAS_TOUCH ? '左滑下一题　·　右滑上一题' : '← 上一题　·　→ 下一题'}</div>
  </div>`;
}

/* 这一轮答错的词。单独用 Ses.miss 记，不读 Ses.rec ——
   rec 还兼着「这题答过没有 → 只读回顾」的判断，快速自评塞进去会走坏回顾卡。 */
function resultWrongIds() {
  return (Ses.miss || []).slice();
}

function noteMiss(id) {
  if (!id) return;
  Ses.miss = Ses.miss || [];
  if (Ses.miss.indexOf(id) < 0) Ses.miss.push(id);
}

function renderResult() {
  const s = Ses.stats;
  const wrongIds = resultWrongIds();
  const total = s.right + s.wrong;
  const pct = total ? Math.round(s.right / total * 100) : 0;

  // 纯背不判对错（每张都算过），显示「正确率 100%」纯属误导。
  // 换成这一轮到底新学了几个、复习了几个 —— 这才是用户想确认的东西。
  if (Ses.kind === 'pure') {
    const newN = s.newN || 0, revN = s.revN || 0;
    return `
  <div class="study-body" style="justify-content:center;justify-content:safe center;text-align:center">
    <div style="font-size:54px;font-weight:650;letter-spacing:-.03em;color:var(--accent)">${total}</div>
    <div style="color:var(--muted);font-size:13.5px;letter-spacing:.08em;margin-top:6px">这一轮过了 ${total} 个词</div>
    <div class="stat-grid" style="margin-top:30px">
      <div class="sg card"><div class="n" style="color:var(--accent)">${newN}</div><div class="l">新学</div></div>
      <div class="sg card"><div class="n">${revN}</div><div class="l">复习</div></div>
    </div>
    <div style="margin-top:22px;font-size:12.5px;line-height:1.75;color:var(--muted)">
      纯背不判对错，翻过就算过了一遍。<br>这些词的下次复习时间已经排好了，到日子会自己回来。
    </div>
    <button class="btn btn-primary btn-block mainbtn" data-ses="close">完成</button>
  </div>`;
  }

  /* 快速自评：一张卡上韩文和中文同时摆着，点的是「我认得这个词」，
     不是「我答对了这道题」。照搬测验那套「正确率」，结果就是每张都点「认识」
     时给出一个 100% —— 看着像满分，其实一道题都没考。
     换成自评的口径：标了几个「认识」、几个「不认识」。 */
  if (s.selfN && !s.quizN) {
    return `
  <div class="study-body" style="justify-content:center;justify-content:safe center;text-align:center">
    <div style="font-size:54px;font-weight:650;letter-spacing:-.03em;color:var(--accent)">${s.right}</div>
    <div style="color:var(--muted);font-size:13.5px;letter-spacing:.08em;margin-top:6px">个词标了「认识」</div>
    <div class="stat-grid" style="margin-top:30px">
      <div class="sg card"><div class="n" style="color:var(--accent)">${s.right}</div><div class="l">认识</div></div>
      <div class="sg card"><div class="n" style="color:${s.wrong ? 'var(--warn)' : 'var(--muted)'}">${s.wrong}</div><div class="l">不认识</div></div>
    </div>
    <div style="margin-top:22px;font-size:12.5px;line-height:1.75;color:var(--muted)">
      自评不判对错，只看你记不记得。<br>标「认识」的按记住排了下次复习，标「不认识」的很快会再出现。
    </div>
    ${wrongIds.length ? `<button class="btn btn-primary btn-block" style="margin-top:26px" data-reswrong="1">只练这次不认识的 ${wrongIds.length} 个</button>` : ''}
    <button class="btn ${wrongIds.length ? 'btn-ghost' : 'btn-primary'} btn-block${wrongIds.length ? '' : ' mainbtn'}" style="margin-top:${wrongIds.length ? 12 : 26}px" data-ses="close">完成</button>
  </div>`;
  }

  /* 一题都没答的时候，「0%」不能摆到正中间 —— 那读起来是「全错了」，
     实际是一道都没答（测验题被一路跳过，或者一直点「跳过」）。
     这种情况该说的是「跳过了多少个」，别硬给一个评分。 */
  if (!total) {
    const n = Ses.queue.length;
    return `
  <div class="study-body" style="justify-content:center;justify-content:safe center;text-align:center">
    <div style="font-size:54px;font-weight:650;letter-spacing:-.03em;color:var(--muted)">${n}</div>
    <div style="color:var(--muted);font-size:13.5px;letter-spacing:.08em;margin-top:6px">个词跳过了测验</div>
    <div style="margin-top:22px;font-size:12.5px;line-height:1.75;color:var(--muted)">
      没答题就不算正确率。<br>跳过的词这次不算过，下一轮还会出现。
    </div>
    ${Ses.kind === 'test' ? `<div style="margin-top:14px;font-size:12px;line-height:1.7;color:var(--muted)">这是测验，<b>不写入复习进度</b>。</div>` : ''}
    <button class="btn btn-primary btn-block mainbtn" data-ses="close">完成</button>
  </div>`;
  }

  const skipped = Math.max(0, Ses.queue.length - total);
  return `
  <div class="study-body" style="justify-content:center;justify-content:safe center;text-align:center">
    <div style="font-size:54px;font-weight:650;letter-spacing:-.03em;color:var(--accent)">${pct}%</div>
    <div style="color:var(--muted);font-size:13.5px;letter-spacing:.08em;margin-top:6px">正确率</div>
    <div class="stat-grid" style="margin-top:30px">
      <div class="sg card"><div class="n">${total}</div><div class="l">本次题数</div></div>
      <div class="sg card"><div class="n" style="color:var(--ok)">${s.right}</div><div class="l">答对</div></div>
      <div class="sg card"><div class="n" style="color:var(--warn)">${s.wrong}</div><div class="l">答错</div></div>
    </div>
    ${skipped ? `<div style="margin-top:14px;font-size:12.5px;color:var(--muted)">另有 ${skipped} 个词滑过去了，没算进正确率，下次还会出现</div>` : ''}
    ${Ses.kind === 'test' ? `<div style="margin-top:14px;font-size:12px;line-height:1.7;color:var(--muted)">这是测验，只统计正确率、<b>不写入复习进度</b>。<br>想让这批词进记忆队列，用「开始背词」或「快速自评」。</div>` : ''}
    ${wrongIds.length ? `<button class="btn btn-primary btn-block" style="margin-top:30px" data-reswrong="1">只练这次错的 ${wrongIds.length} 个</button>` : ''}
    <button class="btn ${wrongIds.length ? 'btn-ghost' : 'btn-primary'} btn-block${wrongIds.length ? '' : ' mainbtn'}" style="margin-top:${wrongIds.length ? 12 : 34}px" data-ses="close">完成</button>
  </div>`;
}

function bindStudy() {
  const box = $('#study-wrap');
  box.querySelectorAll('[data-act]').forEach(b => {
    b.onclick = () => {
      const a = b.dataset.act;
      if (a === 'flip') { flipToBack(); }
      if (a === 'next-pure') {
        // 兜底：万一这一张是从别的路径翻到背面的（手势、旧缓存页面），
        // 也不能让它在「下一个」时被白白跳过。
        if (!Ses.marked) markPure();
        Ses.i++; nextCard();
      }
      // 以前传 0，可 FSRS 的 Again 是 1：rating 0 取不到排期，等于「什么都没发生」，
      // 还会走到 grade() 里 else 分支把错题计数减 1。点「不认识」必须按 Again 算。
      if (a === 'unknown') { answer(R.Again); }
      if (a === 'known') { Ses.phase = 'quiz'; Ses.quiz = buildQ4(Ses.cur, 'k2z'); renderStudy(); }
      if (a === 'known-fast') { answer(3); }
      if (a === 'note') { openNote(Ses.cur.id); }
      if (a === 'star') { openStar(Ses.cur.id); }
      if (a === 'skip') { quizSlide(1); }
    };
  });
  box.querySelectorAll('[data-ses]').forEach(b => { b.onclick = () => { if (b.dataset.ses === 'close') endSession(); }; });
  // 结算页「只练这次错的」：先把 id 抄出来再开会话，startSession 会重置 Ses.rec
  const rw = box.querySelector('[data-reswrong]');
  if (rw) rw.onclick = () => {
    const ids = resultWrongIds();
    if (!ids.length) { toast('这次没有答错的'); return; }
    startSession('hist', ids);
  };
  box.querySelectorAll('.opt').forEach(b => { b.onclick = () => pickOption(b); });
  box.querySelectorAll('.match-grid .m').forEach(b => { b.onclick = () => tapMatch(b); });
  box.querySelectorAll('[data-slide]').forEach(b => {
    b.onclick = () => quizSlide(Number(b.dataset.slide));
  });

  const mt = box.querySelector('[data-mode-tgl]');
  if (mt) mt.onclick = () => {
    const nx = DB.settings.mode === 'quick' ? 'classic' : 'quick';
    DB.settings.mode = nx; save();
    Ses.quiz = null;
    Ses.phase = nx === 'quick' ? 'quick' : (Ses.kind === 'pure' ? 'front' : 'front');
    renderStudy();
  };

  // 卡片手势：双击任意位置发音 / 长按复制 / 正面单击翻面
  const card = box.querySelector('.flashcard');
  if (card && card.dataset.say) {
    let tapT = null, lp = null;
    const fire = () => playSrc(card.dataset.say, null, card.dataset.saytext || '');
    card.addEventListener('click', e => {
      if (e.target.closest('[data-play]')) return;
      if (card.dataset.lp === '1') { card.dataset.lp = ''; return; }
      if (card.dataset.flip !== '1') return;
      if (tapT) { clearTimeout(tapT); tapT = null; fire(); return; }
      tapT = setTimeout(() => { tapT = null; flipToBack(); }, 230);
    });
    card.addEventListener('dblclick', e => {
      if (e.target.closest('[data-play]')) return;
      if (tapT) { clearTimeout(tapT); tapT = null; }
      fire();
    });
    card.addEventListener('pointerdown', () => {
      lp = setTimeout(() => {
        lp = null; card.dataset.lp = '1';
        const t = card.dataset.copy || '';
        if (navigator.clipboard && t) navigator.clipboard.writeText(t).catch(() => {});
        toast('已复制 ' + t);
      }, 560);
    });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev =>
      card.addEventListener(ev, () => { if (lp) { clearTimeout(lp); lp = null; } }));
  }
}

/* 答完题之后把「继续 / 下一题」滚进可视区。
   反馈卡比选项高，小屏上这枚按钮会被挤出滚动区（360×640 实测：按钮底边 648，
   视口只有 640），用户看得见「✓ 正确」却够不到按钮，或者只点到被裁掉的一条边 ——
   就是一句「答完 → 下一题点不动」。
   block:'nearest' 只保证按钮压到容器边上，下面那层 padding 还是被切掉；
   按钮本来就是最后一块内容，直接滚到底更干净。 */
function revealNext(btn) {
  if (!btn) return;
  requestAnimationFrame(() => {
    const body = btn.closest && btn.closest('.study-body');
    try {
      if (body && body.scrollTo) body.scrollTo({ top: body.scrollHeight, behavior: 'smooth' });
      else btn.scrollIntoView({ block: 'nearest' });
    } catch (e) {
      try { btn.scrollIntoView({ block: 'nearest' }); } catch (e2) {}
    }
  });
}

function pickOption(btn) {
  if (btn.classList.contains('locked')) return;
  const q = Ses.quiz;
  const qt = btn.parentElement.dataset.qt;
  const opts = Array.prototype.slice.call(btn.parentElement.querySelectorAll('.opt'));
  opts.forEach(o => o.classList.add('locked'));

  let correct = false;
  if (qt === 'conj') {
    correct = btn.dataset.opt === q.answerForm;
    opts.forEach(o => {
      if (o.dataset.opt === q.answerForm) o.classList.add('right');
    });
    if (!correct) btn.classList.add('wrong');
    opts.forEach(o => { if (!o.classList.contains('right') && !o.classList.contains('wrong')) o.classList.add('dim'); });
  } else {
    correct = btn.dataset.opt === q.answerId;
    opts.forEach(o => {
      if (o.dataset.opt === q.answerId) o.classList.add('right');
    });
    if (!correct) btn.classList.add('wrong');
    opts.forEach(o => { if (!o.classList.contains('right') && !o.classList.contains('wrong')) o.classList.add('dim'); });
  }

  Ses.rec[Ses.i] = { quiz: q, correct, picked: btn.dataset.opt };
  if (!correct) noteMiss(Ses.cur.id);
  const sk = $('#study-wrap [data-act="skip"]');
  if (sk) sk.remove();                       // 答完了就没有「跳过」可点
  if (correct) Ses.stats.right++; else Ses.stats.wrong++;
  Ses.stats.quizN = (Ses.stats.quizN || 0) + 1;   // 这一轮里有「真做过题」
  if (Ses.kind !== 'test') {
    const before = progOf(Ses.cur.id);
    const isFirstTouch = !before || before.state === ST.New;
    grade(Ses.cur.id, correct ? R.Good : R.Again);
    bumpLog(isFirstTouch ? 'new' : 'review', Ses.cur.id, !correct);
  }

  // 反馈
  const slot = $('#fb-slot');
  if (slot) {
    const w = Ses.cur;
    const detail = correct
      ? '<div class="fb-detail kr">' + esc(w.korean) + '　' + esc(w.chinese) + '　·　下次复习：' + esc(intervalText(w.id)) + '</div>'
      : '<div class="fb-detail kr">正确答案：' + esc(w.korean) + '　' + esc(w.chinese) + '</div>';
    slot.innerHTML = '<div class="feedback ' + (correct ? 'good' : 'bad') + '">' +
      '<div class="fb-line">' + (correct ? '✓ 正确' : '✕ 答错了') + '</div>' + detail + '</div>' +
      '<button class="btn btn-primary btn-block" style="margin-top:12px" data-next="1">继续</button>';
    /* 这里不再挂 onclick：走文件后面的 #fb-slot [data-next] 事件委托，
       DOM 重建也不会把它变成一枚点不动的死按钮。按钮露不露得出来交给 revealNext。 */
    revealNext(slot.querySelector('[data-next]'));
  }
  if (correct) {
    const stamp = Ses.stamp;                 // 用户中途滑走就作废这次自动跳转
    setTimeout(() => {
      if (Ses.on && Ses.stamp === stamp && Ses.quiz === q) { Ses.i++; nextCard(); }
    }, 1100);
  }
}

function tapMatch(btn) {
  const q = Ses.quiz;
  if (!q || q.type !== 'match' || q.done >= 4) return;
  if (btn.classList.contains('done')) return;
  const side = btn.dataset.side;

  if (q.pick && q.pick.el === btn) {                 // 再点自己 = 取消
    btn.classList.remove('sel'); q.pick = null; return;
  }
  if (q.pick && q.pick.side === side) {              // 同侧改选
    q.pick.el.classList.remove('sel');
    q.pick = null;
  }
  if (!q.pick) {
    q.pick = { side, id: btn.dataset.oid, el: btn };
    btn.classList.add('sel');
    return;
  }

  const a = q.pick, oid = btn.dataset.oid;
  a.el.classList.remove('sel');
  q.pick = null;

  if (a.id === oid) {
    a.el.classList.add('done'); btn.classList.add('done');
    // 记在数据上，滑走再滑回来才能把已配对的状态重新画出来
    q.left.concat(q.right).forEach(t => { if (t.id === oid) t.done = true; });
    q.done++;
    const el = $('#mk-left'); if (el) el.textContent = 4 - q.done;
    if (q.done >= 4) {
      const h = $('#mk-hint');
      if (h) h.innerHTML = q.miss ? '全部配对完成（过程中有错）' : '全部配对完成';
      finishMatch();
    }
  } else {
    q.miss = true;                                  // 任一组配错，本次判为没记住
    a.el.classList.add('err'); btn.classList.add('err');
    setTimeout(() => { a.el.classList.remove('err'); btn.classList.remove('err'); }, 380);
  }
}

function finishMatch() {
  const q = Ses.quiz, w = Ses.cur;
  const ok = !q.miss;
  Ses.rec[Ses.i] = { quiz: q, correct: ok, picked: null };
  if (!ok) noteMiss(w.id);
  const sk = $('#study-wrap [data-act="skip"]');
  if (sk) sk.remove();
  if (ok) Ses.stats.right++; else Ses.stats.wrong++;
  if (Ses.kind !== 'test') {
    const before = progOf(w.id);
    grade(w.id, ok ? R.Good : R.Again);
    bumpLog(!before || before.state === ST.New ? 'new' : 'review', w.id, !ok);
    playSrc(URLS.word(w.id));
  }
  const slot = $('#fb-slot');
  if (!slot) return;
  slot.innerHTML = '<div class="feedback ' + (ok ? 'good' : 'bad') + '">' +
    '<div class="fb-line">' + (ok ? '✓ 四组全对' : '✕ 配对时出过错') + '</div>' +
    '<div class="fb-detail kr">' + esc(w.korean) + '　' + esc(w.chinese) +
    (ok ? '　·　下次复习：' + esc(intervalText(w.id)) : '') + '</div></div>' +
    '<button class="btn btn-primary btn-block" style="margin-top:12px" data-next="1">继续</button>';
  /* 连连看答完之后同理：八块牌面 + 反馈卡在手机上很容易把「继续」顶出可视区 */
  revealNext(slot.querySelector('[data-next]'));
  if (ok) {
    const stamp = Ses.stamp;
    setTimeout(() => { if (Ses.on && Ses.stamp === stamp && Ses.quiz === q) { Ses.i++; nextCard(); } }, 1500);
  }
}

function markPure() {
  if (Ses.marked) return;
  const w = Ses.cur;
  const before = progOf(w.id);
  const isNew = !before || before.state === ST.New;
  grade(w.id, R.Good);
  /* 兜底：FSRS 遇到不干净的卡片（due 是坏日期、state 是怪值）会静默不推进，
     结果是进度写了、state 还停在 New。下次 freshWords() 又把这张塞回来 ——
     用户看到的就是「这个明明背过了，怎么又来了」。
     纯背本来就不在意排期精不精细，只要求「今天过了一遍」这个事实被记住。 */
  const after = DB.progress[w.id];
  if (after && after.state === ST.New) {
    after.state = ST.Review;
    after.due = Date.now() + 86400000;
    after.stability = Math.max(0.4, after.stability || 0.4);
    after.scheduled_days = 1;
    after.reps = (after.reps || 0) + 1;
    after.last_review = Date.now();
    if (!after.ko) after.ko = w.korean;
  }
  bumpLog(isNew ? 'new' : 'review', w.id);
  Ses.stats.right++;
  Ses.stats.newN = (Ses.stats.newN || 0) + (isNew ? 1 : 0);
  Ses.stats.revN = (Ses.stats.revN || 0) + (isNew ? 0 : 1);
  Ses.marked = true;
}

/* 翻到背面。纯背模式下「翻面」就等于「这一张过了一遍」——
   以前只有点「翻面看释义」那个按钮才调 markPure()，可卡片上明写着「轻点翻面」，
   绝大多数人是点卡片翻的，于是整轮下来一条进度都没记，下次当然还是同一批词。 */
function flipToBack() {
  if (Ses.phase !== 'front') return;
  if (Ses.kind === 'pure') markPure();
  Ses.phase = 'back';
  renderStudy();
  autoReadBack(Ses.cur);
}

function answer(rating) {
  const w = Ses.cur;
  if (Ses.kind !== 'test') {
    const before = progOf(w.id);
    grade(w.id, rating);
    bumpLog(!before || before.state === ST.New ? 'new' : 'review', w.id, rating === R.Again);
  }
  Ses.stats.right += (rating >= 3 ? 1 : 0);
  Ses.stats.wrong += (rating < 3 ? 1 : 0);
  /* 走 answer 的都是「翻面之后自己判断认不认识」，没有做题这一步。
     结算页要靠这个数决定说「正确率」还是说「标了几个认识」。 */
  Ses.stats.selfN = (Ses.stats.selfN || 0) + 1;
  if (rating < 3) noteMiss(w.id);
  Ses.i++;
  nextCard();
}

function showSummary() {
  Ses.phase = 'result';
  clearSessionPoint();         // 走完了就不用续了
  renderStudy();
}

/* 笔记 / 收藏 */
function openNote(id) {
  const w = word(id);
  const cur = (DB.notes[id] || []).map(n => n.text).join('\n');
  const txt = prompt('为「' + w.korean + '　' + w.chinese + '」写笔记：', cur);
  if (txt === null) return;
  if (!txt.trim()) { delete DB.notes[id]; save(); toast('已清除笔记'); return; }
  DB.notes[id] = [{ text: txt.trim(), ts: Date.now() }];
  save(); toast('笔记已保存');
  if (Ses.on) renderStudy();
}
function toggleMaster(id) {
  let p = DB.progress[id];
  if (!p) { p = emptyProg(); DB.progress[id] = p; }
  p.mastered = !p.mastered;
  save();
  toast(p.mastered ? '已标记掌握，不再进复习' : '已移回学习队列');
  if (Ses.on) renderStudy(); else render();
}

function openStar(id) {
  const p = DB.progress[id] || emptyProg();
  p.starred = !p.starred;
  DB.progress[id] = p;
  save();
  toast(p.starred ? '已加入生词本' : '已移出生词本');
  if (Ses.on) renderStudy();
}

/* ==================== 字母 ==================== */
let alphaTab = 'cons';
let alphaSel = null;
let buildL = 0, buildV = 0, buildT = 0;

function viewAlpha() {
  const L = DATA.letters;
  let inner = '';

  if (alphaTab === 'cons' || alphaTab === 'vowels' || alphaTab === 'batchim') {
    const list = alphaTab === 'cons' ? L.consonants : alphaTab === 'vowels' ? L.vowels : L.batchim;
    const typeKey = alphaTab === 'cons' ? 'L' : alphaTab === 'vowels' ? 'V' : 'T';
    inner = `<div class="letter-grid">
      ${list.map(x => `<button class="letter-cell ${alphaSel === typeKey + x.index ? 'on' : ''}" data-lt="${typeKey}" data-li="${x.index}">
        <div class="ch kr">${esc(x.char || '∅')}</div>
        <div class="rm">${esc(alphaTab === 'batchim' ? (x.char ? '받침' : '开音节') : x.roman)}</div>
      </button>`).join('')}
    </div>
    <div id="letter-detail"></div>`;
  } else if (alphaTab === 'build') {
    const outChar = String.fromCharCode(0xAC00 + (buildL * 21 + buildV) * 28 + buildT);
    inner = `
    <div class="builder card">
      <div class="out kr">${outChar}</div>
      <div class="out-roman" id="build-roman"></div>
      <div style="margin-top:6px">${spk(URLS.syl(buildL, buildV), 34)}</div>
      <div class="ctrl">
        <div>
          <div class="lab">初声 · 辅音 (19)</div>
          <div class="chips">${L.lOrder.map((c, i) => `<button class="chip kr ${buildL === i ? 'on' : ''}" data-b="L" data-i="${i}">${c}</button>`).join('')}</div>
        </div>
        <div>
          <div class="lab">中声 · 元音 (21)</div>
          <div class="chips">${L.vOrder.map((c, i) => `<button class="chip kr ${buildV === i ? 'on' : ''}" data-b="V" data-i="${i}">${c}</button>`).join('')}</div>
        </div>
        <div>
          <div class="lab">终声 · 收音 (28)</div>
          <div class="chips">${L.tOrder.map((c, i) => `<button class="chip kr ${buildT === i ? 'on' : ''} ${i === 0 ? 'none' : ''}" data-b="T" data-i="${i}">${c || '无'}</button>`).join('')}</div>
        </div>
      </div>
      <div style="font-size:12px;color:var(--muted);margin-top:16px;line-height:1.6;text-align:left">
        提示：带收音的音节，其发音会因音变规则变化。此处播放的是<b>无收音</b>版本，收音发音请到「收音」页单独听。
      </div>
    </div>`;
  } else {
    // 音节表
    inner = `<div class="syl-table"><table>
      <tr><th></th>${L.vOrder.map(v => `<th class="kr" style="font-size:14px">${v}</th>`).join('')}</tr>
      ${L.lOrder.map((c, li) => `<tr><td class="head kr">${c}</td>${L.vOrder.map((v, vi) => {
        const s = String.fromCharCode(0xAC00 + (li * 21 + vi) * 28);
        return `<td class="kr" data-syl="${li},${vi}">${s}</td>`;
      }).join('')}</tr>`).join('')}
    </table></div>
    <div style="font-size:12px;color:var(--muted);margin-top:10px;line-height:1.7">
    共 399 个无收音音节（19 辅音 × 21 元音）<br>
    左右滑动表格查看全部 · 点击任意格听标准发音
  </div>`;
  }

  return `
  <div class="tabs">
    ${[['cons', '辅音 19'], ['vowels', '元音 21'], ['batchim', '收音 28'], ['build', '构字器'], ['table', '音节表']]
      .map(([k, n]) => `<button class="${alphaTab === k ? 'on' : ''}" data-tab="${k}">${n}</button>`).join('')}
  </div>
  ${inner}`;
}

function bindAlpha() {
  document.querySelectorAll('[data-tab]').forEach(b => {
    b.onclick = () => { alphaTab = b.dataset.tab; alphaSel = null; render(); };
  });
  document.querySelectorAll('[data-lt]').forEach(b => {
    b.onclick = () => {
      const t = b.dataset.lt, i = +b.dataset.li;
      alphaSel = t + i;
      playSrc(URLS.letter(t, i), b);
      renderDetail(t, i);
      document.querySelectorAll('.letter-cell').forEach(c => c.classList.toggle('on', c === b));
    };
  });
  document.querySelectorAll('[data-b]').forEach(b => {
    b.onclick = () => {
      const k = b.dataset.b, i = +b.dataset.i;
      if (k === 'L') buildL = i; else if (k === 'V') buildV = i; else buildT = i;
      render();
    };
  });
  document.querySelectorAll('[data-syl]').forEach(td => {
    td.onclick = () => {
      const [l, v] = td.dataset.syl.split(',').map(Number);
      playSrc(URLS.syl(l, v), td);
    };
  });
  updateBuildRoman();
}

function renderDetail(typeKey, idx) {
  const L = DATA.letters;
  let item, title;
  if (typeKey === 'L') { item = L.consonants.find(x => x.index === idx); title = '辅音'; }
  else if (typeKey === 'V') { item = L.vowels.find(x => x.index === idx); title = '元音'; }
  else { item = L.batchim.find(x => x.index === idx); title = '收音'; }
  const box = document.getElementById('letter-detail');
  if (!box || !item) return;
  const isB = typeKey === 'T';
  box.innerHTML = `
  <div class="card letter-detail">
    <div class="hd">
      <div class="ch kr">${esc(item.char || '∅')}</div>
      <div class="meta">
        <div class="nm kr">${esc(isB ? (item.char ? '代表收音 ' + item.char : '开音节') : item.name)}</div>
        <div class="rb">${esc(isB ? '' : (title + ' · 罗马音 ' + item.roman))}</div>
      </div>
      ${spk(URLS.letter(typeKey, idx), 40)}
    </div>
    <div class="hint">${esc(item.hint)}</div>
  </div>`;
}
function updateBuildRoman() {
  const el = document.getElementById('build-roman');
  if (el) {
    const L = DATA.letters;
    const c = L.consonants.find(x => x.index === buildL);
    const v = L.vowels.find(x => x.index === buildV);
    el.textContent = (c ? c.roman : '') + ' + ' + (v ? v.roman : '') + (buildT ? ' + 받침' : '');
  }
}

/* ==================== 词典 ==================== */
let dictQ = '';
const SEARCH_MAX = 100;
function searchWords() {
  const q = dictQ.trim();
  if (!q) return { list: [], total: 0 };
  const low = q.toLowerCase();
  const all = DATA.words.filter(w =>
    w.korean.includes(q) || w.chinese.includes(q) ||
    (w.romanization || '').toLowerCase().includes(low));
  return { list: all.slice(0, SEARCH_MAX), total: all.length };
}
function searchHeading(total) {
  return '搜索结果 ' + total + ' 条' + (total > SEARCH_MAX ? '（显示前 ' + SEARCH_MAX + '，再输一个字缩小范围）' : '');
}

function viewDict() {
  const q = dictQ.trim().toLowerCase();
  let list, heading;
  if (q) {
    const r = searchWords();
    list = r.list;
    heading = searchHeading(r.total);
  } else {
    const touched = DATA.words.filter(w => DB.progress[w.id]);
    const rest = DATA.words.filter(w => !DB.progress[w.id]);
    list = shuffle(touched).slice(0, 12).concat(shuffle(rest).slice(0, 18));
    heading = touched.length ? '最近在学 · 推荐' : '随便看看';
  }
  return `
  <div class="search-bar">${ICON.search}
    <input id="dict-input" placeholder="输入韩文或中文查词" value="${esc(dictQ)}" autocomplete="off">
  </div>
  <div class="sec-title">${heading}</div>
  <div class="card">
    ${list.length ? list.map(w => `
      <div class="row click" data-entry="${w.id}">
        <div class="r-main">
          <div class="r-title kr" style="font-size:17px">${esc(w.korean)}</div>
          <div class="r-sub">${esc(w.chinese)}　·　${esc(w.pos)}${w.topik ? '　·　TOPIK ' + w.topik : ''}</div>
        </div>
        ${statePill(w)}${ICON.chev}
      </div>`).join('') : '<div class="empty"><div class="ic">∅</div><div class="t">没有匹配的单词</div></div>'}
  </div>`;
}

function viewEntry(id) {
  const w = word(id);
  if (!w) return '<div class="empty">词条不存在</div>';
  const cj = DATA.conj[id];
  const p = progOf(id);
  const exs = w.examples || [];
  // 「我明明学过了」——把轨迹摊开给他看：哪天开始学的、最近一次复习、错过几次、下次什么时候回来
  const firstDay = p ? firstLearnDay(id) : null;
  const lastRevDay = p && p.last_review ? dayStr(p.last_review) : null;
  const lastMiss = p && p.wrong > 0 ? lastMissDay(id) : null;

  let conjHtml = '';
  if (cj) {
    const groups = [
      ['时态与人称阶', r => r.tag.indexOf('해요체') >= 0 || r.tag.indexOf('합니다체') >= 0 || r.tag.indexOf('해체') >= 0],
      ['定语形（관형형）', r => r.tag.indexOf('관형형') >= 0],
      ['连接与条件', r => r.tag.indexOf('-') === 0 || r.tag.indexOf('-(으)') === 0],
    ];
    conjHtml = groups.map(([gname, fn]) => {
      const rows = cj.rows.map((r, i) => ({ r, i })).filter(x => fn(x.r));
      if (!rows.length) return '';
      return `<tr class="grp"><td colspan="3">${gname}</td></tr>` + rows.map(({ r, i }) => `
        <tr><td class="lbl">${esc(r.label)}</td><td class="val kr">${esc(r.form)}</td>
        <td class="act">${spk(URLS.conj(id, i), 26, null, r.form)}</td></tr>`).join('');
    }).join('');
  }

  return `
  <div class="entry-hd">
    <div style="display:flex;align-items:flex-start;gap:14px">
      <div style="flex:1">
        <div class="ko kr">${esc(w.korean)}</div>
        <div class="meta">
          <span class="pill acc">${esc(w.pos)}</span>
          ${w.topik ? '<span class="pill">TOPIK ' + w.topik + '</span>' : ''}
          ${w.irregular && w.irregular !== 'none' ? '<span class="pill warn">' + esc(w.irregular) + ' 不规则</span>' : ''}
          ${statePill(w)}
        </div>
      </div>
      ${spk(URLS.word(id), 44, null, w.korean)}
    </div>
    <div class="zh">${esc(w.chinese)}</div>
  </div>

  ${(() => {
    const hs = homographs(w);
    if (!hs.length) return '';
    return `<div class="sec-title">同形词 · 另有 ${hs.length} 义</div>
    <div class="card">
      ${hs.map(x => `<div class="row click" data-entry="${x.id}">
        <div class="r-main">
          <div class="r-title kr">${esc(x.korean)} <span class="homo-tag">${esc(x.pos)}</span></div>
          <div class="r-sub">${esc(x.chinese)}</div>
        </div>${ICON.chev}</div>`).join('')}
    </div>
    <div class="lib-hint" style="margin-top:8px">同一个写法、不同意思。背的时候只出一条，点开能看另一个义项。</div>`;
  })()}

  <div class="sec-title">例句${exs.length > 1 ? ' · ' + exs.length + ' 条' : ''}</div>
  ${exs.length ? `<div class="card">
    ${exs.map((e, i) => `
    <div class="ex-item" data-play="${esc(URLS.sent(id, i + 1))}">
      <div class="ex-top">
        <div style="flex:1">
          <div class="ex-ko kr">${exSentenceHtml(e.ko)}</div>
          <div class="ex-zh">${esc(e.zh)}</div>
        </div>
        <span class="ex-lv ${e.level === 1 ? 'l1' : ''}">${['', '初', '中', '高'][e.level || 1]}</span>
        ${spk(URLS.sent(id, i + 1), 28, null, e.ko)}
      </div>
    </div>`).join('')}
  </div>` : '<div class="card" style="padding:16px 18px;color:var(--muted);font-size:13px">这条例句还没配</div>'}

  ${cj ? `<div class="sec-title">变位表</div>
  <div class="card collapse" id="conj-box">
    <div class="collapse-hd" data-toggle="conj-box">
      <span class="ch-t">15 种变位形式</span>
      <span class="pill acc">${esc(w.pos)}</span>
      ${ICON.chev}
    </div>
    <div class="collapse-body"><div class="inner" style="padding-top:2px">
      <table class="conj-table">${conjHtml}</table>
    </div></div>
  </div>` : (['动词', '形容词', '补助谓词'].includes(w.pos))
  ? `<div class="sec-title">变位表</div>
  <div class="card" style="padding:14px 18px">
    <div class="conj-none">这条来自官方词表，原始数据没标不规则类型。硬算会得出
    错误形式（比如 모르다 会算成 모르어요），所以这里不出表。</div>
  </div>` : ''}

  <div class="sec-title">操作</div>
  <div class="card">
    <div class="row click" data-star="${id}"><div class="r-main"><div class="r-title">${p && p.starred ? '★ 已在生词本' : '☆ 加入生词本'}</div></div><span class="tgl${p && p.starred ? ' on' : ''}"></span></div>
    <div class="row click" data-master="${id}"><div class="r-main"><div class="r-title">${p && p.mastered ? '↩ 取消已掌握' : '✓ 标记为已掌握'}</div><div class="r-sub">${p && p.mastered ? '会重新进入复习队列' : '不再出现在学习与复习里'}</div></div><span class="tgl${p && p.mastered ? ' on' : ''}"></span></div>
    <div class="row click" data-note="${id}"><div class="r-main"><div class="r-title">我的笔记</div><div class="r-sub">${(DB.notes[id] || []).map(n => esc(n.text)).join(' / ') || '暂无'}</div></div>${ICON.chev}</div>
    ${p ? `<div class="row"><div class="r-main"><div class="r-title">学习状态</div><div class="r-sub">复习 ${p.reps} 次　遗忘 ${p.lapses} 次　难度 ${p.difficulty.toFixed(1)}</div></div></div>
    <div class="row"><div class="r-main"><div class="r-title">下次复习</div></div><div class="r-val">${esc(intervalText(id))}</div></div>
    <div class="row"><div class="r-main"><div class="r-title">首次学习</div></div><div class="r-val">${firstDay ? esc(dayLabel(firstDay)) + '　' + esc(relDay(firstDay)) : '—'}</div></div>
    <div class="row"><div class="r-main"><div class="r-title">最近复习</div></div><div class="r-val">${lastRevDay ? esc(relDay(lastRevDay)) : '—'}</div></div>
    ${p.wrong > 0 ? `<div class="row"><div class="r-main"><div class="r-title">最近答错</div><div class="r-sub">累计错 ${p.wrong} 次</div></div><div class="r-val">${lastMiss ? esc(relDay(lastMiss)) : '—'}</div></div>` : ''}` : ''}
  </div>`;
}

/* ==================== 列表 ==================== */
let listLimit = 80, listKind = '', starOpen = false;

/* 列表里的一行。几个列表共用一份，免得各写一遍慢慢长歪。 */
function wRowHtml(w, kind, missOf) {
  const p = DB.progress[w.id] || {};
  const sub = esc(w.chinese)
    + (p.wrong ? '　·　错 ' + p.wrong + ' 次' : '')
    + (missOf && missOf[w.id] ? '　·　最近错 ' + relDay(missOf[w.id]) : '');
  return `<div class="row">
        <div class="r-main click" data-entry="${w.id}">
          <div class="r-title kr" style="font-size:16px">${esc(w.korean)}</div>
          <div class="r-sub">${sub}</div>
        </div>
        ${statePill(w)}
        ${kind === 'mastered' ? `<button class="pill" data-master="${w.id}" style="cursor:pointer">移回</button>` : ''}
        ${spk(URLS.word(w.id), 28, null, w.korean)}
      </div>`;
}

/* 生词本单独一页：主列表只放「还没学的」，学过的收进折叠区（跟语法页一个路子）。
   标题把两个数都写出来 —— 首页那个数跟「待学」对齐，点进去看到的是同一件事，
   不会出现「写了 3，进来 0 个」；学过的也不会以为自己被删了。 */
function viewStarred() {
  TITLES.list = '生词本';
  const all = starredAll();
  const fresh = all.filter(w => !isWordLearned(w));
  const learnt = all.filter(isWordLearned);
  const shown = fresh.slice(0, listLimit);
  const lshown = learnt.slice(0, listLimit);
  return `
  <div class="sec-title" style="margin-top:16px">生词本 · ${fresh.length} 个待学${learnt.length ? `　·　已学过 ${learnt.length}` : ''}</div>
  ${fresh.length ? `<div class="card">${shown.map(w => wRowHtml(w, 'starred')).join('')}</div>`
    : `<div class="empty"><div class="ic">∅</div>
        <div class="t">${learnt.length ? '收进来的词都学过了' : '这里还是空的'}</div>
        <div class="t">${learnt.length ? '学过的都收在下面，想回看点开就是' : '词条页可以加进来'}</div></div>`}
  ${fresh.length > shown.length ? `<button class="btn btn-ghost btn-block" style="margin-top:14px" data-act="morelist">还有 ${fresh.length - shown.length} 个 · 显示更多</button>` : ''}
  ${learnt.length ? `<div class="g-fold" style="margin-top:18px">
    <button class="g-fold-btn" data-act="starfold">
      <span>✓ 已学过 ${learnt.length} 个</span>
      <span class="g-fold-ar">${starOpen ? '收起' : '展开'}</span>
    </button>
    <div class="card" style="margin-top:9px"${starOpen ? '' : ' hidden'}>${lshown.map(w => wRowHtml(w, 'starred')).join('')}</div>
  </div>` : ''}
  `;
}

function viewList(kind) {
  if (listKind !== kind) { listKind = kind; listLimit = 80; }   // 换列表就回到第一屏
  if (kind === 'starred') return viewStarred();
  const MAP = {
    wrong: ['错题集', w => DB.progress[w.id] && DB.progress[w.id].wrong > 0],
    learned: ['已背单词', w => DB.progress[w.id] && DB.progress[w.id].state !== ST.New],
    learning: ['在学词本', w => DB.progress[w.id] && DB.progress[w.id].state !== ST.New && !DB.progress[w.id].mastered],
    due: ['等待复习', w => DB.progress[w.id] && !DB.progress[w.id].mastered && DB.progress[w.id].due <= Date.now() && DB.progress[w.id].state !== ST.New],
    mastered: ['已掌握', w => DB.progress[w.id] && DB.progress[w.id].mastered],
  };
  const cfg = MAP[kind] || MAP.learned;
  TITLES.list = cfg[0];
  const list = deckWords().filter(cfg[1]);
  if (kind === 'wrong') list.sort((a, b) => DB.progress[b.id].wrong - DB.progress[a.id].wrong);
  const missOf = {};
  if (kind === 'wrong') list.forEach(w => { missOf[w.id] = lastMissDay(w.id); });
  const shown = list.slice(0, listLimit);

  return `
  <div class="sec-title" style="margin-top:16px">${cfg[0]} · ${list.length} 个</div>
  ${list.length ? `<div class="card">${shown.map(w => wRowHtml(w, kind, missOf)).join('')}</div>`
    : `<div class="empty"><div class="ic">∅</div><div class="t">这里还是空的</div></div>`}
  ${list.length > shown.length ? `<button class="btn btn-ghost btn-block" style="margin-top:14px" data-act="morelist">还有 ${list.length - shown.length} 个 · 显示更多</button>` : ''}
  ${kind === 'wrong' && list.length ? `<button class="btn btn-ghost btn-block" style="margin-top:16px" data-act="drill">专项复习错题（${list.length}）</button>` : ''}
  `;
}

/* ==================== 笔记 / 收藏 ==================== */
function viewNotes() {
  const ids = Object.keys(DB.notes).filter(id => word(id));
  return `
  <div class="sec-title" style="margin-top:16px">我的笔记 · ${ids.length} 条</div>
  ${ids.length ? `<div class="card">${ids.map(id => {
    const w = word(id);
    return `<div class="row click" data-note="${id}">
      <div class="r-main"><div class="r-title kr" style="font-size:15.5px">${esc(w.korean)} <span style="color:var(--muted);font-size:13px">${esc(w.chinese)}</span></div>
      <div class="r-sub">${esc((DB.notes[id] || []).map(n => n.text).join(' / '))}</div></div>${ICON.chev}</div>`;
  }).join('')}</div>` : `<div class="empty"><div class="ic">✎</div><div class="t">还没有笔记。学习卡片翻面后可以记。</div></div>`}`;
}

function viewSent() {
  const ids = Object.keys(DB.sentStar).filter(id => word(id));
  return `
  <div class="sec-title" style="margin-top:16px">收藏句子 · ${ids.length} 条</div>
  ${ids.length ? `<div class="card">${ids.map(id => {
    const w = word(id);
    return `<div class="row">
      <div class="r-main click" data-entry="${id}">
        <div class="r-title kr" style="font-size:15.5px">${esc(w.examples && w.examples[0] ? w.examples[0].ko : w.korean)}</div>
        <div class="r-sub">${esc(w.examples && w.examples[0] ? w.examples[0].zh : w.chinese)}</div>
      </div>${spk(URLS.sent(id, 1), 28, null, w.examples && w.examples[0] ? w.examples[0].ko : w.korean)}</div>`;
  }).join('')}</div>` : `<div class="empty"><div class="ic">❝</div><div class="t">还没有收藏句子</div></div>`}`;
}

/* ==================== 词本 ==================== */
function viewDecks() {
  const ls = libStats();
  return `
  <div class="sec-title" style="margin-top:16px">可用词本</div>
  <div class="lib-hint">合计 <b>${ls.all}</b> 词 / <b>${ls.ex}</b> 条带音频例句 · 点一本就切过去</div>
  <div class="card">
    ${allDecks().map(d => {
      const n = deckSize(d);
      const on = d.id === DB.settings.deck;
      // 用百分比代替那条「2% 长的进度条」—— 短词本的填充只剩一个小疙瘩，
      // 看着像排版坏了。数字说清楚就行。
      const pct = Math.round(n / Math.max(1, ls.all) * 100);
      const sub = esc(d.type) + ' · ' + n + ' 词' + (pct < 100 ? ' · 占全库 ' + pct + '%' : '');
      return `<div class="row click deck-row" data-deck="${d.id}">
        <div class="r-main">
          <div class="r-title">${esc(d.name)}</div>
          <div class="r-sub">${sub}</div>
        </div>
        ${on ? '<span class="pill acc">使用中</span>' : ICON.chev}
      </div>`;
    }).join('')}
  </div>
  <div class="lib-hint" style="margin-top:10px">同形词按一个词算 —— <span class="kr">그</span> 既是「那个」也是「他」，背过一次就不再当新词出。</div>
  <div class="lib-hint" style="margin-top:6px">国语院原表 5,965 行是按词性分别登记的（<span class="kr">있다</span> 一个词就占 3 行：有 / 待着 / 正在），
    按写法合并后是 5,543 个词形；这里按词形算，再加 5 个常用自选词，合计 <b>${ls.all}</b> 个。</div>
  <div class="sec-title">自定义导入</div>
  <div class="card">
    <div class="row click" data-act="import">
      <div class="r-main"><div class="r-title">导入 JSON 词库</div><div class="r-sub">字段：korean / chinese / pos / topik</div></div>${ICON.chev}
    </div>
  </div>
  <input type="file" id="file-import" accept=".json" style="display:none">
  <div class="drag-hint">导入格式示例：<br><code style="font-size:11.5px;color:var(--muted)">[{"korean":"먹다","chinese":"吃","pos":"动词","topik":1}]</code></div>`;
}

/* ==================== 语法 ==================== */
let gFilter = '全部';          // 列表页筛选状态，进详情再返回时保持不变
let gQuery = '';               // 搜索词同理，否则返回后框空了但结果还是过滤过的
let gDoneOpen = false;         // 「已学会」折叠区是否展开

/* 语法的展示顺序：初级 → 中级 → 高级，同级按 id。
   数据文件里是「第一批、第二批…」的追加顺序，新补的初级条目 id 排在最后，
   直接按数组顺序渲染会让初学者的初级语法散落在末尾。这里统一排一次，
   所有用到 grammarAll() 的地方（列表、前后导航、选卡、干扰项）口径一致。
   排序是就地做的，用一次性标记避免每次调用都重排。 */
const G_LEVEL_RANK = { '初级': 0, '中级': 1, '高级': 2 };
function grammarAll() {
  const a = DATA.grammar || [];
  if (!a._sorted) {
    a.sort((x, y) => {
      const rx = G_LEVEL_RANK[x.level]; const ry = G_LEVEL_RANK[y.level];
      const d = (rx === undefined ? 9 : rx) - (ry === undefined ? 9 : ry);
      return d !== 0 ? d : (x.id < y.id ? -1 : x.id > y.id ? 1 : 0);
    });
    a._sorted = true;
  }
  return a;
}

/* ---------- 例句点词：词形反查 ----------
   韩语是黏着语，例句里出现的是 먹었어요，词库里只有 먹다。
   data/grammar_lex.json 已经把这些「剥不出正确原形」的形态预先建好表，
   这里做两件事：
     1) 建索引 BUILT.LEX = { 形态: 原形 }
     2) splitKo() 把句子切成 [可点片段 | 不可点碎片]，最长匹配优先
   体积只有 24KB / gzip 7KB，没必要做懒加载。
-------------------------------------------- */
const LEX = { map: null, suf: [], lemma: null, maxlen: 1 };

function buildLex(d) {
  if (!d || !d.f) return;
  const m = Object.create(null);
  for (let i = 0; i < d.f.length; i++) m[d.f[i]] = d.l[d.b[i]];
  LEX.map = m;
  LEX.suf = d.s || [];
  LEX.lemma = new Set(d.l || []);
  // 功能词释义（이다 / 처럼 / 밖에 …）：这些能点开，但词库里没有独立词条
  LEX.gloss = d.g || {};
  LEX.maxlen = d.f.reduce((mx, f) => Math.max(mx, f.length), 1);
}

const HANGUL_RUN = /[가-힣]+/g;

function lexLookup(c) {
  if (!LEX.map) return null;
  const hit = LEX.map[c];
  if (hit) return hit;
  // 剥词尾：只认「剥出的词干 + 다」在词库里，否则 물을 会被剥成 묻다
  for (let i = 0; i < LEX.suf.length; i++) {
    const sf = LEX.suf[i];
    if (sf.length >= c.length) continue;
    if (!c.endsWith(sf)) continue;
    const cand = c.slice(0, c.length - sf.length) + '다';
    if (LEX.lemma.has(cand)) return cand;
  }
  return null;
}

/* 把例句切成 [{t:'word', s:'먹었어요', lemma:'먹다'} | {t:'raw', s:' '}] */
function splitKo(sent) {
  const out = [];
  let last = 0;
  HANGUL_RUN.lastIndex = 0;
  let m;
  while ((m = HANGUL_RUN.exec(sent))) {
    if (m.index > last) out.push({ t: 'raw', s: sent.slice(last, m.index) });
    const word = m[0];
    let j = 0;
    /* 连续认不出来的字攒成一段（젝트를 / 습니다 这种），别拆成一个字一个片段 ——
       拆开后每点一下只能看到单个字，等于没得查。
       这些片段仍然可点，浮层里给「在词典里查」的出口。 */
    let unk = '';
    const flushUnk = () => {
      if (unk) { out.push({ t: 'word', s: unk, lemma: null, unk: true }); unk = ''; }
    };
    while (j < word.length) {
      let found = null;
      const maxL = Math.min(LEX.maxlen, word.length - j);
      for (let L = maxL; L > 0; L--) {
        const lem = lexLookup(word.slice(j, j + L));
        if (lem) { found = { len: L, lem }; break; }
      }
      if (found) {
        flushUnk();
        out.push({ t: 'word', s: word.slice(j, j + found.len), lemma: found.lem });
        j += found.len;
      } else {
        unk += word[j];
        j++;
      }
    }
    flushUnk();
    last = m.index + word.length;
  }
  if (last < sent.length) out.push({ t: 'raw', s: sent.slice(last) });
  return out;
}

/* 单词 → 词库条目（点词后弹卡片用）。
   词库只收原形，所以按 korean 字段建一张索引；boot 时建一次，O(1) 查。 */
function lemmaEntry(lemma) {
  if (!DATA.koMap) {
    DATA.koMap = Object.create(null);
    (DATA.words || []).forEach(w => {
      if (!DATA.koMap[w.korean]) DATA.koMap[w.korean] = w;   // 同形词取第一条
    });
  }
  return DATA.koMap[lemma] || null;
}

/* ---------- 例句里把「这条语法」标出来 ----------
   grammar.json 的例句没有标注哪一段是这条语法，只能从 form 反推：
   -고 싶다 → 去掉可选项 (으)、按 / 拆开、再去掉词尾 다/요，得到能落在句子里的干（싶）。
   然后在句子里找**最后一次**出现（韩语谓语在句尾），把命中的词打上 g-hl。
   多词语法（-(으)ㄹ 수 있다）会退化成取后半截（수 있다 / 수 있），
   否则永远匹配不到活用后的「할 수 있어요」。 */
function gMarkNeedles(form) {
  const out = [];
  const add = v => {
    v = String(v == null ? '' : v).trim().replace(/^[-–—+]+/, '').replace(/[-–—+]+$/, '').trim();
    if (v && out.indexOf(v) < 0) out.push(v);
  };
  const expand = s => {
    const m = s.match(/\(([^)]+)\)/);
    if (!m) return [s];
    const head = s.slice(0, m.index), tail = s.slice(m.index + m[0].length);
    return expand(head + m[1] + tail).concat(expand(head + tail));
  };
  const base = String(form || '').replace(/^[-–—\s]+/, '');
  expand(base).forEach(v => {
    // 「안 + 动词」这种：加号两边各自也是候选
    v.split('+').forEach(seg => {
      seg.split('/').forEach(p => {
        p = p.trim();
        if (!p) return;
        const chunks = p.split(/\s+/).filter(Boolean);
        for (let i = 0; i < chunks.length; i++) {
          const w = chunks.slice(i).join(' ');
          add(w);
          add(w.replace(/(다|요)$/, ''));                              // 싶다 → 싶
          const noOpt = w.replace(/^[(（]?[으]?[)）]?\s*/, '');          // (으)ㄹ수록 → ㄹ수록
          add(noOpt);
          add(noOpt.replace(/^[ㄱ-ㅎ]/, ''));                           // ㄹ수록 → 수록
          add(w.replace(/^[ㄱ-ㅎ]/, ''));                               // ㅂ니다 → 니다
          add(w.replace(/^[은는이가]/, ''));                            // 는다기에 → 다기에
        }
      });
    });
  });
  // 兜底：长针都不中时退到更短的尾巴（일쑤이다 → 일쑤、-기 일쑤이다 → 일쑤）。
  // 排在最后，只有前面全落空才会用到，不会抢掉更精确的匹配。
  const extra = [];
  out.forEach(v => {
    for (let n = v.length - 1; n >= 2; n--) extra.push(v.slice(-n));
  });
  return out.concat(extra).filter((v, i, a) => a.indexOf(v) === i).sort((a, b) => b.length - a.length);
}

/* 返回命中语法的字符区间 [起, 止)；找不到就 null（宁可不标，也不乱标）。
   不用「词下标」是因为切词表是给点词用的，粒度跟语法对不上：
   배울수록 会被切成 배 / 울 / 수 / 록，按词标只能标到「수」。
   所以这里算字符位置，再往两边扩到整词（韩语的词尾是黏在词干上的）。 */
function gMarkCharSpan(sent, form) {
  const needles = gMarkNeedles(form);
  for (let k = 0; k < needles.length; k++) {
    const nd = needles[k];
    let at = -1, from = 0;
    while (true) {
      const i = sent.indexOf(nd, from);
      if (i < 0) break;
      at = i; from = i + 1;          // 取最后一次出现：韩语谓语在句尾
    }
    if (at < 0) continue;
    let a = at, b = at + nd.length;
    // 往左扩到这个空格词的开头、往右扩到结尾，把词干一起带上
    while (a > 0 && !/\s/.test(sent[a - 1])) a--;
    while (b < sent.length && !/\s/.test(sent[b])) b++;
    while (b > a && /[.,?!。，？！~…"'”’)\]]/.test(sent[b - 1])) b--;
    const solid = sent.replace(/\s/g, '').length;
    if (!solid || (b - a) >= solid) continue;   // 整句都标 = 没标，换下一根针
    return [a, b];
  }
  return null;
}

function exSentenceHtml(sent, markForm, hi) {
  if (!LEX.map) return esc(sent);
  const parts = splitKo(sent);
  // 数据里带了 hi（例句里这条语法落在哪一段）就直接用 —— 像 -지 못했어요、
  // -게 했어요、-아/어졌어요 这种不规则活用，规则推不出来，只能靠标注。
  let span = null;
  if (hi) {
    const at = sent.lastIndexOf(hi);
    if (at >= 0) span = [at, at + hi.length];
  }
  if (!span && markForm) span = gMarkCharSpan(sent, markForm);
  // 认不出来的片段（lemma 为空）也挂 .kw：点了至少能知道「没收录」并去词典查，
  // 以前这些字是死的，用户点半天没反应，看着像功能坏了。
  const kwHtml = (p, text, on) =>
    p.lemma
      ? `<b class="kw${on ? ' g-hl' : ''}" data-kw="${esc(p.lemma)}" data-kwform="${esc(text)}">${esc(text)}</b>`
      : `<b class="kw kw-unk${on ? ' g-hl' : ''}" data-kw="" data-kwform="${esc(text)}">${esc(text)}</b>`;
  if (!span) {
    return parts.map(p => p.t === 'word' ? kwHtml(p, p.s, false) : esc(p.s)).join('');
  }
  const out = [];
  let pos = 0;
  parts.forEach(p => {
    const s = p.s, from = pos, to = pos + s.length;
    pos = to;
    if (to <= span[0] || from >= span[1]) {      // 完全在区间外
      out.push(p.t === 'word' ? kwHtml(p, s, false) : esc(s));
      return;
    }
    // 和区间有交叠：按区间边界切开，这样高亮是一段连续的字，不会被切词切碎
    const cuts = [0];
    if (span[0] > from && span[0] < to) cuts.push(span[0] - from);
    if (span[1] > from && span[1] < to) cuts.push(span[1] - from);
    cuts.push(s.length);
    for (let i = 0; i < cuts.length - 1; i++) {
      const seg = s.slice(cuts[i], cuts[i + 1]);
      if (!seg) continue;
      const sgFrom = from + cuts[i];
      const on = sgFrom >= span[0] && sgFrom + seg.length <= span[1];
      if (p.t === 'word') out.push(kwHtml(p, seg, on));
      else out.push(on ? `<span class="g-hl raw">${esc(seg)}</span>` : esc(seg));
    }
  });
  return out.join('');
}

/* ---------- 已学会 ---------- */
function gIsDone(gid) { return !!(DB.grammarDone && DB.grammarDone[gid]); }
function gDoneCount() {
  const done = DB.grammarDone || {};
  return grammarAll().filter(g => done[g.id]).length;
}
function gToggleDone(gid) {
  DB.grammarDone = DB.grammarDone || {};
  if (DB.grammarDone[gid]) { delete DB.grammarDone[gid]; toast('已取消标记'); }
  else { DB.grammarDone[gid] = Date.now(); toast('标记为已学会'); }
  save();
}

function gItemHtml(g) {
  const done = gIsDone(g.id);
  return `
    <div class="g-item${done ? ' g-done' : ''}" data-go="grammar/${g.id}" data-level="${g.level}"
         data-k="${esc((g.form + ' ' + g.meaning + ' ' + g.cat).toLowerCase())}">
      <div class="g-top"><span class="g-form">${esc(g.form)}</span>
        ${done ? '<span class="g-ok" title="已学会">✓</span>' : ''}
        <span class="g-lv">${g.level}</span></div>
      <div class="g-mean">${esc(g.meaning)}</div>
      <div class="g-attach">${esc(g.attach)}</div>
    </div>`;
}

/* 「开始背诵」跟着当前筛选走：筛到某一级就只背那一级。
   初级已经有 70 条，混着中级高级一起推，用户永远推不到自己想吃的那一段。 */
function gStartLevel() {
  return (gFilter === '初级' || gFilter === '中级' || gFilter === '高级') ? gFilter : null;
}
function gStartLabel(level) {
  const due = gDue().filter(g => !level || g.level === level).length;
  if (due) return '开始背诵 · 先复习 ' + due + ' 条';
  const fresh = gFresh(level).length;
  if (!fresh) return '这一档都学过了 · 再练一轮';
  return '开始背诵 · 学新 ' + Math.min(fresh, G_NEW_BATCH) + ' 条';
}

/* 列表页顶上那三个数的口径：跟着当前等级筛选走。
   筛到「初级」还写「未学 243 · 到期待复习 8 · 已学过 11」，可眼前只有 88 条初级，
   这两个数加起来 254 也对不上 88；到期那 8 条还全在高级里，按钮却写着「学新 20 条」——
   跟之前「生词本 12 点进去 0 个」是同一个病：数字跟自己下面列的东西不是一个口径。
   跟着筛选走之后，未学 + 已学过 正好等于那颗 chip 上的条数（初级 88 = 63 + 25），
   三个数自己就能对上，一瞄就知道没漏。
   「未学」那颗 chip 自己的计数仍是全库 —— 它是个跨等级的筛选项，不是某一级。 */
function gListCounts() {
  const all = grammarAll();
  const lv = gStartLevel();
  const inLv = g => !lv || g.level === lv;
  return {
    undone: all.filter(g => inLv(g) && !gSeen(g)).length,
    done: all.filter(g => inLv(g) && gSeen(g)).length,
    due: gDue().filter(inLv).length,
  };
}

/* 顶上一整行的内容。筛选落在某一档时，行首直接写「初级：」——
   不然「未学 85」跟上面 chip 的「未学 243」并排放着，看着像两个数字在打架，
   其实一个说的是这一档、一个说的是全库。标上归属就没人误会了。
   这一行原来在 viewGrammar 和换筛选的两处各拼了一遍，收成一处。 */
function gSubHtml() {
  const c = gListCounts();
  const lv = gStartLevel();
  return (lv ? `<b>${esc(lv)}</b>：` : '')
    + `未学 <b>${c.undone}</b> · 到期待复习 <b>${c.due}</b> · 已学过 <b>${c.done}</b>`;
}

/* 换筛选时把顶上这一行整段重画。只换按钮文案、数字留在旧口径的话，
   「到期待复习 8」会配着「学新 20 条」—— 那 8 条其实全在别的等级里，
   用户点下去一条都没复习到，只会觉得这数字是假的。 */
function syncGSub() {
  const sub = document.querySelector('.g-start-sub');
  if (sub) sub.innerHTML = gSubHtml();
}

function viewGrammar() {
  const all = grammarAll();
  if (!all.length) {
    return `<div class="empty"><div class="ic">∅</div>
      <div class="t">语法数据没有加载出来。<br>检查 data/grammar.json 是否存在，</div>
      <div class="t">或重新跑 python tools/build_grammar.py。</div></div>`;
  }
  const cnt = { '全部': all.length };
  all.forEach(g => { cnt[g.level] = (cnt[g.level] || 0) + 1; });

  // 「未学」是筛选条件而不是级别，单独放在最前面，因为这是日常最常用的视图
  // 口径：背诵模式里练过的、手动标过已学会的，都算「学过」，不再出现在主列表
  // 主列表 / 折叠区的**数据源**始终是全库：筛选是就地过滤 DOM 的，
  // 只渲染当前这一级的话，切回「全部」就再也拿不回别的等级（节点根本不在文档里）。
  const doneList = all.filter(g => gSeen(g));
  const mainList = all.filter(g => !gSeen(g));
  cnt['未学'] = mainList.length;
  // 折叠区标题那个数也跟着筛选走（顶上的三个数由 gSubHtml 自己算）
  const doneN = gListCounts().done;

  const chips = ['全部', '未学', '初级', '中级', '高级'].filter(k => cnt[k])
    .map(k => `<button class="chip ${gFilter === k ? 'on' : ''}" data-gf="${k}">`
      + `${k}<span>${cnt[k]}</span></button>`).join('');

  // 学过的收进折叠区，默认收起。
  // 注意：里面的条目始终渲染出来（只是 hidden），因为搜索要能搜到已学过的语法——
  // 以前只在展开时才渲染，搜「-고 싶다」这种学过的条目会显示「没有匹配的语法」。
  const list = mainList.map(gItemHtml).join('');
  const fold = doneList.length ? `
    <div class="g-fold" id="g-fold">
      <button class="g-fold-btn" data-gfold="1">
        <span id="g-fold-txt">✓ 已学过 ${doneN} 条</span>
        <span class="g-fold-ar">${gDoneOpen ? '收起' : '展开'}</span>
      </button>
      <div class="g-list g-list-done" id="g-list-done"${gDoneOpen ? '' : ' hidden'}>${doneList.map(gItemHtml).join('')}</div>
    </div>` : '';

  return `
  <div class="g-start">
    <button class="btn btn-primary btn-block" data-gstart="mix">
      ${gStartLabel(gStartLevel())}
    </button>
    <div class="g-start-sub">${gSubHtml()}</div>
  </div>
  <div class="g-intro">共 <b>${all.length}</b> 条语法，每条给到「接续 → 意思 → 例句 → 易错点」。</div>
  <div class="g-filters">${chips}</div>
  <input class="g-search" id="g-search" placeholder="搜语法或意思，例如 고 싶다、想要"
         value="${esc(gQuery)}" autocomplete="off" spellcheck="false">
  <div class="g-list" id="g-list">${list}</div>
  <div class="empty" id="g-none" hidden><div class="t">没有匹配的语法</div></div>
  ${fold}`;
}

/* 「易错点 / 别混」里经常点名另一条语法（-고 싶다 偏中性；-(으)ㄹ래요 更口语…），
   以前是纯文本，想去看那条得自己回列表搜。这里把点名到的条目做成可点跳转。
   匹配规则：只认长度 >= 4 的写法（-고 这种两三个字的太容易误伤），长的优先，
   已经占用的区间不再重复匹配。 */
function gLinkify(text, selfId) {
  if (!text) return '';
  const cands = grammarAll()
    .filter(g => g.id !== selfId && g.form && g.form.length >= 4)
    .slice()
    .sort((x, y) => y.form.length - x.form.length);
  const hits = [];
  cands.forEach(g => {
    let from = 0, i;
    while ((i = text.indexOf(g.form, from)) >= 0) {
      hits.push({ s: i, e: i + g.form.length, id: g.id });
      from = i + g.form.length;
    }
  });
  if (!hits.length) return esc(text);
  hits.sort((x, y) => x.s - y.s || (y.e - y.s) - (x.e - x.s));
  const out = [];
  let cur = 0;
  hits.forEach(h => {
    if (h.s < cur) return;                       // 和已选中的重叠，跳过
    out.push(esc(text.slice(cur, h.s)));
    out.push('<span class="glink" data-gvia="1" data-go="grammar/' + esc(h.id) + '">'
      + esc(text.slice(h.s, h.e)) + '</span>');
    cur = h.e;
  });
  out.push(esc(text.slice(cur)));
  return out.join('');
}

function viewGrammarDetail(id) {
  const all = grammarAll();
  const i = all.findIndex(g => g.id === id);
  if (i < 0) {
    return `<div class="empty"><div class="ic">?</div>
      <div class="t">找不到这条语法　<span class="lib-go" data-go="grammar">回到语法列表 ›</span></div></div>`;
  }
  const g = all[i];
  const prev = all[i - 1];
  const next = all[i + 1];
  const done = gIsDone(g.id);
  // 「易错点 / 别混」里点名到别的语法时，标题后面给一句「可以点」的提示；
  // 一条链接都没有就别挂这句，免得点不动还以为坏了
  const cmpHtml = g.cmp ? gLinkify(g.cmp, g.id) : '';
  const noteHtml = g.note ? gLinkify(g.note, g.id) : '';
  const cmpTip = cmpHtml.indexOf('class="glink"') >= 0
    ? '<span class="g-tip">点语法名可以跳过去</span>' : '';

  return `
  <div class="g-head">
    <div class="g-form-xl">${esc(g.form)}</div>
    <div class="g-meta"><span class="g-lv">${g.level}</span><span class="g-cat">${esc(g.cat)}</span></div>
    <div class="g-mean-xl">${esc(g.meaning)}</div>
    <div class="g-head-btns">
      <button class="g-learn ${done ? 'on' : ''}" data-gdone="${g.id}">
        ${done ? '✓ 已学会' : '标记为已学会'}
      </button>
      <button class="g-learn g-test" data-gtest="${g.id}">测一测这条</button>
    </div>
  </div>

  <div class="card g-card">
    <div class="kv"><span class="kv-k">接续</span><span class="kv-v">${esc(g.attach)}</span></div>
  </div>

  <div class="sec-title">怎么用</div>
  <div class="card g-card"><div class="g-desc">${esc(g.desc)}</div></div>

  <div class="sec-title">例句 · ${g.ex.length} 条<span class="g-tip">点句中的词可以查意思</span></div>
  <div class="card g-card">
    ${g.ex.map((e, i) => `
    <div class="ex-item" data-play="${esc(URLS.gex(g.id, i + 1))}">
      <div class="ex-top">
        <div style="flex:1">
          <div class="ex-ko kr">${exSentenceHtml(e.kr, g.form, e.hi)}</div>
          <div class="ex-zh">${esc(e.zh)}</div>
        </div>
        ${spk(URLS.gex(g.id, i + 1), 28, null, e.kr)}
      </div>
    </div>`).join('')}
  </div>

  ${g.note ? `<div class="sec-title">易错点</div>
    <div class="card g-card"><div class="g-note">${noteHtml}</div></div>` : ''}

  ${g.cmp ? `<div class="sec-title">容易混的地方${cmpTip}</div>
    <div class="card g-card"><div class="g-cmp">${cmpHtml}</div></div>` : ''}

  <div class="g-nav">
    ${prev ? `<button class="btn btn-ghost" data-go="grammar/${prev.id}">‹ ${esc(prev.form)}</button>` : '<span></span>'}
    ${next ? `<button class="btn btn-ghost" data-go="grammar/${next.id}">${esc(next.form)} ›</button>` : '<span></span>'}
  </div>`;
}

/* ==================== 语法背诵 ==================== */
/* 和单词共用 #study-wrap 这套外壳、共用 FSRS 参数，但考的是不同的东西：
   单词考「形 ↔ 义」，语法考「这条规则长什么样 / 什么意思 / 接在哪」。
   三种题型全部由现有字段直接派生，不需要给例句标位置（标位置最容易出错）：
     f2m  看语法形式 → 选意思
     m2f  看意思     → 选语法形式
     f2a  看语法形式 → 选接续
   干扰项优先取同等级，难度才可比。 */

const G_NEW_BATCH = 20;        // 一次最多推进多少条新语法

const GSes = {
  on: false, queue: [], i: 0, phase: '', cur: null, quiz: null,
  rec: {}, quizOf: {}, stats: null, kind: '', stamp: 0,
  gwrong: []      // 这一轮错过的语法 id（续学时从断点接上，结算页「这一轮错了 N 条」才准）
};

function gProgOf(gid) { return (DB.gprog && DB.gprog[gid]) || null; }

function gGrade(gid, rating) {
  const p = gProgOf(gid) || emptyProg();
  const card = {
    due: new Date(p.due), stability: p.stability, difficulty: p.difficulty,
    elapsed_days: p.elapsed_days, scheduled_days: p.scheduled_days,
    reps: p.reps, lapses: p.lapses, state: p.state,
    last_review: p.last_review ? new Date(p.last_review) : undefined
  };
  let rec;
  try { rec = F.repeat(card, new Date())[rating]; }
  catch (e) { console.warn('srs err', e); rec = null; }
  const c = rec ? rec.card : card;
  const np = Object.assign({}, p, {
    due: c.due.getTime(), stability: c.stability, difficulty: c.difficulty,
    elapsed_days: c.elapsed_days, scheduled_days: c.scheduled_days,
    reps: c.reps, lapses: c.lapses, state: c.state, last_review: Date.now()
  });
  np.wrong = rating === R.Again ? (np.wrong || 0) + 1 : Math.max(0, (np.wrong || 0) - 1);
  DB.gprog = DB.gprog || {};
  DB.gprog[gid] = np;
  return np;
}

/* 「学过」= 手动标记已学会，或者背诵模式里碰过这张卡。
   列表折叠、选新卡都按这个口径，两套标记不会打架。 */
function gSeen(g) {
  return !!(gIsDone(g.id) || gProgOf(g.id));
}
/* 「到期待复习」和复习队列共用这一个口径。
   手动标过「已学会」的条目要排掉：那个开关的意思就是「这条我认了，别再推给我」。
   可以前只挡住了「学新」（gFresh 走 gSeen），没挡住复习 —— 用户标完已学会，
   下一轮背诵照样被排在最前面，按钮还写着「先复习 1 条」，看着像那个开关根本没用。 */
function gDue() {
  const now = Date.now();
  return grammarAll().filter(g => {
    if (gIsDone(g.id)) return false;
    const p = gProgOf(g.id);
    return p && !p.mastered && p.state !== ST.New && p.due <= now;
  }).sort((a, b) => gProgOf(a.id).due - gProgOf(b.id).due);
}
function gFresh(level) {
  return grammarAll().filter(g => !gSeen(g) && (!level || g.level === level));
}
function gNextText(gid) {
  const p = gProgOf(gid);
  if (!p) return '';
  const d = p.due - Date.now();
  if (d <= 0) return '现在';
  const day = Math.round(d / 86400000 * 10) / 10;
  if (day < 1) return Math.max(1, Math.round(d / 3600000)) + ' 小时后';
  return Math.round(day) + ' 天后';
}

function startGram(kind, level, list, startAt) {
  let q = list || [];
  if (!list) {
    if (kind === 'review') {
      q = gDue();
    } else if (kind === 'mix') {
      // 先复习到期的，没有到期的再学新的。
      // level 来自列表页当前筛选：筛了「初级」就只背初级，别把中高级混进来。
      const d = gDue().filter(g => !level || g.level === level);
      q = d.length ? d : gFresh(level).slice(0, G_NEW_BATCH);
    } else {
      q = gFresh(level).slice(0, G_NEW_BATCH);
    }
  }
  if (!q.length) {
    toast(kind === 'review' ? '语法暂时没有到期的' : '这个范围里的语法都学过了');
    return;
  }
  // 断点续学传进来的是 id 数组，普通调用传的是语法对象，两种都收
  const qids = q.map(x => (typeof x === 'string' ? x : x.id)).filter(Boolean);
  // 单词会话和语法会话共用一层外壳，开一个必须收另一个
  if (Ses.on) { Ses.on = false; }
  audioStop();
  /* 续学：统计和这一轮错过的条目都从断点接上，
     否则结算页只数「续上之后」这一段（20 条的轮次会说成 14 条）。 */
  const st0 = kind === 'resume' ? ((DB.sess && DB.sess.stats) || null) : null;
  const gw0 = kind === 'resume' ? ((DB.sess && DB.sess.gwrong) || null) : null;
  Object.assign(GSes, {
    on: true, kind, level: level || null, queue: qids, i: Math.max(0, startAt || 0),
    phase: '', cur: null,
    quiz: null, rec: {}, quizOf: {},
    stats: { right: st0 ? st0.right | 0 : 0, wrong: st0 ? st0.wrong | 0 : 0 },
    gwrong: gw0 ? gw0.slice() : [], stamp: 0, readIdx: -1
  });
  $('#study-wrap').style.display = 'flex';
  gNext();
}

function gEnd() {
  audioStop();
  GSes.on = false;
  // 同 endSession：✕ 中途退出要留着断点，走到结算才算结束
  $('#study-wrap').style.display = 'none';
  $('#study-wrap').innerHTML = '';
  const s = GSes.stats;
  const done = s ? (s.right + s.wrong) : 0;
  const rp = resumePoint();
  toast(done
    ? ('本次 ' + done + ' 题　正确 ' + s.right + (rp ? '　·　首页可以接着来' : ''))
    : '已结束');
  render();
}

function gNext() {
  if (GSes.i >= GSes.queue.length) return gSummary();
  saveSessionPoint();          // 语法同理：记住走到第几条
  GSes.stamp++;
  GSes.cur = grammarAll().find(g => g.id === GSes.queue[GSes.i]) || null;
  if (!GSes.cur) { GSes.i++; return gNext(); }
  GSes.quiz = null;
  const p = gProgOf(GSes.cur.id);
  const isNew = !p || p.state === ST.New;
  // 新语法先看讲解再做题；复习过的直接上来就考。
  // single 是详情页的「测一测这条」，讲解刚在页面上看过，直接出题。
  GSes.phase = (isNew && GSes.kind !== 'test' && GSes.kind !== 'single') ? 'front' : 'quiz';
  if (GSes.phase === 'quiz') {
    GSes.quiz = gBuildQuiz(GSes.cur);
    GSes.quizOf[GSes.i] = GSes.quiz;
  }
  renderGram();
}

function gDistract(g, n) {
  const pool = grammarAll().filter(x => x.id !== g.id);
  const out = shuffle(pool.filter(x => x.level === g.level)).slice(0, n);
  if (out.length < n) {
    const rest = shuffle(pool.filter(x => !out.some(o => o.id === x.id)));
    out.push(...rest.slice(0, n - out.length));
  }
  return out;
}

/* 判断某个干扰项会不会「其实也说得通」：把语法形态剥成核心词尾（-(으)면서 → 면서），
   只要例句里出现了这个尾巴，就说明这句本身也可能在用它，不能拿来当错误选项。 */
function gCore(form) {
  let t = String(form).split(' ').pop();
  t = t.replace(/\(으\)/g, '').replace(/[()]/g, '').replace(/^[-–]+/, '');
  const parts = t.split('/').filter(Boolean);
  return parts.length ? parts[parts.length - 1] : t;
}

function gDistractClean(g, n, sent) {
  const ok = x => x.id !== g.id && gCore(x.form) && sent.indexOf(gCore(x.form)) < 0;
  const pool = grammarAll().filter(ok);
  const out = shuffle(pool.filter(x => x.level === g.level)).slice(0, n);
  if (out.length < n) {
    const rest = shuffle(pool.filter(x => !out.some(o => o.id === x.id)));
    out.push(...rest.slice(0, n - out.length));
  }
  return out;
}

function gBuildQuiz(g) {
  const want = pick(['f2m', 'm2f', 'f2a', 'x2f']);
  // 看例句选语法：干扰项要先过「这句里没出现它的词尾」这一关，
  // 凑不齐 3 个干净的（短词尾几乎每句都有）就退回「看语法选意思」，不出残题。
  if (want === 'x2f') {
    const exs = g.ex || [];
    const ex = exs.length ? exs[Math.floor(Math.random() * exs.length)] : null;
    const others = ex ? gDistractClean(g, 3, ex.kr) : [];
    if (ex && others.length >= 3) {
      return { type: 'x2f', g, ex, opts: shuffle([g].concat(others)), answerId: g.id };
    }
  }
  const others = gDistract(g, 3);
  if (others.length < 3) return null;
  const type = want === 'x2f' ? 'f2m' : want;
  return { type, g, opts: shuffle([g].concat(others)), answerId: g.id };
}

function gOptText(q, o) {
  if (q.type === 'f2m') return o.meaning;
  if (q.type === 'm2f' || q.type === 'x2f') return o.form;
  return o.attach;
}

function renderGram() {
  audioStop();
  const box = $('#study-wrap');
  const total = GSes.queue.length;
  const pct = total ? Math.round(GSes.i / total * 100) : 0;
  const idx = GSes.phase === 'result' ? total : GSes.i + 1;   // 结算页别显示 2 / 1
  const top = `
  <div class="study-top">
    <button class="tb-btn" data-g="close">${ICON.close}</button>
    <div class="prog"><div class="bar"><i style="width:${pct}%"></i></div></div>
    <span class="g-lv" style="flex-shrink:0">语法</span>
    <div style="font-size:12.5px;color:var(--muted);font-variant-numeric:tabular-nums;flex-shrink:0">${idx} / ${total}</div>
  </div>`;

  let body = '';
  const g = GSes.cur;
  if (!g) body = '<div class="study-body"><div class="empty">没有可学的语法</div></div>';
  else if (GSes.phase === 'front') body = gFrontHtml(g);
  else if (GSes.phase === 'back') body = gBackHtml(g);
  else if (GSes.phase === 'quiz') body = gQuizHtml();
  else if (GSes.phase === 'result') body = gResultHtml();

  box.innerHTML = top + body;
  bindGram();
  /* 翻到讲解面就念一句。按卡片序号记一次，重渲染不重播
     （点词查意思、弹词卡都会再走一遍 renderGram）。 */
  if (GSes.phase === 'back' && g && GSes.readIdx !== GSes.i) {
    GSes.readIdx = GSes.i;
    gAutoRead(g);
  }
}

function gFrontHtml(g) {
  return `
  <div class="study-body center">
    <div class="flashcard gfc" data-gflip="1">
      <div class="gfc-form kr">${esc(g.form)}</div>
      <div class="gfc-ask">它接什么？什么意思？</div>
      <div class="tap-hint">轻点翻面看讲解</div>
    </div>
    <div class="study-actions">
      <button class="btn btn-primary btn-block" data-g="flip">看讲解</button>
    </div>
  </div>`;
}

function gBackHtml(g) {
  return `
  <div class="study-body" style="justify-content:flex-start">
    <div class="grev">
      <div class="grev-form kr">${esc(g.form)}</div>
      <div class="grev-meta"><span class="g-lv">${g.level}</span><span class="g-cat">${esc(g.cat)}</span>
        <span class="grev-mean">${esc(g.meaning)}</span></div>
      <div class="grev-row"><b>接续</b><span>${esc(g.attach)}</span></div>
      <div class="grev-row"><b>怎么用</b><span>${esc(g.desc)}</span></div>
      <div class="grev-exs">
        ${g.ex.map((e, i) => `
        <div class="grev-ex" data-play="${esc(URLS.gex(g.id, i + 1))}">
          <div style="flex:1">
            <div class="grev-ko kr">${exSentenceHtml(e.kr, g.form, e.hi)}</div>
            <div class="grev-zh">${esc(e.zh)}</div>
          </div>
          ${spk(URLS.gex(g.id, i + 1), 26, null, e.kr)}
        </div>`).join('')}
      </div>
      ${g.note ? `<div class="grev-row grev-warn"><b>易错</b><span>${esc(g.note)}</span></div>` : ''}
      ${g.cmp ? `<div class="grev-row grev-cmp"><b>别混</b><span>${esc(g.cmp)}</span></div>` : ''}
    </div>
    <div class="study-actions g2">
      <button class="btn btn-ghost" data-g="again">还没记住</button>
      <button class="btn btn-primary" data-g="known">记住了，测一下</button>
    </div>
  </div>`;
}

function gQuizHtml() {
  const q = GSes.quiz;
  if (!q) return '<div class="study-body"><div class="empty">题目生成失败</div></div>';
  const g = q.g;
  let stem = '';
  if (q.type === 'f2m') {
    stem = `<div class="q-tag">看语法，选意思</div>
      <div class="big kr g-form-lg">${esc(g.form)}</div>`;
  } else if (q.type === 'm2f') {
    stem = `<div class="q-tag">看意思，选语法</div>
      <div class="big" style="font-size:23px">${esc(g.meaning)}</div>
      <div class="g-quiz-cat">${esc(g.cat)}</div>`;
  } else if (q.type === 'x2f') {
    stem = `<div class="q-tag">看例句，选语法</div>
      <div class="big kr" style="font-size:19px;line-height:1.75">${exSentenceHtml(q.ex.kr)}</div>
      <div class="g-quiz-cat">这句话用的是哪条语法？</div>`;
  } else {
    stem = `<div class="q-tag">看语法，选接续</div>
      <div class="big kr g-form-lg">${esc(g.form)}</div>`;
  }
  const opts = q.opts.map((o, i) => {
    const txt = gOptText(q, o);
    const kr = (q.type === 'm2f' || q.type === 'x2f') ? ' kr' : '';
    const fs = q.type === 'm2f' ? 18 : (q.type === 'x2f' ? 15.5 : 14.5);
    return `<button class="opt" data-gopt="${esc(o.id)}">
      <span class="idx">${'ABCD'[i]}</span>
      <span class="txt${kr}" style="font-size:${fs}px">${esc(txt)}</span>
    </button>`;
  }).join('');
  return `
  <div class="study-body center">
    <div class="q-stem">${stem}</div>
    <div class="opts" data-qt="g">${opts}</div>
    <div id="fb-slot"></div>
  </div>`;
}

function gPick(btn) {
  if (btn.classList.contains('locked') || !GSes.quiz) return;
  const q = GSes.quiz, g = q.g;
  const wrap = btn.parentElement;
  const opts = Array.prototype.slice.call(wrap.querySelectorAll('.opt'));
  opts.forEach(o => {
    o.classList.add('locked');
    if (o.dataset.gopt === q.answerId) o.classList.add('right');
  });
  const correct = btn.dataset.gopt === q.answerId;
  if (!correct) btn.classList.add('wrong');
  opts.forEach(o => { if (!o.classList.contains('right') && !o.classList.contains('wrong')) o.classList.add('dim'); });

  GSes.rec[GSes.i] = { quiz: q, correct, picked: btn.dataset.gopt };
  if (!correct) { noteGWrong(g.id); }
  if (correct) GSes.stats.right++; else GSes.stats.wrong++;
  const before = gProgOf(g.id);
  const isFirst = !before || before.state === ST.New;
  gGrade(g.id, correct ? R.Good : R.Again);
  bumpLog(isFirst ? 'new' : 'review', g.id, !correct);

  const slot = $('#fb-slot');
  if (slot) {
    const nextTxt = GSes.i >= GSes.queue.length - 1 ? '看结果 →' : '下一题 →';
    slot.innerHTML = `
      <div class="feedback ${correct ? 'good' : 'bad'}">
        <div class="fb-line">${correct ? '✓ 正确' : '✕ 答错了'}</div>
        <div class="fb-detail kr">${esc(g.form)}　·　${esc(g.meaning)}</div>
        <div class="fb-detail">接续：${esc(g.attach)}</div>
        ${q.type === 'x2f' && q.ex ? `<div class="fb-detail">例句：${esc(q.ex.zh)}</div>` : ''}
        ${correct ? `<div class="fb-detail">下次复习：${esc(gNextText(g.id))}</div>` : ''}
      </div>
      <button class="btn btn-primary btn-block" style="margin-top:12px" data-g="next">${nextTxt}</button>`;
    // 反馈卡比选项高，小屏上「下一题」会被挤到可视区外。滚到底让它整块露出来，
    // 用户不用自己先划一下再找按钮（多数「点不动」其实点的是露头的一半）。
    revealNext(slot.querySelector('[data-g="next"]'));
  }
  void isFirst;
}

/* 这一轮答错的语法。rec 是按题号存的，题号回指 queue 里的 id；
   「还没记住」那条分支记的是 quiz=null、correct=false，同样算错，所以不能只看 rec.quiz。
   另外错题 id 单独记一份（rec 续学会清空），断点里也带上 ——
   不然续学之后结算页的「这一轮错了 N 条」只剩后一半。 */
function noteGWrong(gid) {
  if (!gid) return;
  GSes.gwrong = GSes.gwrong || [];
  if (GSes.gwrong.indexOf(gid) < 0) GSes.gwrong.push(gid);
}

function gWrongList() {
  const out = [];
  /* 续学接上的那些先放进来 —— 它们这一轮确实错过，只是发生在关页面之前 */
  (GSes.gwrong || []).forEach(id => {
    const g = grammarAll().find(x => x.id === id);
    if (g && !out.some(x => x.id === id)) out.push(g);
  });
  Object.keys(GSes.rec).forEach(k => {
    const r = GSes.rec[k];
    if (!r || r.correct !== false) return;
    const g = grammarAll().find(x => x.id === GSes.queue[+k]);
    if (g && !out.some(x => x.id === g.id)) out.push(g);
  });
  return out;
}

function gResultHtml() {
  const s = GSes.stats;
  const total = s.right + s.wrong;
  const pct = total ? Math.round(s.right / total * 100) : 0;
  // 统计口径必须跟本轮一致：从「初级」进来的，结算页说「还剩 210 条」会让人以为筛选没生效
  const rest = gFresh(GSes.level).length;
  const due = gDue().filter(g => !GSes.level || g.level === GSes.level).length;
  const wrongs = gWrongList();
  return `
  <div class="study-body" style="justify-content:center;justify-content:safe center;text-align:center">
    <div style="font-size:54px;font-weight:650;letter-spacing:-.03em;color:var(--accent)">${pct}%</div>
    <div style="color:var(--muted);font-size:13.5px;letter-spacing:.08em;margin-top:6px">正确率</div>
    <div class="stat-grid" style="margin-top:30px">
      <div class="sg card"><div class="n">${total}</div><div class="l">本次题数</div></div>
      <div class="sg card"><div class="n" style="color:var(--ok)">${s.right}</div><div class="l">答对</div></div>
      <div class="sg card"><div class="n" style="color:var(--warn)">${s.wrong}</div><div class="l">答错</div></div>
    </div>
    <div style="color:var(--muted);font-size:13px;margin-top:22px;line-height:1.9">
      还剩 <b>${rest}</b> 条没学 · <b>${due}</b> 条到期待复习
    </div>
    ${wrongs.length ? `
    <div class="g-wrong">
      <div class="g-wrong-h">这一轮错了 <b>${wrongs.length}</b> 条　<span class="g-wrong-sub">点一条单独再测</span></div>
      ${wrongs.slice(0, 4).map(g => `
        <button class="g-wrong-item" data-gretest="${esc(g.id)}">
          <span class="f kr">${esc(g.form)}</span>
          <span class="m">${esc(g.meaning)}</span>
        </button>`).join('')}
      ${wrongs.length > 4 ? `<div class="g-wrong-more">还有 ${wrongs.length - 4} 条没列出来</div>` : ''}
      ${wrongs.length > 1 ? `<button class="btn btn-ghost g-wrong-all" data-gretestall="1">
        把错的 ${wrongs.length} 条一起再练</button>` : ''}
    </div>` : ''}
    <div class="study-actions g2" style="margin-top:26px">
      <button class="btn btn-ghost" data-g="close">返回列表</button>
      <button class="btn btn-primary" data-g="more"${rest + due ? '' : ' disabled style="opacity:.45"'}>再来一轮</button>
    </div>
  </div>`;
}

function gSummary() {
  GSes.phase = 'result';
  clearSessionPoint();
  renderGram();
}

function bindGram() {
  const box = $('#study-wrap');
  box.querySelectorAll('[data-g]').forEach(b => {
    b.onclick = () => {
      const a = b.dataset.g;
      if (a === 'close') return gEnd();
      if (a === 'flip') { GSes.phase = 'back'; renderGram(); return; }
      if (a === 'again') {
        // 「还没记住」：判一次 Again，直接进下一题，不再考
        gGrade(GSes.cur.id, R.Again);
        GSes.stats.wrong++;
        noteGWrong(GSes.cur.id);
        GSes.rec[GSes.i] = { quiz: null, correct: false, picked: null };
        GSes.i++; gNext(); return;
      }
      if (a === 'known') {
        GSes.quiz = gBuildQuiz(GSes.cur);
        GSes.quizOf[GSes.i] = GSes.quiz;
        GSes.phase = GSes.quiz ? 'quiz' : 'back';
        if (!GSes.quiz) { GSes.i++; gNext(); return; }
        renderGram(); return;
      }
      if (a === 'next') { GSes.i++; gNext(); return; }
      if (a === 'more') {
        // 沿用这一轮的等级：从「初级」进来的，再来一轮还是初级
        startGram('mix', GSes.level);
      }
    };
  });
  box.querySelectorAll('[data-gopt]').forEach(b => { b.onclick = () => gPick(b); });
  // 结算页「这一轮错了」里的条目：点一条单独开一轮，跟详情页「测一测这条」走同一条路
  box.querySelectorAll('[data-gretest]').forEach(b => {
    b.onclick = () => {
      const g = grammarAll().find(x => x.id === b.dataset.gretest);
      if (g) startGram('single', g.level, [g]);
    };
  });
  // 「一起再练」：把这一轮错的重新排一轮，等级沿用本轮，结算口径才不会跳
  const allBad = box.querySelector('[data-gretestall]');
  if (allBad) {
    allBad.onclick = () => {
      const q = gWrongList();
      if (q.length) startGram('single', GSes.level, q);
    };
  }

  // 正面单击翻面（和单词卡一致的手感）
  const card = box.querySelector('[data-gflip]');
  if (card) {
    card.addEventListener('click', e => {
      if (e.target.closest('[data-play]')) return;
      GSes.phase = 'back'; renderGram();
    });
  }
}

/* 单词背词的「继续」也走事件委托，理由跟下面语法那条一样：
   这枚按钮是答完题才动态塞进 #fb-slot 的，只挂 onclick 的话，
   任何一次 DOM 重建都会让它变成一枚点不动的死按钮 —— 而它恰恰是流程里最关键的下一步。
   disabled 只是防连点跳题，下一次 renderStudy 会换一个新节点，不影响后续。 */
document.addEventListener('click', e => {
  const nb = e.target && e.target.closest ? e.target.closest('#fb-slot [data-next]') : null;
  /* isConnected：这枚按钮可能已经被上一次 renderStudy 换掉了
     （答对 1.1 秒后会自动跳下一张），手指落下的那一刻它还在屏幕上，
     click 派发时却已经是脱离文档的旧节点 —— 再推一次就成了白跳一张。 */
  if (!nb || nb.disabled || !nb.isConnected || !Ses.on) return;
  /* 委托是在捕获阶段、注册得比下面「吃掉滑动尾巴」那条更早，
     所以这里得自己判一次：滑动刚结束补发的那一下，不能顺手把下一张也推过去。 */
  if (swallowClick > 0 && Date.now() < swallowUntil) { swallowClick = 0; return; }
  e.preventDefault();
  e.stopPropagation();
  nb.disabled = true;
  Ses.i++;
  nextCard();
}, true);

/* 「下一题 / 看结果」用事件委托兜底。
   这枚按钮是答完题才动态塞进 #fb-slot 的，只挂 onclick 的话，任何一次 DOM 重建
   都会让它变成一个点不动的死按钮 —— 而它恰恰是流程里最关键的下一步。
   委托在捕获阶段接住，disabled 防连点跳题。 */
document.addEventListener('click', e => {
  const nb = e.target && e.target.closest ? e.target.closest('#fb-slot [data-g="next"]') : null;
  if (!nb || nb.disabled || !nb.isConnected || !GSes.on) return;
  if (swallowClick > 0 && Date.now() < swallowUntil) { swallowClick = 0; return; }
  e.preventDefault();
  e.stopPropagation();
  nb.disabled = true;                       // 连点两下不该跳两题
  GSes.i++;
  gNext();
}, true);


/* ==================== 统计 ==================== */
/* ==================== 学习记录（按天回看） ==================== */
function histDays() {
  const h = DB.hist || {};
  return Object.keys(h)
    .filter(k => { const x = h[k]; return x && ((x.n || []).length || (x.r || []).length || (x.w || []).length); })
    .sort().reverse();
}

/* 紧凑的相对日期：今天 / 昨天 / 3 天前 / 8/12 —— 列表行里放得下 */
function relDay(k) {
  const t = new Date(k + 'T00:00:00');
  if (isNaN(t.getTime())) return k;
  const now = new Date(); now.setHours(0, 0, 0, 0);
  const diff = Math.round((now - t) / 86400000);
  if (diff <= 0) return '今天';
  if (diff === 1) return '昨天';
  if (diff < 30) return diff + ' 天前';
  return (t.getMonth() + 1) + '/' + t.getDate();
}

/* 这个词最近一次答错是哪天（靠 hist 反查，没有就返回 null） */
function lastMissDay(id) {
  const h = DB.hist || {};
  const keys = Object.keys(h).sort().reverse();
  for (let i = 0; i < keys.length; i++) {
    if ((h[keys[i]].w || []).indexOf(id) >= 0) return keys[i];
  }
  return null;
}

/* 这个词第一次出现在记录里是哪天（hist 只留 120 天，更早的查不到） */
function firstLearnDay(id) {
  const h = DB.hist || {};
  const keys = Object.keys(h).sort();
  for (let i = 0; i < keys.length; i++) {
    const x = h[keys[i]] || {};
    if ((x.n || []).indexOf(id) >= 0 || (x.r || []).indexOf(id) >= 0) return keys[i];
  }
  return null;
}

/* 完整日期：11 月 20 日 —— 词条页的「首次学习」用它，比相对日期更适合当锚点 */
function dayLabel(k) {
  const t = new Date(k + 'T00:00:00');
  if (isNaN(t.getTime())) return k;
  return (t.getMonth() + 1) + ' 月 ' + t.getDate() + ' 日';
}

function histLabel(k) {
  if (k === todayStr()) return '今天';
  const y = new Date(); y.setDate(y.getDate() - 1);
  if (k === dayStr(y)) return '昨天';
  const d = new Date(k + 'T00:00:00');
  if (isNaN(d.getTime())) return k;
  return (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日 · 周' + '日一二三四五六'[d.getDay()];
}

function viewHistory() {
  const days = histDays();
  if (!days.length) {
    return `<div class="empty" style="margin-top:64px"><div class="ic">∅</div>
      <div class="t">还没有学习记录</div>
      <div class="s">背几个词，这里就会按天记下来</div></div>`;
  }
  const rows = days.map(k => {
    const x = DB.hist[k] || {};
    const nw = (x.n || []).filter(id => id[0] === 'w').length;
    const rw = (x.r || []).filter(id => id[0] === 'w').length;
    const ng = (x.n || []).length - nw + (x.r || []).length - rw;
    const bad = (x.w || []).length;
    const bits = [];
    if (nw) bits.push('新学 ' + nw + ' 词');
    if (rw) bits.push('复习 ' + rw + ' 词');
    if (ng) bits.push('语法 ' + ng + ' 条');
    if (bad) bits.push('错 ' + bad);
    return `<div class="row click" data-go="history/${k}">
      <div class="r-main">
        <div class="r-title">${esc(histLabel(k))}</div>
        <div class="r-sub">${esc(k)}${bits.length ? '　·　' + bits.join('　·　') : ''}</div>
      </div>
      ${ICON.chev}
    </div>`;
  }).join('');
  return `
  <div class="sec-title" style="margin-top:16px">学习记录 · ${days.length} 天</div>
  <div class="card">${rows}</div>
  <div style="font-size:11.5px;line-height:1.8;color:var(--muted);margin-top:14px">
    只保留最近 ${HIST_DAYS} 天。点某一天能看到当天具体学了哪些词、哪些语法。
  </div>`;
}

function viewHistoryDay(k) {
  const x = DB.hist[k] || { n: [], r: [], w: [] };
  const nIds = x.n || [], rIds = x.r || [], missIds = x.w || [];
  const byId = {};
  DATA.words.forEach(w => { byId[w.id] = w; });
  const gById = {};
  grammarAll().forEach(g => { gById[g.id] = g; });

  const block = (title, ids) => {
    // 注意：filter 出来的还是 id，要再 map 成词条对象，不然 w.korean 全是 undefined
    const ws = ids.map(id => byId[id]).filter(Boolean);
    const gs = ids.map(id => gById[id]).filter(Boolean);
    if (!ws.length && !gs.length) return '';
    const parts = [];
    if (ws.length) parts.push(ws.length + ' 词');
    if (gs.length) parts.push(gs.length + ' 条语法');
    return `<div class="sec-title" style="margin-top:16px">${title} · ${parts.join(' · ')}</div>
      <div class="card">
        ${ws.map(w => `<div class="row">
          <div class="r-main click" data-entry="${w.id}">
            <div class="r-title kr" style="font-size:16px">${esc(w.korean)}</div>
            <div class="r-sub">${esc(w.chinese)}</div>
          </div>
          ${missIds.indexOf(w.id) >= 0 ? '<span class="pill acc">答错</span>' : ''}
          ${spk(URLS.word(w.id), 28, null, w.korean)}
        </div>`).join('')}
        ${gs.map(g => `<div class="row">
          <div class="r-main click" data-go="grammar/${esc(g.id)}">
            <div class="r-title kr" style="font-size:15px">${esc(g.form)}</div>
            <div class="r-sub">${esc(g.meaning)}</div>
          </div>
          ${missIds.indexOf(g.id) >= 0 ? '<span class="pill acc">答错</span>' : ''}
          ${ICON.chev}
        </div>`).join('')}
      </div>`;
  };

  const wids = nIds.concat(rIds).filter(id => byId[id]);
  const badWids = missIds.filter(id => byId[id]);
  const empty = !nIds.length && !rIds.length;
  let btns = '';
  if (badWids.length) {
    btns += `<button class="btn btn-primary btn-block" style="margin-top:18px" data-histdrill="${esc(k)}" data-histwrong="1">只练这天错的 ${badWids.length} 个</button>`;
    if (wids.length > badWids.length) {
      btns += `<button class="btn btn-ghost btn-block" style="margin-top:10px" data-histdrill="${esc(k)}">把这天的 ${wids.length} 个词都过一遍</button>`;
    }
  } else if (wids.length) {
    btns += `<button class="btn btn-primary btn-block" style="margin-top:18px" data-histdrill="${esc(k)}">把这天的 ${wids.length} 个词再练一遍</button>`;
  }
  return `
  <div class="sec-title" style="margin-top:16px">
    ${esc(histLabel(k))}
    <span style="font-weight:400;color:var(--muted);font-size:12px;margin-left:6px">${esc(k)}</span>
  </div>
  ${block('新学', nIds)}
  ${block('复习', rIds)}
  ${empty ? `<div class="empty"><div class="ic">∅</div><div class="t">这天没有记录</div></div>` : ''}
  ${btns}`;
}

function viewStats() {
  const days = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date(); d.setDate(d.getDate() - i);
    const k = dayStr(d);
    days.push({ k, label: (d.getMonth() + 1) + '/' + d.getDate(), v: DB.log[k] || { new: 0, review: 0 } });
  }
  const maxV = Math.max(1, ...days.map(d => (d.v.new || 0) + (d.v.review || 0)));

  /* 连续天数：今天还没开始学不算「断了」（今天空着就从昨天往前数，
     只有昨天也没有才是真断）。这条逻辑原来就写对了，只是
     `else if (i > 0) break;` 把「今天这一轮什么都不做」藏在一个空分支里，
     读起来像 bug —— 改成显式 continue，行为一模一样。 */
  let streak = 0;
  for (let i = 0; i < 400; i++) {
    const d = new Date(); d.setDate(d.getDate() - i);
    const k = dayStr(d);
    const l = DB.log[k];
    if (l && (l.new + l.review) > 0) streak++;
    else if (i === 0) continue;        // 今天还没动，不算断
    else break;
  }

  const totalNew = Object.values(DB.log).reduce((a, b) => a + (b.new || 0), 0);
  const totalRev = Object.values(DB.log).reduce((a, b) => a + (b.review || 0), 0);

  const W = 620, H = 150, bw = W / days.length - 8;
  const bars = days.map((d, i) => {
    const tot = (d.v.new || 0) + (d.v.review || 0);
    const h = tot ? Math.max(3, (tot / maxV) * (H - 30)) : 2;
    const x = i * (W / days.length) + 4;
    return `<g>
      <rect x="${x}" y="${H - 22 - h}" width="${bw}" height="${h}" rx="3" fill="${tot ? 'var(--accent)' : 'var(--line)'}" opacity="${tot ? .85 : 1}"/>
      <text x="${x + bw / 2}" y="${H - 8}" font-size="9" fill="var(--muted)" text-anchor="middle">${d.label}</text>
      ${tot ? `<text x="${x + bw / 2}" y="${H - 26 - h}" font-size="9.5" fill="var(--text-2)" text-anchor="middle">${tot}</text>` : ''}
    </g>`;
  }).join('');

  return `
  <div class="stat-grid" style="margin-top:20px">
    <div class="sg card"><div class="n">${streak}</div><div class="l">连续天数</div></div>
    <div class="sg card"><div class="n">${totalNew}</div><div class="l">累计新学</div></div>
    <div class="sg card"><div class="n">${totalRev}</div><div class="l">累计复习</div></div>
  </div>
  <div class="stat-grid" style="margin-top:10px">
    <div class="sg card"><div class="n">${learnedCount()}</div><div class="l">本词本已学</div></div>
    <div class="sg card"><div class="n">${masteredCount()}</div><div class="l">已掌握</div></div>
    <div class="sg card"><div class="n">${wrongCount()}</div><div class="l">错题在册</div></div>
  </div>

  <div class="sec-title">近 14 天学习量</div>
  <div class="card chart-box">
    <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;overflow:visible">${bars}</svg>
    <div style="display:flex;gap:16px;font-size:11.5px;color:var(--muted);margin-top:6px;justify-content:center">
      <span>今日：新 ${todayLog().new || 0} · 复习 ${todayLog().review || 0}</span>
    </div>
  </div>

  <div class="sec-title">当前词本进度</div>
  <div class="card" style="padding:18px">
    <div style="display:flex;justify-content:space-between;font-size:13px;color:var(--muted);margin-bottom:8px">
      <span>${esc(curDeck() ? curDeck().name : '')}</span>
      <span>${learnedCount()} / ${deckSize(curDeck())}</span>
    </div>
    <div class="bar" style="height:6px"><i style="width:${deckSize(curDeck()) ? Math.round(learnedCount() / deckSize(curDeck()) * 100) : 0}%"></i></div>
  </div>

  <div class="sec-title">学习记录</div>
  <div class="card">
    <div class="row click" data-go="history">
      <div class="r-main">
        <div class="r-title">每天学了什么</div>
        <div class="r-sub">按天回看新学与复习的词，能单独再练一遍</div>
      </div>
      <div class="r-val">${histDays().length} 天</div>${ICON.chev}
    </div>
  </div>`;
}

/* ==================== 设置 ==================== */
function viewSettings() {
  const s = DB.settings;
  const accents = [['jade', '#2F5D50'], ['terra', '#B5553C'], ['indigo', '#3D4E8A'], ['plum', '#7A3E5C'], ['ochre', '#96692B'], ['slate', '#3A4750']];
  return `
  <div class="sec-title">学习</div>
  <div class="card">
    <div class="row click" data-go="deck"><div class="r-main"><div class="r-title">当前词本</div></div><div class="r-val">${esc(curDeck() ? curDeck().name : '')}</div>${ICON.chev}</div>
    <div class="row"><div class="r-main"><div class="r-title">每轮新词数</div><div class="r-sub">一次给多少个新词。背完一轮再点「开始背词」就是下一批，不用改这里</div></div>
      <div style="display:flex;align-items:center;gap:12px">
        <button class="tb-btn" data-np="-5" style="width:28px;height:28px;background:var(--line-2)">−</button>
        <span style="font-variant-numeric:tabular-nums;min-width:24px;text-align:center">${s.newPerDay}</span>
        <button class="tb-btn" data-np="5" style="width:28px;height:28px;background:var(--line-2)">＋</button>
      </div>
    </div>
    <div class="row" style="align-items:flex-start;flex-direction:column;gap:10px">
      <div style="width:100%">
        <div class="r-title">学习模式</div>
        <div class="r-sub">${s.mode === 'classic' ? '经典：看词 → 释义 → 四选一验证' : s.mode === 'pure' ? '纯背：一路翻下去，不测试' : '快速：词义同屏自评'}</div>
      </div>
      <div style="display:flex;gap:4px;background:var(--line-2);padding:3px;border-radius:9px;width:100%">
        ${[['classic', '经典'], ['pure', '纯背'], ['quick', '快速']].map(([k, n]) =>
          `<button style="flex:1;height:30px;border-radius:7px;font-size:13px;${s.mode === k ? 'background:var(--surface);font-weight:600;box-shadow:0 1px 3px rgba(0,0,0,.07)' : 'color:var(--muted)'}" data-mode-set="${k}">${n}</button>`).join('')}
      </div>
    </div>
    <div class="row"><div class="r-main"><div class="r-title">自动读单词</div><div class="r-sub">翻到释义面时自动念一遍</div></div>
      <button class="sw-tg${s.autoWord ? ' on' : ''}" data-tg="autoWord" aria-label="自动读单词"><i></i></button></div>
    <div class="row"><div class="r-main"><div class="r-title">自动读例句</div><div class="r-sub">接着逐条把例句念完</div></div>
      <button class="sw-tg${s.autoSent ? ' on' : ''}" data-tg="autoSent" aria-label="自动读例句"><i></i></button></div>
    <div class="row"><div class="r-main"><div class="r-title">缺音频时朗读</div><div class="r-sub">自己导入的词没有配音，用浏览器自带语音顶上。内置音频一律优先，不受影响</div></div>
      <button class="sw-tg${s.ttsFallback !== false ? ' on' : ''}" data-tg="ttsFallback" aria-label="缺音频时朗读"><i></i></button></div>
  </div>

  <div class="sec-title">外观</div>
  <div class="card">
    <div class="row"><div class="r-main"><div class="r-title">主题</div></div>
      <div style="display:flex;gap:4px;background:var(--line-2);padding:3px;border-radius:9px">
        ${[['auto', '跟随'], ['light', '浅色'], ['dark', '深色']].map(([k, n]) =>
          `<button style="height:28px;padding:0 12px;border-radius:7px;font-size:12.5px;${s.theme === k ? 'background:var(--surface);font-weight:600;box-shadow:0 1px 3px rgba(0,0,0,.07)' : 'color:var(--muted)'}" data-theme-set="${k}">${n}</button>`).join('')}
      </div>
    </div>
    <div class="row" style="align-items:flex-start;flex-direction:column;gap:10px">
      <div class="r-title">主题色</div>
      <div class="swatches">
        ${accents.map(([k, c]) => `<button class="sw ${s.accent === k ? 'on' : ''}" data-accent-set="${k}" style="background:${c}"></button>`).join('')}
      </div>
    </div>
  </div>

  <div class="sec-title">数据</div>
  <div class="card">
    <div class="row"><div class="r-main"><div class="r-title">本地音频</div><div class="r-sub">词、例句、字母、变位形的发音都已内置，不联网也能听</div></div><div class="r-val">已内置</div></div>
    <div class="row"><div class="r-main"><div class="r-title">桌面快捷键</div><div class="r-sub">1–4 选项 · 空格/回车 翻面与继续 · ← → 切栏目 / 上一题下一题 · 两侧圆钮同理</div></div><div class="r-val">可用</div></div>
    <div class="row click" data-act="archinfo"><div class="r-main"><div class="r-title">存档体检</div><div class="r-sub">${persistLine()}</div></div><div class="r-val">${persistSize()}</div>${ICON.chev}</div>
    <div class="row click" data-act="export"><div class="r-main"><div class="r-title">导出学习进度</div><div class="r-sub">下载 JSON，同时复制到剪贴板</div></div>${ICON.chev}</div>
    <div class="row click" data-act="restore"><div class="r-main"><div class="r-title">恢复学习进度</div><div class="r-sub">粘贴备份或选文件，本机已有的不覆盖</div></div>${ICON.chev}</div>
    <div class="row click" data-act="reset"><div class="r-main"><div class="r-title" style="color:var(--warn)">清空全部进度</div><div class="r-sub">不可恢复</div></div>${ICON.chev}</div>
  </div>

  <div class="pay-cta click" data-go="support">
    <span class="pay-cta-ico">${ICON.heart}</span>
    <span class="pay-cta-txt"><b>赞赏支持</b><i>全部功能免费，赞赏纯属自愿，不解锁任何东西</i></span>
    ${ICON.chev}
  </div>

  <div class="about-foot">
    한글·学 v1.0 · 识别型韩语学习 · FSRS 记忆调度<br>
    发音：Microsoft Edge TTS（首尔音）· 词库与音频全在本地
  </div>`;
}

/* ==================== 赞赏 ==================== */
// 收款码图片按约定路径放，放上去就自动显示：
//   assets/pay/wechat.png   微信赞赏码 / 收款码
//   assets/pay/alipay.png   支付宝收款码
// 图片缺失时整块隐藏 —— 线上不给访客看到空框；只有本机（localhost / file://）
// 才把「图该放哪儿」的提示露出来，方便自己调试。
const PAY = [
  { k: 'wechat', name: '微信', brand: '#07C160', file: 'assets/pay/wechat.png', tip: '微信扫一扫，或长按识别' },
  { k: 'alipay', name: '支付宝', brand: '#1677FF', file: 'assets/pay/alipay.png', tip: '支付宝扫一扫，或长按识别' },
];

function viewSupport() {
  const boxes = PAY.map(p => `
    <div class="pay-box" data-pay="${p.k}" style="--brand:${p.brand}">
      <div class="pay-hd">
        <span class="pay-brand">${p.name}</span>
        <span class="pay-sub">${p.name}扫一扫</span>
      </div>
      <img class="pay-img" src="${p.file}" alt="${p.name}收款码" decoding="async">
      <div class="pay-hint pc">用手机扫这个码</div>
      <div class="pay-hint mob">长按二维码保存到相册<br>再打开「${p.name}」→ 扫一扫 → 相册</div>
    </div>`).join('');

  return `
  <div class="pay-hero">
    <div class="pay-kicker">${ICON.heart} 赞赏支持</div>
    <div class="pay-t">谢谢你把韩语学下去</div>
    <div class="pay-s">这里的功能全部免费——没有会员、没有广告、没有「看广告解锁下一课」。
      音频、词库、语法都是本地文件，跑在你自己的设备上。<br>
      如果你觉得它省了你的时间，可以自愿打赏一杯咖啡的钱。<b>不打赏也不影响任何东西。</b></div>
  </div>

  <div class="pay-grid">${boxes}</div>

  <div class="pay-dev" id="pay-dev" hidden>
    本机提示：还没找到收款码图片。把图片放到下面这两个位置，刷新即可显示（线上访客看不到这条提示）。<br>
    <code>assets/pay/wechat.png</code> · <code>assets/pay/alipay.png</code><br>
    建议：正方形 PNG，边长 600px 以上；微信「我 → 服务 → 收付款 → 赞赏码」可保存原图。
  </div>

  <div class="pay-foot">钱不进服务器——这个页面没有后端，收款码只是一张静态图片。</div>`;
}

/* ==================== 事件绑定 ==================== */
function bindView() {
  // 赞赏码：图不存在就整块藏掉，线上不留空框；本机才把「该放哪儿」露出来
  const payBoxes = [...document.querySelectorAll('[data-pay]')];
  if (payBoxes.length) {
    const local = /^(localhost|127\.0\.0\.1|\[::1\]|)$/.test(location.hostname);
    const grid = document.querySelector('.pay-grid');
    let alive = payBoxes.length;
    const gone = () => {
      // 只剩一张时让它居中占满，别挤在左边半列里
      if (--alive === 1 && grid) grid.classList.add('single');
      if (alive > 0) return;
      const n = document.querySelector('#pay-dev');
      if (n && local) n.hidden = false;
    };
    payBoxes.forEach(box => {
      const img = box.querySelector('img');
      let settled = false;
      const kill = () => {
        if (settled) return;
        settled = true;
        box.style.display = 'none';
        gone();
      };
      const good = () => { if (settled) return; settled = true; box.classList.add('ok'); };
      img.addEventListener('error', kill);
      img.addEventListener('load', good);
      if (img.complete) (img.naturalWidth > 0 ? good : kill)();
    });
  }
  document.querySelectorAll('[data-go]').forEach(b => {
    b.onclick = () => {
      const g = b.dataset.go.split('/');
      // 只有「别混」里那种跳转记来路；上下条按钮保持原来的返回列表
      if (b.dataset.gvia && route.name === 'grammar' && route.arg && g[0] === 'grammar') {
        gTrail.push(route.arg);
      }
      go(g[0], g[1] || null);
    };
  });
  document.querySelectorAll('[data-tg]').forEach(b => {
    b.onclick = () => {
      const k = b.dataset.tg;
      DB.settings[k] = !DB.settings[k];
      if (k === 'autoWord') DB.meta.autoTouched = 1;   // 用户自己动过，以后别再替他改默认值
      save();
      b.classList.toggle('on', !!DB.settings[k]);
      toast(DB.settings[k] ? '已开启' : '已关闭');
    };
  });
  document.querySelectorAll('[data-entry]').forEach(b => {
    b.onclick = () => go('entry', b.dataset.entry);
  });

  // 学习记录某一天的「再练一遍」：只排那天的词
  document.querySelectorAll('[data-histdrill]').forEach(b => {
    b.onclick = () => {
      const x = (DB.hist || {})[b.dataset.histdrill] || {};
      // data-histwrong=1 是「只练这天错的」，否则整天的词都过一遍
      const ids = b.dataset.histwrong ? (x.w || []) : (x.n || []).concat(x.r || []);
      startSession('hist', ids);
    };
  });

  // 语法列表：等级筛选 + 搜索。都是就地过滤 DOM，不重新渲染，避免输入框失焦。
  const gs = $('#g-search');
  if (gs) {
    // 主列表 = 未学；折叠区 = 已学过。两边共用同一套筛选口径。
    const lvOk = it => gFilter === '全部' || gFilter === '未学' || it.dataset.level === gFilter;
    const applyG = () => {
      const q = gs.value.trim().toLowerCase();
      gQuery = gs.value;
      const hit = it => !q || it.dataset.k.indexOf(q) >= 0;

      let shown = 0;
      document.querySelectorAll('#g-list .g-item').forEach(it => {
        const vis = lvOk(it) && hit(it);
        it.style.display = vis ? '' : 'none';
        if (vis) shown++;
      });

      let doneHit = 0;
      const doneBox = $('#g-list-done');
      if (doneBox) {
        doneBox.querySelectorAll('.g-item').forEach(it => {
          // 筛「未学」时，已学过的一条都不该露面
          const vis = gFilter !== '未学' && lvOk(it) && hit(it);
          it.style.display = vis ? '' : 'none';
          if (vis) doneHit++;
        });
        // 搜到了就自动展开，搜索框清空后回到用户自己的折叠状态
        doneBox.hidden = q ? doneHit === 0 : !gDoneOpen;
        // 当前等级下已学过的条数（搜索不算在里面，搜索是「匹配 M」那一半）
        const lvDone = [...doneBox.querySelectorAll('.g-item')].filter(it => lvOk(it)).length;
        // 这一档一条都没学过（比如刚开始只学初级，筛到高级）就别留一个「已学过 0 条」的折叠条
        const foldWrap = $('#g-fold');
        if (foldWrap) foldWrap.hidden = lvDone === 0;
        const txt = $('#g-fold-txt');
        if (txt) {
          /* 数的是「筛完还在这一档里的」，不是 DOM 里的全部。
             以前筛到初级，标题写「已学过 11 条」，展开只有 3 条 —— 标题跟自己列的东西对不上。 */
          txt.textContent = q ? `✓ 已学过 ${lvDone} 条　匹配 ${doneHit}` : `✓ 已学过 ${lvDone} 条`;
        }
        const ar = document.querySelector('.g-fold-ar');
        if (ar) ar.textContent = doneBox.hidden ? '展开' : '收起';
      }

      const none = $('#g-none');
      if (none) none.hidden = shown + doneHit > 0;
    };
    gs.addEventListener('input', applyG);
    document.querySelectorAll('[data-gf]').forEach(b => {
      b.addEventListener('click', () => {
        gFilter = b.dataset.gf;
        document.querySelectorAll('[data-gf]')
          .forEach(x => x.classList.toggle('on', x.dataset.gf === gFilter));
        applyG();
        // 「开始背诵」要跟着筛选换口径：筛到初级就只背初级。
        // 列表是就地过滤 DOM（不重渲染，免得输入框失焦），所以按钮得手动同步一次。
        const sb = document.querySelector('[data-gstart]');
        if (sb) sb.textContent = gStartLabel(gStartLevel());
        syncGSub();
      });
    });
    applyG();          // 从详情页返回时把之前的筛选状态还原
  }
  // 「已学会」折叠区
  const foldBtn = document.querySelector('[data-gfold]');
  if (foldBtn) {
    foldBtn.onclick = () => {
      gDoneOpen = !gDoneOpen;
      const box = $('#g-list-done');
      if (box) box.hidden = !gDoneOpen;
      const ar = foldBtn.querySelector('.g-fold-ar');
      if (ar) ar.textContent = gDoneOpen ? '收起' : '展开';
    };
  }
  // 详情页：标记已学会
  const gd = document.querySelector('[data-gdone]');
  if (gd) {
    gd.onclick = () => {
      gToggleDone(gd.dataset.gdone);
      render();                 // 按钮状态要跟着变
      window.scrollTo(0, 0);
    };
  }
  // 详情页：单条测验
  const gt = document.querySelector('[data-gtest]');
  if (gt) {
    gt.onclick = () => {
      const one = grammarAll().filter(x => x.id === gt.dataset.gtest);
      // 带上这条自己的等级：结算页的「还剩 N 条」和「再来一轮」都跟它对齐，
      // 否则单测一条高级语法，结算页会说「还剩 210 条没学」，像筛选没生效
      if (one.length) startGram('single', one[0].level, one);
    };
  }
  // 语法列表：开始背诵（带上当前筛选的等级）
  document.querySelectorAll('[data-gstart]').forEach(b => {
    b.onclick = () => startGram(b.dataset.gstart || 'mix', gStartLevel());
  });
  document.querySelectorAll('[data-act]').forEach(b => {
    b.onclick = () => {
      const a = b.dataset.act;
      if (a === 'start') {
        // 「开始背词」= 背新词。复习单独走「等待复习」那个格子（也支持长按顺延）。
        // 只要词本还有没背过的，就一直给新词；背完一轮再点就是下一批。
        const m = DB.settings.mode;
        if (m === 'pure') startSession('pure');
        else if (freshWords().length) startSession('new');
        else if (dueWords().length) startSession('review');
        else toast('这个词本的新词都背过了 · 换一个词本试试');
      }
      if (a === 'review') {
        if (b.dataset.lp === '1') { b.dataset.lp = ''; return; }
        startSession('review');
      }
      if (a === 'new') startSession('new');
      if (a === 'resume') {
        const rp = resumePoint();
        if (!rp) { toast('没有可以接着来的进度'); render(); return; }
        if (rp.g) startGram('resume', rp.level, rp.ids, rp.i);
        else startSession('resume', rp.ids, rp.i);
      }
      if (a === 'pure') startSession('pure');
      if (a === 'quick') startSession('quick');
      if (a === 'test') startSession('test');
      if (a === 'drill') startSession('wrong');
      if (a === 'morelist') { listLimit += 100; render(); return; }
      if (a === 'starfold') { starOpen = !starOpen; render(); return; }
    if (a === 'declare') {
        const t = document.querySelector('#conj-box');
        if (t) t.classList.remove('open');
        document.querySelectorAll('.collapse').forEach(c => c.classList.remove('open'));
        toast('全部变位表已收起');
      }
      if (a === 'import') { const f = $('#file-import'); if (f) f.click(); }
      if (a === 'export') doExport();
      if (a === 'restore') openRestoreSheet();
      if (a === 'archinfo') openArchiveSheet();
      if (a === 'reset') {
        if (confirm('确定清空所有学习进度、笔记与统计？此操作不可恢复。')) {
          localStorage.removeItem(SKEY);
          localStorage.removeItem(BKEY);   // 副本一起删，否则下次启动会被「复活」
          DB = JSON.parse(JSON.stringify(DEFAULTS));
          save(); applyTheme(); go('home'); toast('已重置');
        }
      }
    };
  });
  document.querySelectorAll('[data-open]').forEach(b => {});

  // 词典搜索
  const di = $('#dict-input');
  if (di) {
    di.oninput = () => {
      dictQ = di.value;
      const q = dictQ.trim().toLowerCase();
      const r0 = q ? searchWords() : null;
      let list = r0 ? r0.list : shuffle(DATA.words).slice(0, 30);
      // 局部刷新列表，保持输入焦点
      const card = $('#view .card');
      if (!card) return;
      card.innerHTML = list.length ? list.map(w => `
        <div class="row click" data-entry="${w.id}">
          <div class="r-main"><div class="r-title kr" style="font-size:17px">${esc(w.korean)}</div>
          <div class="r-sub">${esc(w.chinese)}　·　${esc(w.pos)}${w.topik ? '　·　TOPIK ' + w.topik : ''}</div></div>
          ${statePill(w)}${ICON.chev}
        </div>`).join('') : '<div class="empty"><div class="ic">∅</div><div class="t">没有匹配的单词</div></div>';
      card.querySelectorAll('[data-entry]').forEach(b => { b.onclick = () => go('entry', b.dataset.entry); });
      const t = $('#view .sec-title');
      if (t && q) t.textContent = searchHeading(r0.total);
    };
  }

  document.querySelectorAll('[data-star]').forEach(b => {
    b.onclick = () => { openStar(b.dataset.star); render(); };
  });
  document.querySelectorAll('[data-note]').forEach(b => {
    b.onclick = () => { openNote(b.dataset.note); render(); };
  });
  document.querySelectorAll('[data-master]').forEach(b => {
    b.onclick = (e) => { e.stopPropagation(); toggleMaster(b.dataset.master); };
  });
  document.querySelectorAll('[data-deck]').forEach(b => {
    b.onclick = () => {
      DB.settings.deck = b.dataset.deck; save();
      toast('已切换到「' + curDeck().name + '」');
      go('home');
    };
  });
  document.querySelectorAll('[data-np]').forEach(b => {
    b.onclick = () => {
      DB.settings.newPerDay = Math.max(5, Math.min(200, DB.settings.newPerDay + (+b.dataset.np)));
      save(); render();
    };
  });
  document.querySelectorAll('[data-mode-set]').forEach(b => {
    b.onclick = () => { DB.settings.mode = b.dataset.modeSet; save(); render(); };
  });
  document.querySelectorAll('[data-theme-set]').forEach(b => {
    b.onclick = () => { DB.settings.theme = b.dataset.themeSet; save(); applyTheme(); render(); };
  });
  document.querySelectorAll('[data-accent-set]').forEach(b => {
    b.onclick = () => { DB.settings.accent = b.dataset.accentSet; save(); applyTheme(); render(); };
  });
  document.querySelectorAll('[data-toggle]').forEach(b => {
    b.onclick = () => {
      const box = document.getElementById(b.dataset.toggle);
      if (box) box.classList.toggle('open');
    };
  });
  // 长按「等待复习」→ 顺延到明天（复习债务缓解）
  const lpCard = document.querySelector('[data-longpress="due"]');
  if (lpCard) {
    let lpTimer = null;
    lpCard.addEventListener('pointerdown', () => {
      lpTimer = setTimeout(() => {
        lpTimer = null;
        const list = dueWords();
        if (!list.length) { toast('当前没有到期单词'); return; }
        lpCard.dataset.lp = '1';
        if (!confirm('把今天到期的 ' + list.length + ' 个词顺延到明天？\n\n进度不会丢，只是把复习推迟，用来缓解积压。')) return;
        const tomorrow = Date.now() + 86400000;
        list.forEach(w => { DB.progress[w.id].due = tomorrow; });
        save(); render();
        toast('已顺延 ' + list.length + ' 个词');
      }, 700);
    });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev =>
      lpCard.addEventListener(ev, () => { if (lpTimer) { clearTimeout(lpTimer); lpTimer = null; } }));
  }

  const fi = $('#file-import');
  if (fi) fi.onchange = () => doImport(fi.files[0]);

  bindAlpha();
}

function doExport() {
  const txt = JSON.stringify(DB, null, 2);
  const blob = new Blob([txt], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'krlearn-progress-' + todayStr() + '.json';
  a.click();
  // 手机上把下载的文件再找出来很别扭，顺手复制一份到剪贴板，粘进备忘录就是备份
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(
        () => toast('已导出，并复制到剪贴板'),
        () => toast('已导出')
      );
      return;
    }
  } catch (e) {}
  toast('已导出');
}

function doImport(file) {
  if (!file) return;
  const r = new FileReader();
  r.onload = () => {
    try {
      const arr = JSON.parse(r.result);
      if (!Array.isArray(arr) || !arr.length) throw new Error('需要一个数组');
      const ids = [];
      arr.forEach((it, i) => {
        if (!it.korean || !it.chinese) return;
        const id = 'c' + Date.now().toString(36) + i;
        DATA.words.push({
          id, korean: it.korean, chinese: it.chinese,
          pos: it.pos || '名词', topik: it.topik || 0, irregular: it.irregular || 'none',
          examples: it.examples || []
        });
        DATA.wordMap[id] = DATA.words[DATA.words.length - 1];
        ids.push(id);
      });
      if (!ids.length) throw new Error('没有有效词条');
      DB.customDecks.push({ id: 'custom' + Date.now(), name: file.name.replace(/\.json$/i, ''), type: '自定义', words: ids });
      DB.settings.deck = DB.customDecks[DB.customDecks.length - 1].id;
      save();
      toast('导入 ' + ids.length + ' 词，已切换');
      go('home');
    } catch (e) { toast('导入失败：' + e.message); }
  };
  r.readAsText(file, 'utf-8');
}

/* ==================== 设备适配：底部导航 + 左右滑动 ====================
   两条独立的手势通道：
     浏览页  —— 主栏目之间左右滑切换；子页右滑回上一级（等同返回键）
     学习页  —— 卡片随手指轻微跟手，左滑=左边那个按钮，右滑=右边那个按钮
   答题阶段一律不接管手势：滑一下误选个选项，代价太大。
============================================================ */
const TAB_SEQ = ['home', 'alpha', 'dict', 'grammar', 'settings'];
const HAS_TOUCH = (() => {
  /* 只认「主要输入方式是手指」，用来决定提示写「左滑」还是「←」。
     以前兜了 'ontouchstart' in window，结果带触摸屏的笔记本（平时用鼠标键盘）
     也显示「左滑 / 右滑」，提示里压根没提方向键，键盘用户自然以为键盘管不了左右。

     现在的顺序：
       ① (pointer: coarse) —— 手机 / 平板，标准做法
       ② 没有精确指针 + 有触摸事件 —— 兜底老安卓 WebView、不实现 pointer 媒体查询的浏览器
     触摸屏笔记本会命中 (pointer: fine)，走键盘提示；手指滑动照样能用。 */
  try {
    if (matchMedia('(pointer: coarse)').matches) return true;
    return !matchMedia('(pointer: fine)').matches && 'ontouchstart' in window;
  } catch (e) { return 'ontouchstart' in window; }
})();

// 子页跟父栏目同亮：entry → dict，list/note/sent/deck/stats/support → settings
function tabOf(name) {
  if (name === 'dict' || name === 'entry') return 'dict';
  if (name === 'grammar') return 'grammar';
  if (name === 'home') return 'home';
  if (name === 'alpha') return 'alpha';
  return 'settings';
}
function syncTabbar() {
  const bar = $('#tabbar'); if (!bar) return;
  const cur = tabOf(route.name);
  bar.querySelectorAll('.tb-item').forEach(b => {
    const on = b.dataset.tab === cur;
    b.classList.toggle('on', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
}
document.querySelectorAll('#tabbar .tb-item').forEach(b => {
  b.addEventListener('click', () => {
    const t = b.dataset.tab;
    if (tabOf(route.name) === t) {
      // 已经在同区：子页回顶层，顶层就滚回页面顶部（App 里的通行做法）
      if (route.arg || route.name !== t) go(t);
      else window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const dir = TAB_SEQ.indexOf(t) > TAB_SEQ.indexOf(tabOf(route.name)) ? 1 : -1;
    go(t, null, true, dir);
  });
});

const SW_LOCK = 12;      // 超过这个位移才判定方向
const SW_DIST = 58;      // 松手时超过这个距离就翻页
const SW_VEL = 0.45;     // 或者距离够短但速度够快（px/ms）
let G = null;            // 当前手势
let swallowClick = 0, swallowUntil = 0;

function swipeTargetOf(dir) {   // dir: 1 = 手指向右（回上一屏），-1 = 手指向左（去下一屏）
  const onTab = TAB_SEQ.indexOf(route.name) >= 0 && !route.arg;
  if (onTab) {
    const j = TAB_SEQ.indexOf(route.name) + (dir > 0 ? -1 : 1);
    return (j >= 0 && j < TAB_SEQ.length) ? { kind: 'tab', name: TAB_SEQ[j] } : null;
  }
  return dir > 0 ? { kind: 'back' } : null;
}

function studySwipeActs(byArrow) {
  // 语法背诵跟单词背词共用 #study-wrap 这套外壳，动作表却不一样（按钮叫 data-g），
  // 先分流出去，否则语法里滑动 / 方向键全都没反应。
  if (typeof GSes !== 'undefined' && GSes.on) return gStudyActs(byArrow);
  if (!Ses.on) return null;
  const box = $('#study-wrap');
  const un = box.querySelector('[data-act="unknown"]');
  const L = un ? () => un.click() : null;
  if (Ses.phase === 'quiz' || Ses.phase === 'quiz-review') {
    // 左滑下一题 / 右滑上一题。这里不调 .click()，避免和「吞掉尾随点击」的判定纠缠
    // 键盘要反过来：→ 是「往后走」= 下一题。手指往左滑是「把内容推到左边」，
    // 方向感和按键不是一回事，两套各按各的直觉来。
    return byArrow
      ? { l: () => quizSlide(-1), r: () => quizSlide(1) }
      : { l: () => quizSlide(1), r: () => quizSlide(-1) };
  }
  if (Ses.phase === 'front') {
    const fl = box.querySelector('[data-act="flip"]');
    return fl ? { l: L, r: () => fl.click() } : null;
  }
  if (Ses.phase === 'back') {
    const kn = box.querySelector('[data-act="known"]');
    if (kn) return { l: L, r: () => kn.click() };
    // 纯背模式背面没有「认识 / 不认识」，只有一个「下一个 →」。
    // 以前这里只认 data-act="known"，纯背翻到背面后方向键就悬空了 ——
    // 动作表返回 null，arrowNav 仍然吞掉按键（学习层不能掉到栏目切换），
    // 结果就是卡片永远停在第一张，看着像键盘坏了。
    const np = box.querySelector('[data-act="next-pure"]');
    if (np) return { l: null, r: () => np.click() };
    return null;
  }
  if (Ses.phase === 'quick') {
    const kn = box.querySelector('[data-act="known-fast"]');
    return kn ? { l: L, r: () => kn.click() } : null;
  }
  return null;
}

/* 语法背诵的动作表。按钮走 data-g，跟单词那边不是一套：
   正面只有「看讲解」，背面是「还没记住 / 记住了，测一下」。
   测验页没有上一题下一题（答完才出下一题），返回 null 让方向键什么都不做。 */
function gStudyActs(byArrow) {
  if (typeof GSes === 'undefined' || !GSes.on) return null;
  const box = $('#study-wrap');
  const pick = sel => { const b = box.querySelector(sel); return b ? () => b.click() : null; };
  if (GSes.phase === 'front') {
    const fl = pick('[data-g="flip"]');
    return fl ? { l: null, r: fl } : null;      // 正面没有「还没记住」，左滑/← 不接管
  }
  if (GSes.phase === 'back') {
    const kn = pick('[data-g="known"]');
    const ag = pick('[data-g="again"]');
    return kn ? { l: ag, r: kn } : null;
  }
  if (GSes.phase === 'quiz') {
    /* 答完之后 → 就是「下一题」，跟单词那边的答题面一致；
       还没答就什么都不做 —— 语法这里没有跳过，硬给一个「跳过」等于帮人放水。 */
    const nx = pick('[data-g="next"]');
    return nx ? { l: null, r: nx } : null;
  }
  return null;
}

/* 方向键和两侧翻页按钮共用的一套动作。
   dir: 1 = 往后（→ 键 / 右侧按钮），-1 = 往前（← 键 / 左侧按钮）。
   返回 true 表示「这一下有着落」，调用方据此决定要不要 preventDefault ——
   没着落就得放行，否则方向键连滚页面都滚不动。 */
function arrowNav(dir) {
  const gOn = typeof GSes !== 'undefined' && GSes.on;
  if (Ses.on || gOn) {
    const acts = Ses.on ? studySwipeActs(true) : gStudyActs(true);
    const fn = acts && (dir > 0 ? acts.r : acts.l);
    kwPopHide();
    if (fn) fn();
    // 学习层里一律算有着落：浮层还盖在页面上，绝不能掉到栏目切换，
    // 否则底下的页面被换掉，等于把人从正在背的卡里踢出去。
    return true;
  }
  // 手势方向与按键方向相反，原因见 studySwipeActs 里那段注释
  const t = swipeTargetOf(dir > 0 ? -1 : 1);
  if (!t) return false;
  kwPopHide();
  if (t.kind === 'tab') go(t.name, null, true, dir);
  else doBack(dir);
  return true;
}

/* ---------- 桌面端两侧的翻页按钮 ----------
   键盘已经接了，但还是会遇到「按了没反应」的环境：内嵌预览面板里的 iframe
   不一定拿得到键盘焦点，或者用户压根没把窗口点活。功能全押在 keydown 上，
   焦点一丢就等于没有。所以给鼠标补一条同样的出口：左右两侧各一个小圆钮，
   动作走同一个 arrowNav，不会和键盘走偏。
   触摸设备不装 —— 那里本来就能滑，多两个圆钮只会挡内容。 */
let pagerEl = null;

function syncPager() {
  if (!pagerEl) return;
  const inStudy = Ses.on || (typeof GSes !== 'undefined' && GSes.on);
  const prev = !inStudy && !!swipeTargetOf(1);
  const next = !inStudy && !!swipeTargetOf(-1);
  pagerEl.querySelector('[data-pager="-1"]').classList.toggle('hide', !prev);
  pagerEl.querySelector('[data-pager="1"]').classList.toggle('hide', !next);
  pagerEl.classList.toggle('hide', !prev && !next);
}

function mountPager() {
  if (HAS_TOUCH || pagerEl) return;
  const chev = d => '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" ' +
    'stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="' + d + '"/></svg>';
  pagerEl = document.createElement('div');
  pagerEl.className = 'pager hide';
  pagerEl.innerHTML =
    '<button class="pager-btn" data-pager="-1" aria-label="上一页" title="上一页（←）">' + chev('M15 6l-6 6 6 6') + '</button>' +
    '<button class="pager-btn" data-pager="1" aria-label="下一页" title="下一页（→）">' + chev('M9 6l6 6-6 6') + '</button>';
  document.body.appendChild(pagerEl);
  pagerEl.addEventListener('click', e => {
    const b = e.target.closest('[data-pager]');
    if (!b) return;
    arrowNav(+b.dataset.pager);
    syncPager();
  });
  // 学习层是直接改 #study-wrap 的 display 开合的，不走 render()，盯属性最省事
  const sw = $('#study-wrap');
  if (sw && window.MutationObserver) {
    new MutationObserver(syncPager).observe(sw, { attributes: true, attributeFilter: ['style', 'class'] });
  }
  syncPager();
}

// 起点落在这些地方就别接管：表单、横向滚动区
function swipeIgnored(t) {
  if (!t || !t.closest) return true;
  if (t.closest('input, textarea, select, [contenteditable="true"]')) return true;
  if (t.closest('.g-filters, .syl-table, .tabs, .chips, .match-grid')) return true;
  for (let n = t; n && n !== document.body; n = n.parentElement) {
    if (n.scrollWidth > n.clientWidth + 8) {
      const ox = getComputedStyle(n).overflowX;
      if (ox === 'auto' || ox === 'scroll') return true;
    }
  }
  return false;
}

document.addEventListener('touchstart', e => {
  /* 上一笔滑动留下的「吃掉紧随其后的那个 click」标记，遇到新手势就作废。
     滑动结束时浏览器补发的那个 click 会紧跟着过来（几毫秒内），照吃不误；
     但手指真的又按下来了，说明这是一次新的点击，不该被上一笔连坐。
     以前只按 400ms 时间窗判，滑完一页顺手点「继续」经常点不动 —— 就是这个窗在吞。 */
  swallowClick = 0;
  if (e.touches.length !== 1) { G = null; return; }
  const t = e.target, p = e.touches[0];
  const study = !!t.closest('#study-wrap');
  const acts = study ? studySwipeActs() : null;
  if (study && !acts) { G = null; return; }
  if (!study && swipeIgnored(t)) { G = null; return; }
  // 起点在按钮 / 选项 / 点词这类「按一下就该有反应」的东西上，不接管横向手势。
  // 原因：手势一旦接管就会 preventDefault，被拦掉的那次触摸就不会再合成 click。
  //   ① 学习页的按钮决定流程（下一题 / 认识 / 显示释义），点空一次用户就以为卡死了，
  //      而想滑动的人改在题干、卡片上滑完全不影响 —— 所以学习页的按钮一律让给点击。
  //   ② .kw（例句里可点的词）目标本来就小，稍微一抖就被判成滑动，点词会没反应。
  // 至于首页、栏目页那些按钮：它们被吞顶多再点一次，裁决不会卡死流程，保留滑动优先。
  if (t.closest('.kw')) { G = null; return; }
  if (study && t.closest('button, a, input, textarea, select, [data-play]')) { G = null; return; }
  G = {
    x: p.clientX, y: p.clientY, t0: Date.now(), dx: 0, dy: 0, axis: '',
    study, acts, target: null, moved: false,
    card: study ? (t.closest('.flashcard') || t.closest('.q-stem')) : null,
    view: study ? null : $('#view')
  };
}, { passive: true });

document.addEventListener('touchmove', e => {
  if (!G) return;
  const p = e.touches[0]; if (!p) return;
  const dx = p.clientX - G.x, dy = p.clientY - G.y;
  if (!G.axis) {
    if (Math.abs(dx) < SW_LOCK && Math.abs(dy) < SW_LOCK) return;
    G.axis = Math.abs(dx) > Math.abs(dy) * 1.4 ? 'x' : 'y';
    if (G.axis === 'y') { G = null; return; }        // 竖向：还给页面滚动
  }
  G.dx = dx; G.dy = dy;
  if (!G.target) {
    G.target = G.study ? { kind: 'study' } : swipeTargetOf(dx > 0 ? 1 : -1);
    if (!G.target) { G = null; return; }             // 无处可去，不抢手势
  }
  if (e.cancelable) e.preventDefault();
  G.moved = true;

  if (G.study) {
    if (G.card) {
      // 长按复制是 560ms 计时器，手指一横移就得取消，否则复制提示会盖住卡片
      G.card.dispatchEvent(new Event('pointerleave'));
      const damp = Math.max(-1, Math.min(1, dx / 200));
      const fl = G.card.classList.contains('flashcard');
      G.card.style.transition = 'none';
      // 卡片带一点旋转更像实体牌；答题页只平移，转起来会晃眼
      G.card.style.transform = 'translateX(' + (dx * (fl ? 0.24 : 0.16)) + 'px)' +
        (fl ? ' rotate(' + (damp * 1.8) + 'deg)' : '');
    }
    return;
  }
  if (G.view) {
    G.view.style.transform = 'translateX(' + (dx * 0.36) + 'px)';
    G.view.style.opacity = String(1 - Math.min(0.45, Math.abs(dx) / 760));
  }
}, { passive: false });

function swipeReset(el) {
  if (!el) return;
  el.style.transition = 'transform .22s cubic-bezier(.22,.7,.3,1), opacity .22s ease';
  el.style.transform = '';
  el.style.opacity = '';
  setTimeout(() => { el.style.transition = ''; }, 240);
}

document.addEventListener('touchend', () => {
  const g = G; G = null;
  if (!g || g.axis !== 'x') return;
  const dt = Math.max(1, Date.now() - g.t0);
  const dx = g.dx;
  const far = Math.abs(dx) > SW_DIST || (Math.abs(dx) > 26 && Math.abs(dx) / dt > SW_VEL);

  if (g.study) {
    if (g.card) swipeReset(g.card);
    // 没滑够距离 = 那一下本来就不是翻页，是手抖。
    // 这时候绝不能吞点击，否则用户「滑了一下没翻页，紧接着点下一题」就会点空。
    if (!far || !g.acts) return;
    swallowClick = 1; swallowUntil = Date.now() + 400;
    const act = dx < 0 ? g.acts.l : g.acts.r;
    if (act) setTimeout(act, 60);      // 等卡片归位一下再切，不然动作和回弹打架
    return;
  }

  if (g.moved) { swallowClick = 1; swallowUntil = Date.now() + 400; }

  if (far && g.target) {
    const v = $('#view');
    const out = (dx > 0 ? 1 : -1) * Math.min(window.innerWidth * 0.55, 320);
    if (v) {
      v.style.transition = 'transform .16s ease, opacity .16s ease';
      v.style.transform = 'translateX(' + out + 'px)';
      v.style.opacity = '0';
    }
    setTimeout(() => {
      if (g.target.kind === 'tab') go(g.target.name, null, true, dx > 0 ? -1 : 1);
      else doBack(dx > 0 ? -1 : 1);
    }, 120);
  } else if (g.view) {
    swipeReset(g.view);
  }
});

document.addEventListener('touchcancel', () => {
  const g = G; G = null;
  if (!g) return;
  swipeReset(g.view);
  swipeReset(g.card);
}, { passive: true });

// 滑动结束后浏览器还会补发一个 click（落到刚落位的元素上）。这一个必须吃掉。
// 但程序自己 element.click() 派发的是 untrusted —— 学习页滑动的动作就是靠它触发的，
// 不能一起吞掉，否则右滑等于什么都没做。
document.addEventListener('click', e => {
  if (!e.isTrusted) return;
  if (swallowClick > 0 && Date.now() < swallowUntil) {
    swallowClick = 0;
    e.stopPropagation();
    e.preventDefault();
  }
}, true);

/* ==================== 启动 ==================== */
/* 曾经注册过的那批人，进度存在「krlearn.v1.<用户名>」下面。
 * 账号功能下线后主键读不到东西，会看到一个空 App —— 这里把最新的一份搬回来。
 * 只在主键为空时动，平时零影响。 */
function rescueArchive() {
  try {
    if (localStorage.getItem(SKEY)) return;
    let best = null, bt = -1;
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || k.indexOf('krlearn.v1.') !== 0 || k === 'krlearn.v1.migrated') continue;
      try {
        const d = JSON.parse(localStorage.getItem(k));
        if (!d || !d.progress) continue;
        const t = (d.meta && d.meta.updatedAt) || 0;
        if (t > bt) { bt = t; best = d; }
      } catch (e) {}
    }
    if (best) localStorage.setItem(SKEY, JSON.stringify(best));
  } catch (e) {}
}

async function boot() {
  storeSelfTest();          // 先确认这台浏览器到底能不能存东西
  rescueArchive();
  const recovered = recoverFromBak();   // 主存档空了但副本还在 → 先捞回来
  backupArchive();          // 再把当前这版留一份
  load(); applyTheme();
  if (recovered) toast('已从本机副本恢复学习进度');
  watchOtherTabs();         // 别让另一个标签页的旧内存覆盖刚背的进度
  try {
    const [L, W, D, C, LM, G, GX] = await Promise.all([
      fetch('data/letters.json').then(r => r.json()),
      fetch('data/words.json').then(r => r.json()),
      fetch('data/decks.json').then(r => r.json()),
      fetch('data/conjugations.json').then(r => r.json()).catch(() => ({})),
      fetch('data/legacy.json').then(r => r.json()).catch(() => ({})),
      fetch('data/grammar.json').then(r => r.json()).catch(() => []),
      fetch('data/grammar_lex.json').then(r => r.json()).catch(() => null),
    ]);
    DATA.letters = L; DATA.words = W; DATA.decks = D; DATA.conj = C;
    DATA.legacy = LM;                 // 旧 id → 韩文，只用于迁移老存档
    DATA.grammar = G || [];
    buildLex(GX);                     // 语法例句点词用的词形反查表
    DATA.wordMap = {};
    W.forEach(w => { DATA.wordMap[w.id] = w; });
    KO_INDEX = null;                  // 数据换了，同形词索引作废
  } catch (e) {
    $('#view').innerHTML = '<div class="empty" style="padding-top:120px"><div class="ic">!</div><div class="t">数据加载失败。请通过「启动.bat」运行（需要本地服务器，直接双击 HTML 会被浏览器拦截）。</div></div>';
    return;
  }
  migrateIds();          // 词库扩容后 word id 会重排，先把旧进度搬回来

  // 初始路由
  const h = (location.hash || '').replace(/^#/, '');
  if (h) {
    const [n, a] = h.split('/');
    route = { name: n || 'home', arg: a ? decodeURIComponent(a) : null };
  }
  render();

  window.addEventListener('scroll', () => {
    $('#topbar').classList.toggle('scrolled', window.scrollY > 4);
  }, { passive: true });

  /* 内嵌预览面板里的 iframe 不一定会自动拿到键盘焦点，keydown 就永远不来。
     这里**只在真实点击之后**补一次 focus：焦点请求需要用户手势才被允许，
     开机就调一次基本会被浏览器忽略；而且 jsdom 没实现 Window.focus()，
     无条件调用还会往虚拟控制台塞一条 not-implemented，把「无 JS 报错」的回归搞挂。 */
  document.addEventListener('pointerdown', () => { try { window.focus(); } catch (e) {} }, { passive: true });

  mountPager();          // 桌面端两侧的翻页钮：键盘拿不到焦点时的鼠标出口

  // 键盘快捷键（桌面端）
  document.addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    if (e.target.isContentEditable) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    /* ← → ：跟左右滑动等价，桌面没触摸屏就靠这两个键翻。
       主栏目之间切上/下一栏，子页 ← 回上一级；背词/答题里按当前阶段走。
       注意这里和两侧翻页按钮共用 arrowNav —— 一条输入路径只有一份实现，
       否则键盘能翻、按钮不能翻这种偏差迟早出现。 */
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      if (arrowNav(e.key === 'ArrowRight' ? 1 : -1)) e.preventDefault();
      return;
    }

    /* 语法背诵跟单词背词共用这一层外壳，按钮却叫 data-g ——
       数字键和空格在这儿一直没接，可设置页明写着「1–4 选项 · 空格/回车 翻面与继续」，
       用户在语法测验里按 1 就是纯静音。方向键那边早就分过流了，这里也得跟。 */
    if (!Ses.on) {
      if (typeof GSes === 'undefined' || !GSes.on) return;
      const gopts = document.querySelectorAll('#study-wrap [data-gopt]');
      if (gopts.length && ['1', '2', '3', '4'].indexOf(e.key) >= 0) {
        e.preventDefault(); gopts[+e.key - 1].click(); return;
      }
      if (e.code === 'Space' || e.key === 'Enter') {
        const gnx = document.querySelector('#study-wrap [data-g="next"]');
        const gfl = document.querySelector('#study-wrap [data-g="flip"]');
        if (gnx) { e.preventDefault(); gnx.click(); }
        else if (gfl) { e.preventDefault(); gfl.click(); }
      }
      return;
    }
    const opts = document.querySelectorAll('#study-wrap .opt');
    if (opts.length && ['1', '2', '3', '4'].indexOf(e.key) >= 0) {
      e.preventDefault(); opts[+e.key - 1].click();
    }
    if (e.code === 'Space' || e.key === 'Enter') {
      const nx = document.querySelector('#study-wrap [data-next]');
      const fl = document.querySelector('#study-wrap [data-act="flip"]');
      if (nx) { e.preventDefault(); nx.click(); }
      else if (fl) { e.preventDefault(); fl.click(); }
    }
  });
}

/* 打开即用 —— 不要注册，不改这一行 */
boot();
})();
