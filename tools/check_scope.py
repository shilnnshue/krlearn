# -*- coding: utf-8 -*-
"""考试范围覆盖 + 内容体检（可反复跑）。

查三件事：

  1. 覆盖 —— 国语院《한국어 학습용 어휘 목록》5,965 词（A 982 / B 2,111 / C 2,872）
     按词形逐条比对，看词库里到底缺哪些；语法按 TOPIK 大纲清单比对。
  2. 重复 / 缺字段 / 例句 / 音频 —— 结构性毛病。
  3. 释义可疑 —— 中文里混进韩文、只有标点、释义过长这类人工录入的痕迹。

用法：python tools/check_scope.py            # 全量报告
      python tools/check_scope.py --brief    # 只看结论数字
退出码：0 无硬错误；1 有硬错误（缺词 / 缺音频 / 重复 / 字段空）
"""
import csv
import io
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
AUD = os.path.join(ROOT, "audio")
CSV_PATH = os.path.join(ROOT, "tools", "nikl_vocab_zh.csv")
BRIEF = "--brief" in sys.argv

POS_OK = {"名词", "动词", "形容词", "副词", "依存名词", "冠形词", "专有名词",
          "代名词", "数词", "感叹词", "补助谓词", "口语副词", "短语"}
HANGUL = re.compile(r"[\uac00-\ud7a3]")
CJK = re.compile(r"[\u4e00-\u9fff]")

fails, warns = [], []


def fail(m):
    fails.append(m)


def warn(m):
    warns.append(m)


def rd(p):
    with io.open(p, encoding="utf-8") as f:
        return json.load(f)


words = rd(os.path.join(DATA, "words.json"))
gram = rd(os.path.join(DATA, "grammar.json"))
decks = rd(os.path.join(DATA, "decks.json"))
byid = {w["id"]: w for w in words}
deckmap = {d["id"]: d for d in decks}

# ---------------------------------------------------------------- 1. 词库总览
print("=" * 68)
print("一、词库总览")
print("=" * 68)
print("总条数 %d ｜ 人工精选 %d ｜ 国语院表 %d"
      % (len(words), sum(1 for w in words if w.get("src") != "nikl"),
         sum(1 for w in words if w.get("src") == "nikl")))
for lv in ("A", "B", "C"):
    n = sum(1 for w in words if w.get("level") == lv)
    print("  等级 %s：%d 条" % (lv, n))
print("  未标等级：%d 条" % sum(1 for w in words if not w.get("level")))
print("  按 TOPIK 档位：" + " / ".join(
    "%s→%d" % (t, sum(1 for w in words if w.get("topik") == t)) for t in (1, 2, 3, 4, 5)))

# ------------------------------------------------- 2. 与国语院官方表逐条比对
print()
print("=" * 68)
print("二、对照国语院《한국어 학습용 어휘 목록》")
print("=" * 68)
rows = list(csv.DictReader(io.open(CSV_PATH, encoding="utf-8-sig")))
# 官方表按「词性 / 义项」登记，同一个写法会有好几行，还可能跨等级
# （싸다 = 包 B + 便宜 A，타다 = 乘坐 A + 燃烧 C）。所以每一级各存一个词形集合，
# 不能用一个「词形 → 等级」的字典 —— 字典会把跨级的词压成一条，
# A 级分母凭空少十几个，看着像「收全了」，其实没核对到。
by_lv = {"A": set(), "B": set(), "C": set()}
seen_sense = {}        # (词形, 词性, 释义) → 等级
cross_same = set()     # 跨等级重复登记、词性释义完全一样的词形（공기 这种）
for r in rows:
    ko = r["word"].strip()
    if not ko:
        continue
    g = r["nikl_grade"][:1] or "A"
    by_lv.setdefault(g, set()).add(ko)
    key = (ko, r["pos"], r["meaning"].strip())
    if key in seen_sense and seen_sense[key] != g:
        cross_same.add(ko)
    seen_sense.setdefault(key, g)

all_forms = set().union(*by_lv.values())
have = set(w["korean"] for w in words)
missing = sorted(all_forms - have)
print("官方表 %d 行 / 去重后 %d 个词形" % (len(rows), len(all_forms)))
print("词库覆盖 %d 个（%.1f%%），缺 %d 个"
      % (len(all_forms) - len(missing),
         100.0 * (len(all_forms) - len(missing)) / max(1, len(all_forms)), len(missing)))
for lv in ("A", "B", "C"):
    miss = sorted(by_lv[lv] - have)
    print("  %s 级：官方 %d ｜ 缺 %d%s" % (lv, len(by_lv[lv]), len(miss),
                                        ("　" + "、".join(miss[:12])) if miss else ""))
if missing:
    fail("国语院表缺 %d 个词形" % len(missing))

# 各词本实际条数（按词形去重，跟前端口径一致）
print()
print("词本条数（去重前 / 去重后）：")
for d in decks:
    ids = d.get("words") or []
    kos = set()
    for i in ids:
        w = byid.get(i)
        if w:
            kos.add(w["korean"])
    print("  %-14s %5d / %5d" % (d["name"], len(ids), len(kos)))

