#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""给语法例句做「点词」用的词形反查表。

思路（两次迭代后的稳定方案）：

  1. 主表 = 词库全部原形 + 名词助词组合 + 动词/形容词的「剥不出来的活用形」。
     剥词尾那部分交给运行时做，表里只放规则剥不出来的：
       공부했어요 → 剥 했어요 得 공부 → 补다 = 공부다 ❌  必须建表
       가고       → 剥 고     得 가   → 补다 = 가다   ✅  交给运行时
     但研究表明「运行时剥」容易踩两个坑：
       좋아요 剥 아요 → 좋아（形容词本身在库里）→ 误判
       물을   剥 을  → 물  补다 = 묻다（另一个词）→ 误判
     所以 lookup 的规则是「只认动词/形容词原形，不认裸词干」。

  2. 名词优先：同一形态既可能是名词+助词，也可能是动词变位时，名词赢。
     实现方式是按 pos 给词条排序后 setdefault，名词先占位。

  3. 体积：形态/原形分离存 + 下标对应，避免几万条重复写原形字符串。

产物 data/grammar_lex.json：
  { "v":1, "s":[词尾], "l":[原形], "f":[形态], "b":[原形下标], "g":{原形:释义} }
  g 只给「词库里没有独立词条」的功能词（이다 / 처럼 / 밖에 …），
  点词浮层用它兜底，免得点了只弹一句「没有单独的词条」。

跑：python tools/build_lex.py
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "grammar_lex.json"

# 词尾表：按长度降序（同长度按字典序），剥的时候从长到短试。
# 长的必须在前面，否则 먹었어요 会被 어 抢先剥掉。
SUF = [
    # ---- 长复合 ----
    "었었어요", "았었어요", "더라고요", "더라구요", "을것같아요", "ㄹ것같아요",
    "을수있어요", "ㄹ수있어요", "을수없어요", "ㄹ수없어요",
    "을뻔했어요", "ㄹ뻔했어요", "기시작해요", "기로했어요",
    "을거예요", "ㄹ거예요", "을겁니다", "ㄹ겁니다", "을거야", "ㄹ거야",
    "을것이다", "ㄹ것이다", "을수있다", "ㄹ수있다", "을만해요", "ㄹ만해요",
    "을만하다", "ㄹ만하다", "을때문에", "ㄹ때문에", "을텐데", "ㄹ텐데",
    "을지도", "ㄹ지도", "을수록", "ㄹ수록", "을때", "ㄹ때",
    "을게요", "ㄹ게요", "을까요", "ㄹ까요", "을래요", "ㄹ래요",
    "시겠습니다", "셨습니다", "었습니다", "았습니다", "겠습니다", "십니다",
    "었어요", "았어요", "셨어요", "시겠어요", "겠어요",
    "고싶어요", "고싶습니다", "고싶다", "고싶어", "고싶지",
    "고있었어요", "고있습니다", "고있어요", "고있다", "고있어", "고계세요",
    "고나서", "고보니",
    "지않습니다", "지않아요", "지않다", "지않아",
    "지못했어요", "지못해요", "지못하다",
    "지마세요", "지마십시오", "지마",
    "아보세요", "어보세요", "아봤어요", "어봤어요", "아봐요", "어봐요",
    "아야해요", "어야해요", "아야돼요", "어야돼요", "아야하다", "어야하다",
    "아도돼요", "어도돼요", "아도되다", "어도되다",
    "기는하지만", "기는해요", "기마련이에요", "기마련이다",
    "기시작하다", "기전에", "기때문에", "기로하다",
    "게되었어요", "게됐어요", "게해요", "게하다", "게되다", "게돼요",
    "으니까요", "니까요", "습니다만", "으십시오", "십시오",
    "는데도", "은데도", "었지만", "았지만", "겠지만",
    "었는데", "았는데", "겠는데",
    "으려고", "으려면", "으면서", "으세요", "읍시다",
    "는바람에", "는동안", "는대신", "는편이에요", "는편이다",
    "는다고", "이라고", "이라는",
    "에서는", "에서도", "에게서", "으로는", "으로도", "까지는", "부터는",
    # ---- 中长 ----
    "습니다", "ㅂ니다", "입니다", "이에요", "예요",
    "으니까", "니까", "으러", "려면", "려고", "면서", "지만", "는데",
    "은지", "ㄴ지", "는지", "었던", "았던", "더니", "더라", "더군요",
    "을것", "ㄹ것", "을거", "ㄹ거", "을수", "ㄹ수",
    "에서", "에게", "한테", "께서", "으로", "부터", "까지", "보다",
    "처럼", "마다", "밖에", "조차", "마저", "에는", "에도", "하고",
    "이랑", "라는", "라고", "자고", "냐고", "다고",
    "거나", "든지", "든가", "도록", "에요", "이야",
    "었", "았", "겠", "셨", "으시",
    # ---- 短 ----
    "고", "서", "며", "지", "게", "듯", "나", "죠", "네", "다", "까", "요",
    "은", "는", "을", "를", "이", "가", "의", "에", "도", "만", "로",
    "와", "과", "쯤", "께", "랑", "면", "니", "던", "시",
]
SUF = sorted(dict.fromkeys(SUF), key=lambda s: (-len(s), s))
SUF_SET = set(SUF)

