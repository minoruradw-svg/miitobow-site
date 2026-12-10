# -*- coding: utf-8 -*-
"""記事に、検索やAI向けの情報を足す（2026-12-10・AIO点検の対応）。何度実行しても同じ結果になる。

  調査記事（articles/research-*.html・調査部屋を除く）:
    - 構造化データ（Article・著者・FAQPage）を </head> の直前に入れる。FAQは本文の「よくある質問」と同じ文章
    - PR表記の下に「公開日」（更新があれば「更新日」も）を出す
  LINEスタンプ・絵文字などの記事: description・canonical・共有用の画像（og）が無ければ足す

使い方: 記事を足したり直したりしたら、commit の前に  python tools/add_article_meta.py
公開日は git で最初に追加された日（未コミットの新規は今日）。更新日は sitemap.xml の lastmod が公開日より後の時だけ。
"""
import datetime
import html
import json
import re
import subprocess
import urllib.parse
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = "https://miitobow.com"
AUTHOR = {"@type": "Person", "name": "ミートボー", "url": SITE + "/about/",
          "sameAs": ["https://www.threads.net/@miitobow", "https://x.com/miitobow", "https://note.com/miitobow_studio"]}


def plain(fragment):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", fragment))).strip()


def meta(text, key):
    m = re.search(rf'<meta[^>]+(?:name|property)="{key}"[^>]*content="([^"]*)"', text)
    return html.unescape(m.group(1)) if m else ""


def published(rel):
    out = subprocess.run(["git", "log", "--diff-filter=A", "--format=%cs", "--", rel], cwd=ROOT,
                         capture_output=True, text=True).stdout.split()
    return out[-1] if out else datetime.date.today().isoformat()


def jp(day):
    d = datetime.date.fromisoformat(day)
    return f"{d.year}年{d.month}月{d.day}日"


def faq_items(text):
    start = text.find("よくある質問</h2>")
    if start < 0:
        return []
    end = text.find("<h2", start + 10)
    items = []
    for block in re.findall(r'<div class="faq-item">(.*?)</div>', text[start:end], re.S):
        parts = re.split(r"<br\s*/?>", block, maxsplit=1)
        if len(parts) != 2:
            continue
        q = re.sub(r"^Q[.．]\s*", "", plain(parts[0]))
        a = re.sub(r"^A[.．]\s*", "", plain(parts[1]))
        if q and a:
            items.append({"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}})
    return items


def research(path, lastmods):
    rel = path.relative_to(ROOT).as_posix()
    text = path.read_bytes().decode("utf-8")
    nl = "\r\n" if "\r\n" in text else "\n"
    url = f"{SITE}/articles/{path.stem}"
    day = published(rel)
    mod = max(lastmods.get(url, day), day)

    dates = f"公開日：{jp(day)}" + (f"　更新日：{jp(mod)}" if mod > day else "")
    line = f'<p class="pr-date pr-note" style="border-left-color:transparent;margin-top:-20px;margin-bottom:24px">{dates}</p>'
    text = re.sub(r'(\r?\n)?<p class="pr-date[^"]*"[^>]*>.*?</p>', "", text, flags=re.S)
    text, n = re.subn(r'(<p class="pr-note">.*?</p>)', lambda m: m.group(1) + nl + line, text, count=1, flags=re.S)
    assert n == 1, (rel, "pr-note がありません")

    article = {"@type": "Article", "headline": meta(text, "og:title"), "description": meta(text, "description"),
               "image": meta(text, "og:image"), "datePublished": day, "dateModified": mod, "inLanguage": "ja",
               "mainEntityOfPage": url, "author": AUTHOR, "publisher": AUTHOR}
    graph = [article]
    faq = faq_items(text)
    if faq:
        graph.append({"@type": "FAQPage", "mainEntity": faq})
    data = json.dumps({"@context": "https://schema.org", "@graph": graph}, ensure_ascii=False,
                      separators=(",", ":")).replace("</", "<\\/")
    tag = f'<script type="application/ld+json" id="article-ld">{data}</script>'
    text = re.sub(r'<script type="application/ld\+json" id="article-ld">.*?</script>(\r?\n)?', "", text, flags=re.S)
    assert text.count("</head>") == 1, rel
    text = text.replace("</head>", tag + nl + "</head>")
    path.write_bytes(text.encode("utf-8"))
    return len(faq)


def other(path):
    text = path.read_bytes().decode("utf-8")
    if 'rel="canonical"' in text:
        return False
    nl = "\r\n" if "\r\n" in text else "\n"
    url = f"{SITE}/articles/{path.stem}"
    title = plain(re.search(r"<title>(.*?)</title>", text, re.S).group(1))
    body = re.sub(r"<script.*?</script>|<style.*?</style>", " ", text[text.find("<body"):], flags=re.S)
    tags = []
    desc = meta(text, "description")
    if not desc:
        # 見出しの後ろの、最初の説明らしい段落（短いラベルは飛ばす）
        after = body[body.find("</h1>"):]
        desc = next((plain(p) for p in re.findall(r"<p[^>]*>(.*?)</p>", after, re.S) if len(plain(p)) >= 25), "")
        if not desc:
            desc = f"{title}。miitobowのキャラクターのシリーズ一覧です。"
        desc = desc if len(desc) <= 110 else desc[:108] + "…"
        tags.append(f'<meta name="description" content="{html.escape(desc)}">')
    tags.append(f'<link rel="canonical" href="{url}">')
    tags += [f'<meta property="og:type" content="article">', f'<meta property="og:title" content="{html.escape(title)}">',
             f'<meta property="og:description" content="{html.escape(desc)}">', f'<meta property="og:url" content="{url}">']
    img = re.search(r'<img[^>]+src="([^"]+)"', body)
    if img:
        full = urllib.parse.urljoin(url, urllib.parse.quote(html.unescape(img.group(1)), safe="/:%"))
        tags += [f'<meta property="og:image" content="{full}">', '<meta name="twitter:card" content="summary">']
    assert text.count("</head>") == 1, path.name
    path.write_bytes(text.replace("</head>", nl.join(tags) + nl + "</head>").encode("utf-8"))
    return True


def main():
    sitemap = (ROOT / "sitemap.xml").read_text(encoding="utf-8")
    lastmods = {}
    for block in re.findall(r"<url>(.*?)</url>", sitemap, re.S):
        loc, mod = re.search(r"<loc>(.*?)</loc>", block), re.search(r"<lastmod>(.*?)</lastmod>", block)
        if loc and mod:
            lastmods[loc.group(1)] = mod.group(1)
    tracked = subprocess.run(["git", "ls-files", "-z", "articles/*.html"], cwd=ROOT, capture_output=True,
                             check=True).stdout.decode("utf-8").split("\0")
    done = faqs = others = 0
    for rel in tracked:
        if not rel or rel.count("/") != 1:
            continue
        path = ROOT / rel
        if path.name.startswith("research-") and path.stem != "research-room":
            faqs += research(path, lastmods) > 0
            done += 1
        else:
            others += other(path)
    print(f"調査記事 {done}本（FAQつき {faqs}本）／その他に説明などを追加 {others}本")


if __name__ == "__main__":
    main()
