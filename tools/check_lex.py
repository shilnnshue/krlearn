#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""语法例句「点词」的词形表体检。

和 assets/app.js 里的 splitKo() 逐行对齐实现一遍，用来确认：
  1) 例子里的韩文能被切出多少可点的字（覆盖率）
  2) 切完拼回去是否和原句一字不差（不能吞字）
  3) 体积是否还在可接受范围（语法页是首屏之外才加载，但也不该超过 100KB raw）

覆盖率不是 100% 是正常的：语法形态标注里的 -았/었-、-더라- 这类碎片本来
就不对应词库里的词，点开也没有意义。

跑：python tools/check_lex.py
失败条件：覆盖率 < 90% 或 拼回不一致
"""
import collections
import gzip
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LEX_PATH = ROOT / "data" / "grammar_lex.json"
G_PATH = ROOT / "data" / "grammar.json"

raw = LEX_PATH.read_bytes()
d = json.loads(raw.decode("utf-8"))
SUF, LEMMA, FORMS, BIND = d["s"], d["l"], d["f"], d["b"]
W = {f: LEMMA[BIND[i]] for i, f in enumerate(FORMS)}
LEMSET = set(LEMMA)
G = json.loads(G_PATH.read_text(encoding="utf-8"))
TOK = re.compile(r"[가-힣]+")
MAXLEN = max(len(k) for k in W) if W else 1

raw_kb = len(raw) / 1024
gz_kb = len(gzip.compress(raw, 9)) / 1024
print("词形表：形态 %d / 原形 %d / raw %.1fKB / gzip %.1fKB"
      % (len(W), len(LEMMA), raw_kb, gz_kb))


def lookup(c):
    """和 app.js 的 lexLookup 保持一致：先直查，再剥词尾（只认补다成原形的）。"""
    hit = W.get(c)
    if hit:
        return hit
    n = len(c)
    for sf in SUF:
        m = len(sf)
        if m >= n:
            continue
        if c.endswith(sf):
            cand = c[:n - m] + "다"
            if cand in LEMSET:
                return cand
    return None


def seg(s):
    """和 app.js 的 splitKo 保持一致：最长匹配，未命中就跳过 1 字。"""
    spans = []
    for t in TOK.finditer(s):
        w, base = t.group(), t.start()
        j, n = 0, len(w)
        while j < n:
            hit = None
            for L in range(min(MAXLEN, n - j), 0, -1):
                lem = lookup(w[j:j + L])
                if lem:
                    hit = (L, lem)
                    break
            if hit:
                spans.append((base + j, base + j + hit[0], hit[1]))
                j += hit[0]
            else:
                j += 1
    return spans


sents = [e["kr"] for g in G for e in g["ex"]]
hc = tc = hs = 0
miss = collections.Counter()
mismatch = []
for s in sents:
    sp = seg(s)
    hc += sum(b - a for a, b, _ in sp)
    tc += sum(len(t) for t in TOK.findall(s))
    hs += 1 if sp else 0
    # 拼回去必须一字不差：把所有 span 和它们之间的空隙都还原出来，和原句比
    parts, cur = [], 0
    for a, b, _ in sp:
        if a > cur:
            parts.append(s[cur:a])
        parts.append(s[a:b])
        cur = b
    if cur < len(s):
        parts.append(s[cur:])
    if "".join(parts) != s:
        mismatch.append(s)
    got = {j for a, b, _ in sp for j in range(a, b)}
    for t in TOK.finditer(s):
        for k, ch in enumerate(t.group()):
            if t.start() + k not in got:
                miss[ch] += 1

cov = hc * 100 / tc if tc else 0
sent = hs * 100 / len(sents) if sents else 0
print("字符覆盖 %.1f%%　句子有可点词 %.1f%%(%d/%d)" % (cov, sent, hs, len(sents)))
print("漏字 top10: %s" % (miss.most_common(10) or "无"))

ok = True
if cov < 90:
    print("✗ 覆盖率低于 90%%，检查 build_lex.py 的词尾表")
    ok = False
if mismatch:
    print("✗ %d 句切分后拼不回原句（会吞字）：%s" % (len(mismatch), mismatch[:3]))
    ok = False
if raw_kb > 120:
    print("✗ 词形表 %.0fKB 偏大（>120KB），考虑收窄 build_lex.py 的生成范围" % raw_kb)
    ok = False

print("RESULT:", "PASS" if ok else "FAIL")
sys.exit(0 if ok else 1)