CHO = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ"
JUNG = "ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ"
JONG = ["", "ㄱ", "ㄲ", "ㄳ", "ㄴ", "ㄵ", "ㄶ", "ㄷ", "ㄹ", "ㄺ", "ㄻ", "ㄼ",
        "ㄽ", "ㄾ", "ㄿ", "ㅀ", "ㅁ", "ㅂ", "ㅄ", "ㅅ", "ㅆ", "ㅇ", "ㅈ",
        "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ"]
BRIGHT = "ㅏㅑㅗㅛ"

# 되다/하다 系动词的词干以这些音结尾时，해요体是规则形，不用建表
VOWEL_SOLO = ("ㅏ", "ㅑ", "ㅓ", "ㅕ", "ㅐ", "ㅔ", "ㅗ", "ㅜ", "ㅣ", "ㅚ")


# 依赖词库缺失、但语法例句里高频出现的成分（助词 / 系词 / 依存名词）。
# 不补进来这些字就永远点不开，是覆盖率最后 4% 的主要来源。
EXTRA = {
    "처럼": ("助词", "처럼"), "마저": ("助词", "마저"), "조차": ("助词", "조차"),
    "밖에": ("助词", "밖에"), "커녕": ("助词", "커녕"), "대로": ("助词", "대로"),
    "이다": ("系词", "이다"), "아니다": ("形容词", "아니다"),
    "되다": ("动词", "되다"), "이다": ("系词", "이다"),
    "때문": ("名词", "때문"), "바람": ("名词", "바람"),
    "텐데": ("依存", "텐데"), "줄": ("依存名词", "줄"), "지": ("依存名词", "지"),
    "리": ("依存名词", "리"), "법": ("依存名词", "법"),
    "뻔": ("依存名词", "뻔"), "척": ("依存名词", "척"), "듯": ("依存名词", "듯"),
    "둥": ("依存名词", "둥"), "족족": ("依存名词", "족족"), "성싶다": ("形容词", "성싶다"),
    "무렵": ("名词", "무렵"), "나름": ("依存名词", "나름"), "마당": ("名词", "마당"),
    "차치": ("名词", "차치"), "고사": ("名词", "고사"), "요컨대": ("副词", "요컨대"),
    "마침내": ("副词", "마침내"), "십상": ("名词", "십상"), "그지없다": ("形容词", "그지없다"),
    "짝": ("名词", "짝"), "따름": ("依存名词", "따름"), "지경": ("名词", "지경"),
    "통": ("依存名词", "통"), "양": ("依存名词", "양"), "감": ("名词", "감"),
    "한": ("依存名词", "한"), "이상": ("名词", "이상"), "마찬가지": ("名词", "마찬가지"),
    "미루다": ("动词", "미루다"), "굽히다": ("动词", "굽히다"),
    "그치다": ("动词", "그치다"), "늘다": ("动词", "늘다"),
    "지키다": ("动词", "지키다"), "챙기다": ("动词", "챙기다"),
    "서두르다": ("动词", "서두르다"), "넘어지다": ("动词", "넘어지다"),
    "몰려들다": ("动词", "몰려들다"), "막히다": ("动词", "막히다"),
    "취소되다": ("动词", "취소되다"), "망하다": ("动词", "망하다"),
    "물러서다": ("动词", "물러서다"), "지적": ("名词", "지적"),
    "처벌": ("名词", "처벌"), "피해": ("名词", "피해"), "논란": ("名词", "논란"),
    "재직": ("名词", "재직"), "조사": ("名词", "조사"),
}


