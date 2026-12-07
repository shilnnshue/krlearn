/* tools/check_keys_real.js —— 方向键 / 翻页钮的**真实按键**回归
 *
 * 和 check_keys.js 的分工：
 *   check_keys.js      jsdom，用 `new KeyboardEvent(...)` 派发合成事件 —— 验的是逻辑；
 *   check_keys_real.js 真 Chrome + CDP `Input.dispatchKeyEvent` —— 验的是整条事件通路。
 *
 * 为什么要两套：用户两次报「键盘用不了」，而 jsdom 一直是绿的。
 * 合成事件直接塞给 document 的监听器，绕过了「按键到底有没有送到页面」
 * 这一段；真实按键会经过浏览器、焦点、命中测试，才可能暴露问题。
 * 这次就是靠它确认了「代码没问题、是焦点没进来」。
 *
 * 自带无头 Chrome（自己 spawn、跑完自己 kill），不依赖已开的浏览器。
 *
 *   node tools/check_keys_real.js
 *   KR_BASE=https://shilnnshue.github.io/krlearn/ node tools/check_keys_real.js
 */
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

const BASE = process.env.KR_BASE || 'http://127.0.0.1:8765/index.html';
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = +(process.env.CDP_PORT || 9347);

const sleep = ms => new Promise(r => setTimeout(r, ms));
let FAIL = 0;
const ok = (cond, msg, extra) => {
  if (cond) console.log('  ✓ ' + msg + (extra ? '：' + extra : ''));
  else { console.log('  ✗ ' + msg + (extra ? '：' + extra : '')); FAIL = 1; }
};

