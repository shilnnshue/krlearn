#!/bin/bash
# 一条命令跑完所有验证。改完词库 / 改完前端，跑这个就够了。
#
#   bash tools/check_all.sh            # 全量检查
#   bash tools/check_all.sh --quick    # 跳过音频体检（只查数据和页面）
#
# 依赖本地服务在跑（双击「启动.bat」，或 KR_NO_BROWSER=1 python serve.py）。
set -u
cd "D:/workbuddy工作台/2026-11-22-20-01-46/krlearn" || exit 1

PY="C:/Users/27028/.workbuddy/binaries/python/versions/3.13.12/python.exe"
NODE="/c/Users/27028/.workbuddy/binaries/node/versions/22.22.2-2/node.exe"
NODE_MODULES="C:/Users/27028/.workbuddy/binaries/node/workspace/node_modules"
BASE="${KR_BASE:-http://127.0.0.1:8765/index.html}"
# jsdom_check.js 优先读这个环境变量，这样 run_node 的第二个参数能老老实实是「回显行数」
export KR_BASE="$BASE"
QUICK=0
[ "${1:-}" = "--quick" ] && QUICK=1

FAIL=0
line() { printf '\n\033[1m%s\033[0m\n' "$1"; }

# 跑一个 node 检查脚本，只回显最后 N 行，但退出码取脚本本身的。
# 不能写成 `node x.js | tail -9`：管道退出码来自 tail，脚本失败会被吞掉。
run_node() {   # $1=脚本  $2=回显行数
  local out rc
  out=$(NODE_PATH="$NODE_MODULES" "$NODE" "$1" 2>&1); rc=$?
  printf '%s\n' "$out" | tail -n "$2"
  [ "$rc" = "0" ] || FAIL=1
}

line "== 1/14 数据自检（结构 + 音频 + 指纹 + 考试范围覆盖 + 点词表）=="
if "$PY" tools/check_data.py; then :; else FAIL=1; fi
# 语法例句点词用的词形表：覆盖率 / 切完拼回一字不差 / 体积
out=$("$PY" tools/check_lex.py 2>&1); rc=$?
printf '%s
' "$out" | grep -E '词形表|覆盖|✗|RESULT'
[ "$rc" = "0" ] || FAIL=1

# 考试范围覆盖：国语院 5,965 词分级表逐条比对 + TOPIK 语法清单。
# 过了只打几行覆盖数字，没过把整份报告打出来（缺哪些词、缺哪条语法）。
out=$("$PY" tools/check_scope.py 2>&1); rc=$?
if [ "$rc" = "0" ]; then
  printf '%s
' "$out" | grep -E '官方表|级：|清单 [0-9]+ 条|RESULT'
else
  printf '%s
' "$out"
  FAIL=1
fi

SERVED=0
# 注意：Windows 版 curl 写 /dev/null 会报 rc=23（Write error），必须让 shell 重定向
if curl -sf --noproxy '*' -m 3 "$BASE" > /dev/null 2>&1; then SERVED=1; fi

line "== 2/14 视图回归（node + jsdom，不依赖浏览器）=="
if [ "$SERVED" = "1" ]; then
  run_node tools/jsdom_check.js 30
else
  echo "✗ 本地服务没有响应（$BASE）"
  echo "  先双击「启动.bat」，或运行：KR_NO_BROWSER=1 python serve.py"
  FAIL=1
fi

line "== 3/14 语法栏目交互（筛选 / 搜索 / 详情 / 音频 / 返回保持状态）=="
if [ "$SERVED" = "1" ]; then run_node tools/check_grammar.js 14; else echo "跳过（服务未启动）"; FAIL=1; fi

line "== 4/14 语法背诵（入口 / 讲解卡 / 测验 / 反馈 / 进度落盘 / 单条测）=="
if [ "$SERVED" = "1" ]; then run_node tools/check_gstudy.js 16; else echo "跳过（服务未启动）"; FAIL=1; fi