# 分母用「官方表该等级的不重复词形数」。官方 A 级 982 行里 있다/하다 这类
# 一词多性会重复登记，去重后是 894 个词形 —— 拿 982 当分母永远差 88，
# 那是自己吓自己。
# 공기 这种「同一词性同一释义在 B、C 各登记一次」的，只算一次，
# 词库里也只会有一条 —— 不能因为它在 C 级词本里找不到就判缺。
for lv in ("A", "B", "C"):
    d = deckmap.get("nikl" + lv)
    if not d:
        continue
    kos = set(byid[i]["korean"] for i in d["words"] if i in byid)
    target = len(by_lv[lv] - cross_same)
    gap = target - len(kos)
    if gap > 0:
        fail("国语院 %s 级词本只有 %d 个词形，官方该级去重后 %d 个，缺 %d"
             % (lv, len(kos), target, gap))
    else:
        print("  国语院 %s 级词本 %d 个词形 ≥ 官方 %d 个 ✓" % (lv, len(kos), target))
if cross_same:
    print("  跨等级重复登记（同词性同释义，只收一条）：" + "、".join(sorted(cross_same)))

# ------------------------------------------------------------ 3. 重复与缺字段
print()
print("=" * 68)
print("三、结构体检")
print("=" * 68)
exact = {}
for w in words:
    k = (w["korean"], w.get("pos", ""), w.get("chinese", ""))
    exact.setdefault(k, []).append(w["id"])
dups = {k: v for k, v in exact.items() if len(v) > 1}
if dups:
    fail("完全重复 %d 组（同词形+同词性+同释义）" % len(dups))
    for k, v in list(dups.items())[:8]:
        print("  · %s %s %s → %s" % (k[0], k[1], k[2], ",".join(v)))

hom = {}
for w in words:
    hom.setdefault((w["korean"], w.get("pos", "")), []).append(w)
homdup = {k: v for k, v in hom.items() if len(v) > 1}
print("  同形同词性多条（多义词，正常）：%d 组" % len(homdup))

# 词性允许「感叹词/名词」这种复合写法（대박），只要每一段都合法 ——
# 跟 check_data.py 同一套判定，别自己发明更严的规矩。
def pos_ok(p):
    parts = [x.strip() for x in (p or "").split("/")]
    return all(x in POS_OK for x in parts if x)


bad_pos = [w["id"] for w in words if not pos_ok(w.get("pos"))]
if bad_pos:
    fail("词性非法 %d 条：%s" % (len(bad_pos), ",".join(bad_pos[:10])))

no_zh = [w["id"] for w in words if not (w.get("chinese") or "").strip()]
if no_zh:
    fail("没有中文释义 %d 条：%s" % (len(no_zh), ",".join(no_zh[:10])))

no_ex = [w["id"] for w in words if not (w.get("examples") or [])]
if no_ex:
    fail("没有例句 %d 条：%s" % (len(no_ex), ",".join(no_ex[:10])))

# 中文释义里混进韩文（人工录入最容易出的错）
zh_hangul = [w for w in words if HANGUL.search(w.get("chinese") or "")]
if zh_hangul:
    fail("中文释义里混了韩文 %d 条：%s"
         % (len(zh_hangul), "；".join("%s=%s" % (w["id"], w["chinese"]) for w in zh_hangul[:6])))

zh_nocjk = [w for w in words if not CJK.search(w.get("chinese") or "")]
if zh_nocjk:
    warn("释义里没有汉字 %d 条：%s"
         % (len(zh_nocjk), "；".join("%s=%s" % (w["id"], w["chinese"]) for w in zh_nocjk[:6])))

# 韩文词条本身：带空格 / 拉丁字母 / 数字
ko_odd = [w for w in words if not HANGUL.search(w["korean"]) or re.search(r"[A-Za-z0-9]", w["korean"])]
if ko_odd:
    warn("韩文词条含字母或数字 %d 条：%s"
         % (len(ko_odd), "、".join(w["korean"] for w in ko_odd[:10])))

# 例句内部重复 / 缺译文
ex_dup, ex_nozh, ex_short = [], [], []
for w in words:
    seen = set()
    for ex in w.get("examples") or []:
        ko = (ex.get("ko") or "").strip()
        if ko in seen:
            ex_dup.append(w["id"])
        seen.add(ko)
        if not (ex.get("zh") or "").strip():
            ex_nozh.append(w["id"])
        if len(ko) < 4:
            ex_short.append(w["id"])
if ex_dup:
    warn("同一词里有重复例句 %d 条：%s" % (len(set(ex_dup)), ",".join(sorted(set(ex_dup))[:8])))
if ex_nozh:
    fail("例句缺译文 %d 条：%s" % (len(set(ex_nozh)), ",".join(sorted(set(ex_nozh))[:8])))