function req(p, method = 'GET') {
  return new Promise((res, rej) => {
    const r = http.request({ host: '127.0.0.1', port: PORT, path: p, method }, resp => {
      let d = ''; resp.on('data', c => d += c); resp.on('end', () => res(d));
    });
    r.on('error', rej);
    r.setTimeout(2000, () => r.destroy(new Error('timeout')));
    r.end();
  });
}
async function waitPort(ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { await req('/json/version'); return true; } catch (e) { await sleep(250); }
  }
  return false;
}
class CDP {
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map(); }
  static async connect(u) {
    const ws = new WebSocket(u);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    const c = new CDP(ws);
    ws.onmessage = e => {
      const m = JSON.parse(e.data);
      if (m.id && c.pending.has(m.id)) {
        const { res, rej } = c.pending.get(m.id);
        c.pending.delete(m.id);
        m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result);
      }
    };
    return c;
  }
  send(method, params) {
    const id = ++this.id;
    return new Promise((res, rej) => {
      this.pending.set(id, { res, rej });
      this.ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
  }
}

(async () => {
  if (!fs.existsSync(CHROME)) { console.error('找不到 Chrome：' + CHROME); process.exit(1); }

  const env = { ...process.env };
  ['http_proxy', 'https_proxy', 'HTTP_PROXY', 'HTTPS_PROXY', 'all_proxy', 'ALL_PROXY'].forEach(k => delete env[k]);
  const chrome = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
    '--remote-debugging-port=' + PORT,
    '--user-data-dir=' + path.join(process.env.TEMP || 'C:/Windows/Temp', 'cb_keys_real'),
    'about:blank'
  ], { env, stdio: 'ignore' });
  const cleanup = () => { try { spawn('taskkill', ['/PID', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' }); } catch (e) {} };
  process.on('exit', cleanup);

  let cdp = null;
  try {
    if (!await waitPort(15000)) throw new Error('Chrome 调试端口没起来');
    const target = JSON.parse(await req('/json/new?about:blank', 'PUT'));
    cdp = await CDP.connect(target.webSocketDebuggerUrl);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });

    const ev = async expr => {
      const r = await cdp.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(((r.exceptionDetails.exception || {}).description || 'eval error').split('\n')[0]);
      return r.result.value;
    };
    const hash = () => ev('location.hash || ""');

    /* 真实按键：rawKeyDown + keyUp。不带 char 事件（方向键不产生字符），
       这跟人手按键在页面看来是一回事。
       code 要能单独指定：空格键 key=' ' 但 code='Space'，页面里判断的是 code。 */
    const press = async (key, vk, code) => {
      const params = { key, code: code || key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
      await cdp.send('Input.dispatchKeyEvent', Object.assign({ type: 'rawKeyDown' }, params));
      await cdp.send('Input.dispatchKeyEvent', Object.assign({ type: 'keyUp' }, params));
      await sleep(360);
    };
    const right = () => press('ArrowRight', 39);
    const left = () => press('ArrowLeft', 37);

    console.log('\n\033[1m== 真实按键通路（' + BASE + '）==\033[0m');
    await cdp.send('Page.navigate', { url: BASE });
    await sleep(1200);
    /* 过注册闸门：像老用户一样写一个本机会话（token=local → 不连云端） */
    await ev(`(() => { try { localStorage.clear();
      localStorage.setItem('krlearn.sess', JSON.stringify({ u: 'selftest', token: 'local', created: Date.now() }));
    } catch (e) {} })()`);
    await cdp.send('Page.reload');
    const t0 = Date.now();
    while (Date.now() - t0 < 15000) {
      if (await ev(`!!document.querySelector('.stat2')`)) break;
      await sleep(200);
    }

    ok(await ev(`!!document.querySelector('.stat2')`), '首页渲染出来了');

    /* ① 栏目切换 */
    await right();
    ok((await hash()) === '#alpha', '真实 → 从首页切到字母表', await hash());
    await right();
    ok((await hash()) === '#dict', '→ 再到词典', await hash());
    await left();
    await left();
    ok((await hash()) === '#home', '← 连按两次回首页', await hash());
    await left();
    ok((await hash()) === '#home', '首页再按 ← 不动', await hash());

    /* ② 子页返回 */
    await ev(`location.hash = '#dict/w0001'`);
    await sleep(420);
    await left();
    ok((await hash()) === '#dict', '详情页 ← 回词典列表', await hash());

    /* ③ 输入框里不接管（真实按键最容易在这里翻车：光标要能走） */
    await ev(`(() => { const i = document.querySelector('#dict-input'); if (i) i.focus(); return 1; })()`);
    await right();
    ok((await hash()) === '#dict', '搜索框里按 → 不切栏目', await hash());
    await ev(`(() => { const i = document.querySelector('#dict-input'); if (i) i.blur(); return 1; })()`);

    /* ④ 学习层：→ 翻面（浮层最容易把焦点吃掉 / 或者事件被浮层拦掉） */
    await ev(`location.hash = '#home'`);
    await sleep(400);
    await ev(`(() => { const b = document.querySelector('[data-act="start"]'); if (b) b.click(); return !!b; })()`);
    await sleep(700);
    ok(await ev(`getComputedStyle(document.querySelector('#study-wrap')).display !== 'none'`), '背词层打开了');
    await right();
    ok(await ev(`!!document.querySelector('#study-wrap [data-act="known"]')`), '背词正面按 → 翻到释义面');
    await left();
    /* 注意：这里不能用含反斜杠的正则写在模板字符串里 —— 模板字面量会把 \s、\d
       当成无效转义直接吞掉，页面里拿到的是 `/s+/` 这种坏正则，报
       "Invalid regular expression"。用字符集写法绕开。 */
    const stepTxt = await ev(`((document.querySelector('#study-wrap .study-top')||{}).textContent||'').replace(/[^0-9/]/g,'')`);
    ok(/^2\//.test(stepTxt), '背面按 ← 记作不认识并进位', stepTxt);
    await ev(`(() => { const b = document.querySelector('#study-wrap [data-ses="close"]'); if (b) b.click(); return !!b; })()`);
    await sleep(400);

    /* ④-b 空格翻面 —— 桌面最常用的键，之前只有 jsdom 覆盖过 */
    await ev(`(() => { const b = document.querySelector('[data-act="start"]'); if (b) b.click(); return !!b; })()`);
    await sleep(700);
    ok(await ev(`!document.querySelector('#study-wrap [data-act="known"]')`), '重新进背词，停在正面');
    await press(' ', 32, 'Space');
    ok(await ev(`!!document.querySelector('#study-wrap [data-act="known"]')`), '空格翻到释义面');
    await ev(`(() => { const b = document.querySelector('#study-wrap [data-ses="close"]'); if (b) b.click(); return !!b; })()`);
    await sleep(400);

    /* ④-c 答题按 1 选第一个选项 */
    console.log('\n\033[1m== 答题：数字键选选项 ==\033[0m');
    await ev(`location.hash = '#home'`);
    await sleep(400);
    const started = await ev(`(() => { const b = document.querySelector('[data-act="test"]'); if (!b) return false; b.click(); return true; })()`);
    if (!started) {
      ok(false, '进入词汇测试', '首页没有 [data-act="test"]');
    } else {
      await sleep(900);
      ok(await ev(`!!document.querySelector('#study-wrap .q-stem')`), '停在答题面');
      ok(await ev(`document.querySelectorAll('#study-wrap .opt').length >= 2`), '选项渲染出来了',
        await ev(`document.querySelectorAll('#study-wrap .opt').length + ' 个'`));
      await press('1', 49);
      ok(await ev(`!!document.querySelector('#study-wrap .feedback')`), '按 1 选中并给出对错反馈',
        await ev(`((document.querySelector('#study-wrap .feedback')||{}).textContent||'').trim().slice(0, 16)`));
      await ev(`(() => { const b = document.querySelector('#study-wrap [data-ses="close"]'); if (b) b.click(); return !!b; })()`);
      await sleep(400);
    }

    /* ④-d 纯背：翻面之后 → 还得能往下走。
       真机上这里曾经卡死 —— 动作表只认 data-act="known"，纯背背面只有
       next-pure，arrowNav 拿不到动作却仍吞掉按键，卡片永远停在第一张。
       jsdom 那条「→ 翻面」通过了，因为它只验翻面、没验继续往下。 */
    console.log('\n\033[1m== 纯背：翻面之后还能往下走 ==\033[0m');
    await ev(`location.hash = '#home'`);
    await sleep(400);
    const pureOk = await ev(`(() => { const b = document.querySelector('[data-act="pure"]'); if (!b) return false; b.click(); return true; })()`);
    const pureOpen = pureOk && await ev(`getComputedStyle(document.querySelector('#study-wrap')).display !== 'none'`);
    if (!pureOpen) {
      ok(false, '纯背能打开', pureOk ? '队列为空（今日新词已用完）' : '首页没有纯背入口');
    } else {
      const stepOf = () => ev(`((document.querySelector('#study-wrap .study-top')||{}).textContent||'').replace(/[^0-9/]/g,'')`);
      const s1 = await stepOf();
      await right();
      ok(await ev(`!!document.querySelector('#study-wrap [data-act="next-pure"]')`), '纯背正面按 → 翻到背面');
      await right();
      const s2 = await stepOf();
      ok(s2 !== s1, '纯背背面按 → 进下一个词', s1 + ' → ' + s2);
      await ev(`(() => { const b = document.querySelector('#study-wrap [data-ses="close"]'); if (b) b.click(); return !!b; })()`);
      await sleep(350);
    }

    /* ④-e 快速自评整轮：一路 →（= 「认识」）走到结算页，并确认真落了盘。
       结算页以前照搬测验那套，全标认识会给一个「100% 正确率」——
       看着像满分，其实一道题都没考。这条同时钉住文案和写入。 */
    console.log('\n\033[1m== 快速自评：整轮（结算页 + 进度落盘）==\033[0m');
    await ev(`location.hash = '#home'`);
    await sleep(400);
    const qkOk = await ev(`(() => { const b = document.querySelector('[data-act="quick"]'); if (!b) return false; b.click(); return true; })()`);
    ok(qkOk && await ev(`!!document.querySelector('#study-wrap [data-act="known-fast"]')`),
      '快速自评打开，停在自评面', qkOk ? '' : '首页没有快速自评入口');
    const progRaw = () => ev(`(() => { try {
      return JSON.stringify((JSON.parse(localStorage.getItem('krlearn.v1') || '{}')).progress || {});
    } catch (e) { return ''; } })()`);
    const pr0 = await progRaw();
    let qsum = '';
    for (let i = 0; i < 40; i++) {
      qsum = await ev(`(() => {
        const t = ((document.querySelector('#study-wrap .study-body') || {}).textContent || '');
        return /完成/.test(t) && /标了/.test(t) ? t.replace(/[ \\t\\n]+/g, ' ').trim() : '';
      })()`);
      if (qsum) break;
      await right();
    }
    ok(!!qsum, '一路按 → 走到结算页', (qsum || '没进结算').slice(0, 40));
    ok(!!qsum && !/正确率/.test(qsum), '自评结算不摆「正确率」');
    const pr1 = await progRaw();
    ok(!!pr1 && pr1 !== pr0, '这一轮的进度真的写进存档了', (pr0.length + ' → ' + pr1.length + ' 字节'));
    await ev(`(() => { const b = document.querySelector('#study-wrap [data-ses="close"]'); if (b) b.click(); return !!b; })()`);
    await sleep(350);

    /* ④-f 语法测验：数字键 / 空格。
       语法跟背词共用 #study-wrap，按钮叫 data-g，keydown 里原来一刀
       `if (!Ses.on) return;` 就把数字键和空格全挡掉了 —— 设置页却写着
       「1–4 选项 · 空格/回车 翻面与继续」。这条只有真实按键才验得出来。 */
    console.log('\n\033[1m== 语法测验：数字键 / 空格 ==\033[0m');
    await ev(`location.hash = '#grammar'`);
    await sleep(650);
    const gOpen = await ev(`(() => { const b = document.querySelector('[data-gstart]'); if (!b) return false; b.click(); return true; })()`);
    if (!gOpen) {
      ok(false, '语法背诵能打开', '语法页没有背诵入口');
    } else {
      for (let i = 0; i < 6; i++) {
        if (await ev(`document.querySelectorAll('#study-wrap [data-gopt]').length > 0`)) break;
        await right();
      }
      ok(await ev(`document.querySelectorAll('#study-wrap [data-gopt]').length === 4`), '语法测验面是四选一');
      await press('1', 49);
      ok(await ev(`!!document.querySelector('#study-wrap .feedback')`), '语法测验里真实按 1 能答题',
        await ev(`((document.querySelector('#study-wrap .feedback') || {}).textContent || '').trim().slice(0, 12)`));
      await press(' ', 32, 'Space');
      ok(await ev(`!document.querySelector('#study-wrap [data-g="next"]')`), '空格推进到下一题',
        await ev(`((document.querySelector('#study-wrap .study-top') || {}).textContent || '').replace(/[^0-9/]/g, '')`));
      await ev(`(() => { const b = document.querySelector('#study-wrap [data-g="close"]'); if (b) b.click(); return !!b; })()`);
      await sleep(350);
    }

    /* ⑤ 鼠标兜底：两侧翻页钮（键盘焦点拿不到时唯一的出口） */
    console.log('\n\033[1m== 两侧翻页钮 ==\033[0m');
    await ev(`location.hash = '#home'`);
    await sleep(400);
    ok(await ev(`!!document.querySelector('.pager-btn[data-pager="1"]')`), '桌面端挂了翻页钮');

    /* 首页：只剩「下一栏」。这里最容易出坑 —— 用 flex + space-between 摆两颗时，
       另一颗一藏，剩下的会被挤到 flex-start，箭头挂左边缘，方向就读反了。
       所以「只剩一颗」这一态必须单独量位置。 */
    const posHome = await ev(`(() => {
      const n = document.querySelector('.pager-btn[data-pager="1"]');
      const p = document.querySelector('.pager-btn[data-pager="-1"]');
      return { nx: Math.round(n.getBoundingClientRect().left), nw: innerWidth,
               nHide: n.classList.contains('hide'), pHide: p.classList.contains('hide') };
    })()`);
    ok(posHome.pHide && !posHome.nHide, '首页只显示「下一栏」',
      'prev ' + (posHome.pHide ? '隐藏' : '显示') + ' / next ' + (posHome.nHide ? '隐藏' : '显示'));
    ok(posHome.nx > posHome.nw / 2, '只剩一颗时它仍在右半边',
      'x=' + posHome.nx + ' / 宽 ' + posHome.nw);

    await ev(`document.querySelector('.pager-btn[data-pager="1"]').click()`);
    await sleep(400);
    ok((await hash()) === '#alpha', '点右钮 → 字母表', await hash());

    /* 字母栏：两颗都在，这时量位置才有意义 */
    const posMid = await ev(`(() => {
      const n = document.querySelector('.pager-btn[data-pager="1"]');
      const p = document.querySelector('.pager-btn[data-pager="-1"]');
      const rn = n.getBoundingClientRect(), rp = p.getBoundingClientRect();
      return { nx: Math.round(rn.left), px: Math.round(rp.left), nw: innerWidth,
               nHide: n.classList.contains('hide'), pHide: p.classList.contains('hide') };
    })()`);
    ok(!posMid.nHide && !posMid.pHide, '字母栏两颗都在');
    ok(posMid.px < posMid.nw / 2 && posMid.px + 34 < posMid.nw / 2, '「上一栏」贴左边缘', 'x=' + posMid.px);
    ok(posMid.nx > posMid.nw / 2, '「下一栏」贴右边缘', 'x=' + posMid.nx);

    await ev(`document.querySelector('.pager-btn[data-pager="-1"]').click()`);
    await sleep(400);
    ok((await hash()) === '#home', '点左钮 → 回首页', await hash());

    /* ⑥ 学习层里不能挡卡片 */
    await ev(`(() => { const b = document.querySelector('[data-act="start"]'); if (b) b.click(); return !!b; })()`);
    await sleep(700);
    ok(await ev(`getComputedStyle(document.querySelector('.pager')).display === 'none'`), '背词打开时翻页钮隐藏');
    await ev(`(() => { const b = document.querySelector('#study-wrap [data-ses="close"]'); if (b) b.click(); return !!b; })()`);
    await sleep(300);

    const errs = await ev(`JSON.stringify(window.__errs || [])`);
    ok(errs === '[]', '全程没有 JS 报错', errs);

    console.log('\nRESULT: ' + (FAIL ? 'FAIL' : 'PASS'));
  } catch (e) {
    console.error('崩溃：' + e.message);
    FAIL = 1;
  } finally {
    try { cdp && cdp.ws.close(); } catch (e) {}
    cleanup();
  }
  process.exit(FAIL ? 1 : 0);
})();