def dec(s):
    n = ord(s) - 0xAC00
    return n // 588, n // 28 % 21, n % 28      # 初声/中声/终声索引


def comp(ci, ji, ki=0):
    return chr(0xAC00 + ci * 588 + ji * 28 + ki)


def is_hangul(ch):
    return "가" <= ch <= "힣"


def with_jong(s, jong):
    """给最后一个字加收音：크 + ㄴ = 큰，되 + ㄹ = 될。
    已经有收音的字加不上，返回 None。"""
    if not s or not is_hangul(s[-1]):
        return None
    ci, ji, ki = dec(s[-1])
    if ki:
        return None
    return s[:-1] + comp(ci, ji, JONG.index(jong))


def stem_of(w):
    return w[:-1] if len(w) >= 2 and w.endswith("다") else w


def eoyo(stem):
    """해요体现时：가다→가요 / 먹다→먹어요 / 하다→해요"""
    if not stem:
        return "요"
    if stem.endswith("하"):
        return stem[:-1] + "해요"
    last = stem[-1]
    if not is_hangul(last):
        return stem + "어요"
    ci, ji, ki = dec(last)
    v = JUNG[ji]
    if v == "ㅡ":
        return stem[:-1] + comp(ci, JUNG.index("ㅓ")) + "요"
    if not ki and v in VOWEL_SOLO:
        return stem + "요"
    suf_v = "ㅏ" if v in BRIGHT else "ㅓ"
    if not ki:
        if v in ("ㅏ", "ㅑ"):
            return stem[:-1] + comp(ci, ji) + "요"
        if v == "ㅗ":
            return stem[:-1] + comp(ci, JUNG.index("ㅘ")) + "요"
        if v in ("ㅓ", "ㅕ", "ㅐ", "ㅔ"):
            return stem[:-1] + comp(ci, ji) + "요"
        if v == "ㅜ":
            return stem[:-1] + comp(ci, JUNG.index("ㅝ")) + "요"
        if v == "ㅣ":
            return stem[:-1] + comp(ci, JUNG.index("ㅕ")) + "요"
    return stem + comp(CHO.index("ㅇ"), JUNG.index(suf_v)) + "요"


def past(stem):
    """해요体过去时：먹다→먹었어요 / 하다→했어요 / 오다→왔어요 / 보다→봤어요"""
    if not stem:
        return "었어요"
    if stem.endswith("하"):
        return stem[:-1] + "했어요"
    last = stem[-1]
    if not is_hangul(last):
        return stem + "었어요"
    ci, ji, ki = dec(last)
    v = JUNG[ji]
    k_ss = JONG.index("ㅆ")
    if not ki:
        if v == "ㅡ":
            return stem[:-1] + comp(ci, JUNG.index("ㅓ"), k_ss) + "어요"
        if v == "ㅗ":
            return stem[:-1] + comp(ci, JUNG.index("ㅘ"), k_ss) + "어요"
        if v == "ㅜ":
            return stem[:-1] + comp(ci, JUNG.index("ㅝ"), k_ss) + "어요"
        if v == "ㅣ":
            return stem[:-1] + comp(ci, JUNG.index("ㅕ"), k_ss) + "어요"
        if v == "ㅐ":
            return stem[:-1] + comp(ci, JUNG.index("ㅐ"), k_ss) + "어요"
        return stem[:-1] + comp(ci, ji, k_ss) + "어요"
    return stem + comp(CHO.index("ㅇ"), JUNG.index("ㅏ" if v in BRIGHT else "ㅓ"),
                       k_ss) + "요"