n1 = sum(1 for w in words if len(w.get("examples") or []) == 1)
n3 = sum(1 for w in words if len(w.get("examples") or []) >= 3)
print("  例句：1 条 %d 词（国语院表自带）｜ >=3 条 %d 词（人工精选）" % (n1, n3))

# 音频
miss_a = [w["id"] for w in words if not os.path.exists(os.path.join(AUD, "words", w["id"] + ".mp3"))]
if miss_a:
    fail("单词音频缺 %d 个：%s" % (len(miss_a), ",".join(miss_a[:10])))
miss_ea = 0
for w in words:
    for i in range(1, len(w.get("examples") or []) + 1):
        if not os.path.exists(os.path.join(AUD, "sent", "%s_%d.mp3" % (w["id"], i))):
            miss_ea += 1
if miss_ea:
    fail("例句音频缺 %d 个" % miss_ea)
print("  音频：单词缺 %d ｜ 例句缺 %d" % (len(miss_a), miss_ea))

# ---------------------------------------------------------------- 4. 语法体检
print()
print("=" * 68)
print("四、语法体检")
print("=" * 68)
print("总条数 %d ｜ " % len(gram) + " / ".join(
    "%s %d" % (lv, sum(1 for g in gram if g["level"] == lv)) for lv in ("初级", "中级", "高级")))
gf = {}
for g in gram:
    gf.setdefault(g["form"], []).append(g["id"])
gdup = {k: v for k, v in gf.items() if len(v) > 1}
if gdup:
    fail("语法重复 %d 组：%s" % (len(gdup), "；".join("%s→%s" % (k, ",".join(v)) for k, v in list(gdup.items())[:6])))

for f in ("form", "level", "cat", "attach", "meaning", "desc"):
    empty = [g["id"] for g in gram if not (g.get(f) or "").strip()]
    if empty:
        fail("语法字段 %s 为空 %d 条：%s" % (f, len(empty), ",".join(empty[:8])))

few = [g["id"] + "(" + g["form"] + ")" for g in gram if len(g.get("ex") or []) < 2]
if few:
    fail("语法例句少于 2 条 %d 个：%s" % (len(few), "、".join(few[:8])))

no_note = [g["id"] for g in gram if not (g.get("note") or "").strip()]
print("  没写「注意」的：%d 条（不强制）" % len(no_note))

gmiss = 0
for g in gram:
    for i in range(1, len(g.get("ex") or []) + 1):
        if not os.path.exists(os.path.join(AUD, "grammar", "ex", "%s_%d.mp3" % (g["id"], i))):
            gmiss += 1
if gmiss:
    fail("语法例句音频缺 %d 个" % gmiss)
print("  语法例句 %d 条 ｜ 音频缺 %d" % (sum(len(g.get("ex") or []) for g in gram), gmiss))

# 语法形态本身不该带汉字 / 中文标点
# 「안 + 动词/形容词」「-(으)ㄴ/는/(으)ㄹ + 名词」这种带加号的写法是有意的：
# 这类语法本身就是「某个词 + 某个成分」的组合，中文说明必须留在形态里。
# 只有不带加号、却混进中文的才算录入事故。
gform_odd = [g["form"] for g in gram
             if (CJK.search(g["form"]) or "，" in g["form"]) and "+" not in g["form"]]
if gform_odd:
    warn("语法形态里混了中文：%s" % "、".join(gform_odd[:8]))

# ------------------------------------------------------- 5. 语法大纲覆盖比对
print()
print("=" * 68)
print("五、TOPIK 语法大纲覆盖")
print("=" * 68)
SCOPE = rd(os.path.join(os.path.dirname(os.path.abspath(__file__)), "grammar_scope.json"))["items"]
have_forms = set()
for g in gram:
    # 「-아/어요」「-(으)ㄴ/는」这类写法差异不算缺，统一压掉括号和斜杠再比
    f = re.sub(r"[()\[\]\s]", "", g["form"])
    for alt in f.split("/"):
        have_forms.add(alt)
    have_forms.add(f)


def norm(s):
    return re.sub(r"[()\[\]\s]", "", s)


lack = []
for lv in ("初级", "中级", "高级"):
    items = [x for x in SCOPE if x["level"] == lv]
    miss = [x for x in items if norm(x["form"]) not in have_forms
            and all(norm(a) not in have_forms for a in x.get("alt") or [])]
    print("  %s：清单 %d 条 ｜ 已有 %d ｜ 缺 %d" % (lv, len(items), len(items) - len(miss), len(miss)))
    if miss and not BRIEF:
        print("    缺：" + "、".join(x["form"] for x in miss))
    lack += miss
if lack:
    fail("语法大纲缺 %d 条" % len(lack))

# -------------------------------------------------------------------- 结论
print()
print("=" * 68)
for m in warns:
    print("  ! " + m)
for m in fails:
    print("  ✗ " + m)
print("硬错误 %d ｜ 提醒 %d" % (len(fails), len(warns)))
print("RESULT:", "FAIL" if fails else "PASS")
sys.exit(1 if fails else 0)
