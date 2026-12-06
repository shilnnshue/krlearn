#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""给 index.html 里的静态资源加版本号（?v=<git 短 hash>）。

为什么需要：GitHub Pages 给静态资源的 Cache-Control 是 max-age=600，
浏览器十分钟内不会重新请求。改完推上去，用户在手机上看到的还是旧版，
很容易当成「怎么改了没生效 / 出 bug 了」。

用法：
    python tools/stamp.py          # 用当前 HEAD 的短 hash
    python tools/stamp.py 1a2b3c   # 指定版本号

发布流程：改完 → python tools/stamp.py → git commit → git push。
"""
import io
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
INDEX = os.path.join(ROOT, 'index.html')

# 只有这三个会被浏览器长期缓存；index.html 自己不带缓存（no-cache），所以不用加
ASSETS = [
    'assets/styles.css',
    'assets/app.js',
    'vendor/ts-fsrs.umd.js',
]


def git_hash():
    try:
        out = subprocess.check_output(
            ['git', 'rev-parse', '--short', 'HEAD'],
            cwd=ROOT, stderr=subprocess.DEVNULL)
        return out.decode('ascii').strip()
    except Exception:
        return ''


def main():
    ver = (sys.argv[1] if len(sys.argv) > 1 else git_hash()) or 'dev'
    raw = io.open(INDEX, 'r', encoding='utf-8', newline='').read()
    n = 0
    for a in ASSETS:
        # 匹配 href="assets/app.js" 或已经带 ?v=... 的写法
        pat = re.compile(r'(["\'])' + re.escape(a) + r'(\?v=[^"\']*)?(["\'])')
        raw, k = pat.subn(lambda m: m.group(1) + a + '?v=' + ver + m.group(3), raw)
        n += k
    io.open(INDEX, 'w', encoding='utf-8', newline='').write(raw)
    print('版本号 %s · 替换 %d 处' % (ver, n))
    if n != len(ASSETS):
        print('⚠ 只替换了 %d 处，检查 index.html 里的引用是否还在' % n)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