# 能点开、但词库里没有独立词条的功能词（系词 / 助词 / 依存名词）。
# 点词浮层拿不到词条时用它兜底 —— 否则用户点「처럼」「밖에」只会看到
# 「暂时没有单独的词条」，等于白点。
GLOSS = {
    "이다": "是（系词，接在名词后）", "아니다": "不是",
    "되다": "成为、变成", "처럼": "像……一样（助词）",
    "마저": "连……也（助词）", "조차": "连……都（助词）",
    "밖에": "只、仅（后面必须跟否定）", "커녕": "别说……（助词）",
    "대로": "按照……（助词）", "때문": "因为（때문에 / 때문이다）",
    "바람": "风；바람에 = 因为……", "줄": "줄 알다 / 모르다：知道 / 不知道",
    "지": "-ㄴ 지：已经……（时间）", "리": "-ㄹ 리가 없다：不可能",
    "법": "-는 법이다：理应……", "뻔": "-ㄹ 뻔하다：差点……",
    "척": "-는 척하다：装作……", "듯": "-는 듯하다：好像……",
    "둥": "-는 둥 마는 둥：似做非做", "무렵": "时分、前后",
    "나름": "各自、自有其理", "마당": "既然到了这一步",
    "차치": "且不谈（차치하고）", "고사": "姑且不论（고사하고）",
    "요컨대": "总而言之", "마침내": "终于",
    "십상": "-기 십상이다：十有八九会……", "그지없다": "无比……",
    "짝": "对、双", "따름": "-ㄹ 따름이다：只是……",
    "지경": "-는 지경이다：落到……的地步", "통": "-는 통에：因为……",
    "양": "-는 양：装作……", "감": "感觉",
    "한": "-ㄴ 한：只要……", "이상": "-는 이상：既然……",
    "마찬가지": "一样、同样", "족족": "-는 족족：一个个都……",
    "텐데": "-ㄹ 텐데：本该……", "성싶다": "-ㄹ 성싶다：好像……",
}