line "== 5/14 学习记忆（进度落盘 / 重开还在 / 备份能合并回来）=="
if [ "$SERVED" = "1" ]; then run_node tools/check_persist.js 20; else echo "跳过（服务未启动）"; FAIL=1; fi

line "== 6/14 学习记录（按天记 id / 回看 / 单独再练 / 只留 120 天）=="
if [ "$SERVED" = "1" ]; then run_node tools/check_history.js 12; else echo "跳过（服务未启动）"; FAIL=1; fi

line "== 7/14 纯背模式（轻点翻面也记进度 / 重开不回头 / 开始背词不变成复习）=="
if [ "$SERVED" = "1" ]; then run_node tools/check_pure.js 12; else echo "跳过（服务未启动）"; FAIL=1; fi

line "== 8/14 例句点词（单词例句点开查词 / 拼回不吞字 / 不误触朗读）=="
if [ "$SERVED" = "1" ]; then run_node tools/check_kw.js 16; else echo "跳过（服务未启动）"; FAIL=1; fi

line "== 9/14 键盘方向键（逻辑 + 真实按键通路 · 含两侧翻页钮）=="
# 两套分工：jsdom 验逻辑（合成事件直接塞给监听器），真 Chrome 验通路
# （CDP 打真实按键，才可能暴露「事件根本没到页面」这种焦点问题）。
if [ "$SERVED" = "1" ]; then
  run_node tools/check_keys.js 48
  run_node tools/check_keys_real.js 33
else echo "跳过（服务未启动）"; FAIL=1; fi

line "== 10/14 赞赏页（收款码缺失时的降级）=="
if [ "$SERVED" = "1" ]; then run_node tools/check_pay.js 12; else echo "跳过（服务未启动）"; FAIL=1; fi

line "== 11/14 朗读（缺音频才念 / 被拦不念 / 关掉不念 / 有音频不念 / 翻面自动读 · 含语法例句）=="
if [ "$SERVED" = "1" ]; then run_node tools/check_tts.js 47; else echo "跳过（服务未启动）"; FAIL=1; fi

line "== 12/14 统计口径（生词本跨词本 / 错题按词本 / 连续天数 / 语法三数 与列表一致）=="
# 首页的「生词本」和统计页的「错题在册」原来数的是全部词本，列表只列当前词本 ——
# 换过词本的人看到「生词本 12」点进去 0 个。语法列表顶上那三个数也是同一个毛病：
# 筛到「初级」还写全库的数。这里钉住所有「数字必须跟下面列的东西同口径」。
if [ "$SERVED" = "1" ]; then run_node tools/check_stats.js 57; else echo "跳过（服务未启动）"; FAIL=1; fi

line "== 13/14 多设备布局（手机 / iPad / 桌面 · 触控目标 · 左右滑动）=="
# 这一段自己 spawn 无头 Chrome，不依赖已开的浏览器；截图落在 shots/resp-*.png
if [ "$SERVED" = "1" ]; then
  out=$("$NODE" tools/check_layout.js 2>&1); rc=$?
  printf '%s\n' "$out" | grep -E '✗|LAYOUT' || printf '%s\n' "$out" | tail -4
  [ "$rc" = "0" ] || FAIL=1
else
  echo "跳过（服务未启动）"; FAIL=1
fi

if [ "$QUICK" = "0" ]; then
  line "== 14/14 音频体检（只报告，不修）=="
  # --stale 按 mtime 找「数据改过、音频没跟上」的条目；数量为 0 就是全齐
  out=$(KR_CONC=8 "$PY" tools/audit_audio.py --stale --dry 2>&1); rc=$?
  printf '%s\n' "$out" | tail -6
  [ "$rc" = "0" ] || FAIL=1
fi

echo
if [ "$FAIL" = "0" ]; then
  printf '\033[32mALL CHECKS PASSED\033[0m\n'
else
  printf '\033[31mSOME CHECKS FAILED\033[0m\n'
fi
exit $FAIL