def build():
    words = json.load(open(ROOT / "data" / "words.json", encoding="utf-8"))
    grammar = json.load(open(ROOT / "data" / "grammar.json", encoding="utf-8"))

    form_to_lemma = {}
    lemma_pos = {}

    def put(f, lemma, pos):
        if not f or len(f) > 6:
            return
        if not re.fullmatch(r"[가-힣]+", f):
            return
        if f not in form_to_lemma:
            form_to_lemma[f] = lemma
            lemma_pos[lemma] = pos

    # 名词/其他类先占位，动词形容词后写入 → 同一形态名词赢
    PRED = ("动词", "形容词", "补助谓词")
    nouns = [w for w in words if (w.get("pos") or "") not in PRED]
    verbs = [w for w in words if (w.get("pos") or "") in PRED]

    # ⓪ 补充词：词库缺口里语法例句高频出现的助词/系词/依存名词
    for ko, (pos, lem) in EXTRA.items():
        put(ko, lem, pos)

    # ① 名词本体
    for w in nouns:
        put(w["korean"], w["korean"], w.get("pos") or "")

    # ② 名词 + 助词。单独建表，避免「물 + 을」被动词 묻다 的变位 물 抢走
    #    注意助词表要按长度降序，은/는/이/가 这类单字助词放后面
    NOUN_PART = ["에서는", "에서도", "으로는", "으로도", "까지는", "부터는",
                 "에서", "에게", "한테", "으로", "부터", "까지", "에는", "에도",
                 "이랑", "하고",
                 "은", "는", "을", "를", "이", "가", "의", "에", "도", "만", "로",
                 "와", "과", "랑", "께", "쯤"]
    for w in nouns:
        ko = w["korean"]
        if not re.fullmatch(r"[가-힣]+", ko) or len(ko) > 4:
            continue
        pos = w.get("pos") or ""
        for p in NOUN_PART:
            put(ko + p, ko, pos)

    # ③ 动词/形容词本体
    for w in verbs:
        put(w["korean"], w["korean"], w.get("pos") or "")

    # ④ 「剥不出来」的活用形：하다系 / ㅡ脱落 / ㅗㅜㅣ合并 / ㅂㄷㅅㅎ르不规则
    for w in verbs:
        ko = w["korean"]
        pos = w.get("pos") or ""
        if pos not in PRED or len(ko) < 2 or not ko.endswith("다"):
            continue
        st = stem_of(ko)
        if not st or not is_hangul(st[-1]):
            continue
        ci, ji, ki = dec(st[-1])
        v = JUNG[ji]

        # 하다 → 해 / 했 / 합 / 한 / 할 / 하
        if st.endswith("하"):
            h = st[:-1]
            for f in ("해요", "해", "했어요", "했", "합니다", "합시다", "해서",
                      "하고", "한", "할", "하는", "했는데", "하지만", "해도",
                      "해야", "했다", "했다면", "하려고", "하려면", "하기",
                      "하기로", "하는데", "한데"):
                put(h + f, ko, pos)

        # ㅡ 脱落（쓰다→써 / 크다→커）
        if not ki and v == "ㅡ":
            base = st[:-1] + comp(ci, JUNG.index("ㅓ"))
            for f in ("", "요", "서", "어요", "어", "었어요", "었", "면", "니까", "고"):
                put(base + f, ko, pos)

        # ㅗ/ㅜ/ㅣ + 어 合并（오다→와 / 배우다→배워 / 마시다→마셔）
        if not ki and v in ("ㅗ", "ㅜ", "ㅣ"):
            alt = {"ㅗ": "ㅘ", "ㅜ": "ㅝ", "ㅣ": "ㅕ"}[v]
            base = st[:-1] + comp(ci, JUNG.index(alt))
            for f in ("", "요", "서", "어요", "어", "었어요", "었", "면", "니까", "고", "야"):
                put(base + f, ko, pos)
            if v == "ㅣ":
                for f in ("어요", "어", "었어요", "고"):
                    put(st + f, ko, pos)

        # 不规则：ㅂ / ㄷ / ㅅ / ㅎ
        alt = []
        if ki == JONG.index("ㅂ"):
            alt = [comp(ci, JUNG.index("ㅘ" if v == "ㅗ" else "ㅝ")),
                   comp(ci, ji) + "우", comp(ci, ji) + "오"]
        elif ki == JONG.index("ㄷ"):
            alt = [comp(ci, ji, JONG.index("ㄹ"))]
        elif ki == JONG.index("ㅅ"):
            alt = [comp(ci, ji)]
        elif ki == JONG.index("ㅎ"):
            alt = [comp(ci, ji), comp(ci, ji, JONG.index("ㅆ"))]
        for a in alt:
            ast = st[:-1] + a
            for f in ("", "요", "서", "어요", "었어요", "어", "은", "을", "은데",
                      "을까요", "을수록", "으니까", "으면", "어도"):
                put(ast + f, ko, pos)

        # 르 不规则（모르다→몰라 / 빠르다→빨라）
        if ko.endswith("르다") and len(ko) >= 3 and is_hangul(ko[-3]):
            c2, j2, _k = dec(ko[-3])
            head = ko[:-2]
            for vow in ("라", "러"):
                r = head + comp(c2, j2, JONG.index("ㄹ")) + vow
                for f in ("", "요", "서", "어요", "았어요", "었어요", "면", "니까"):
                    put(r + f, ko, pos)

        # 通用补建：把「词干 + 高频词尾」整体建表。
        # 目的有两个：
        #   ① 单字词干（있다/없다/싶다）剥词尾后 base 只有 1 个字，
        #      现行 lookup 要求 base + 다 在库里才认，这条路走不通 —— 必须建表。
        #   ② ㅗ 系过去时缩合（보다→봤 / 오다→왔 / 가다→갔）字符变了，剥不出来。
        e, p = eoyo(st), past(st)
        for f in (e, p, st + "고", st + "지", st + "서", st + "면",
                  st + "니까", st + "는데", st + "은", st + "을",
                  st + "는", st + "ㄴ", st + "ㄹ"):
            put(f, ko, pos)
        for f in (e, p):
            if f.endswith("요"):
                put(f[:-1], ko, pos)

    # ④-b 系词「이다」和「되다」的强缩合形。剥词尾完全拿不到，必须硬编码。
    for f in ("이에요", "예요", "입니다", "입니까", "이야", "이었다", "이었어요",
              "였다", "였어요", "이면", "이니까", "이고", "이지만", "이랑",
              "이라는", "이라고", "이는", "이죠", "이네요"):
        put(f, "이다", "系词")
    for f in ("돼요", "돼", "됐어요", "됐", "됩니다", "됐습니다", "돼서",
              "되어요", "되어", "되었어요", "되면", "되어서", "돼도",
              "됐는데", "됐지만", "됐어", "됐다", "됐죠", "됐네요", "됐고"):
        put(f, "되다", "动词")

    # ④-c 通用活用候选：词干 × 高频词尾 × 收音变化。
    # 例句里的 갔습니다 / 됐는데 / 큰 / 될 / 진 这些剥词尾剥不出来
    # （갔습니다 剥成 갔，갔다 不是原形），只能整条建表。
    # 这里宁滥勿缺 —— 后面「按例句裁剪」会把没用上的形态全丢掉，
    # 多生成的只是构建时间，不会进产物。
    ENDINGS = ("습니다", "니다", "십시오", "는데", "는데도", "지만", "고", "서",
               "면", "니까", "은", "을", "는", "던", "더니", "다", "죠", "네요",
               "어야", "어도", "어서", "거나", "도록", "지", "게", "요", "어",
               "아", "았", "었", "겠", "시", "신", "실", "셨", "습", "냐", "자",
               "며", "러", "려고", "려면", "면서", "을까요", "을게요", "을수록",
               "었는데", "았는데", "었지만", "았지만", "었더니", "았더니",
               # 复合词尾：하겠습니다 / 먹었습니다 这种，光有「겠」「습니다」
               # 两段拼不出来（하겠 + 습니다 ≠ 하겠습니다）
               "겠습니다", "겠어요", "겠는데", "겠지만", "시겠습니다",
               "셨습니다", "었습니다", "았습니다", "었어요", "았어요")
    for w in verbs:
        ko = w["korean"]
        pos = w.get("pos") or ""
        if pos not in PRED or len(ko) < 2 or not ko.endswith("다"):
            continue
        st = stem_of(ko)
        if not st or not is_hangul(st[-1]):
            continue
        p = past(st)
        p0 = p[:-2] if p.endswith("어요") else (p[:-1] if p.endswith("요") else p)
        e = eoyo(st)
        e0 = e[:-1] if e.endswith("요") else e
        for b in (st, p0, e0):
            if not b:
                continue
            put(b, ko, pos)
            for j in ("ㄴ", "ㄹ", "ㅁ", "ㅂ", "ㅆ"):
                x = with_jong(b, j)
                if x:
                    put(x, ko, pos)
            for f in ENDINGS:
                put(b + f, ko, pos)

    # ④ 例句反向裁剪：只保留【语法例句 + 单词例句】里真的用得上的形态。
    #    全量词库要 15 万条活用形（3MB+），但例句总共才十万字左右，
    #    按实际用到的裁一遍能小两个数量级。单词背面例句也要点词，所以两边一起算。
    lemma_set = set(form_to_lemma.values())
    tok = re.compile(r"[가-힣]+")
    sents = [e["kr"] for g in grammar for e in g["ex"]]
    sents += [e["ko"] for w in words for e in (w.get("examples") or [])]

    # 先算「不做剥离、只靠直查」能覆盖多少，剩下的靠剥离。
    # 修剪时保留两类：直查命中的形态（必须留），以及剥离时依赖的原形（必须留）。
    full = lemma_pos
    kept_forms = {}          # 形态 → 原形
    needed_lemmas = set()

    for s in sents:
        for m in tok.finditer(s):
            w = m.group()
            j, n = 0, len(w)
            while j < n:
                # 从长到短找：先直查，再剥词尾
                hit = None
                for L in range(min(7, n - j), 0, -1):
                    seg_txt = w[j:j + L]
                    lem = form_to_lemma.get(seg_txt)
                    if lem:
                        hit = (L, seg_txt, lem, True)
                        break
                    for sf in SUF:
                        mlen = len(sf)
                        if mlen >= len(seg_txt):
                            continue
                        if seg_txt.endswith(sf):
                            st = seg_txt[:len(seg_txt) - mlen]
                            cand = st + "다"
                            if cand in lemma_set:
                                hit = (L, seg_txt, cand, False)
                                break
                    if hit:
                        break
                if hit:
                    L, txt, lem, direct = hit
                    if direct:
                        kept_forms[txt] = lem
                    needed_lemmas.add(lem)
                    j += L
                else:
                    j += 1

    # 剥词尾可能依赖原形本身做 base（st + 다 命中），把命中原形也留进来
    for lem in list(needed_lemmas):
        kept_forms.setdefault(lem, lem)

    # 名词助词组合在原形被用到时也保留（「물을」→ 물 这类已经被 kept_forms 直收）
    # 但剥词尾「책을」→ 책，需要 책 作原形；若它没被直收，补上
    for lem in needed_lemmas:
        kept_forms.setdefault(lem, lem)

    lemmas = sorted(set(kept_forms.values()))
    lidx = {k: i for i, k in enumerate(lemmas)}
    forms = sorted(kept_forms)
    data = {
        "v": 1,
        "s": SUF,
        "l": lemmas,
        "f": forms,
        "b": [lidx[kept_forms[f]] for f in forms],
        # 只保留真的会出现的功能词释义，别把整张表塞进去
        "g": {k: v for k, v in GLOSS.items() if k in set(lemmas)},
    }
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")),
                   encoding="utf-8")
    print("形态 %d / 原形 %d → %s  %.1f KB"
          % (len(forms), len(lemmas), OUT.relative_to(ROOT),
             OUT.stat().st_size / 1024))


if __name__ == "__main__":
    build()
