#!/usr/bin/env python3
"""Narayaneeyam word plays for the quiz, from the owner's Google Doc "Narayaneeyam Word Plays".

Claude drafted the doc (2026-12-17) and the owner checks and edits it; the quiz uses only what is in
the doc. Each word play in the doc:

    70.7 — Names of metres (chandas)
    शाक्वर = the bull | the metre Shakvari
    जगती = the world | the metre Jagati
    Note: The poet describes the bull with names of metres ...

(the shloka number and a title; then one line per word: the word = its meaning in this shloka |
its other meaning; then an optional "Note:" line). A yamaka (the same sounds repeated with different
meanings) has no "other meaning": its lines are just "word = meaning in this shloka". A line
starting "Check:" is a reminder for the owner and is ignored. quiz.py attaches them to the Narayaneeyam
shlokas, and quiz.js asks them as match-the-following questions; build() makes the Word plays page
`wordplays/` (owner + study members only, like the Similes page; grouped by kind and by dashaka) and an
owner-only link on the Narayaneeyam page.

    python wordplays.py import <download.json>     # doc (HTML export) -> quiz/wordplays.json
then `python build.py home` (runs quiz.py).
"""
import base64
import html
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "quiz" / "wordplays.json"
HEAD = re.compile(r"^\s*(\d+)\s*\.\s*(\d+)\s*(?:[—–:-]\s*(.*))?$")
ITEM = re.compile(r"^\s*([^=|]+?)\s*=\s*([^|]+?)\s*(?:\|\s*(.+?)\s*)?$")   # "| other meaning" is optional
NOTE = re.compile(r"^\s*Note\s*[:\-–]\s*(.*)$", re.I)


def lines_of(download):
    doc = json.loads(Path(download).read_text(encoding="utf-8"))
    raw = base64.b64decode(doc["content"]).decode("utf-8")
    raw = re.sub(r"<a [^>]*href=\"#cmnt\d+\"[^>]*>.*?</a>", "", raw, flags=re.S)     # doc comments [a]
    body = raw.split("<body", 1)[-1]
    body = re.sub(r"<div[^>]*>.*?</div>", "", body, flags=re.S)                      # page header / footer
    out = []
    for block in re.findall(r"<(?:p|li|h\d)[^>]*>(.*?)</(?:p|li|h\d)>", body, re.S):
        t = html.unescape(re.sub(r"<[^>]+>", "", re.sub(r"<br\s*/?>", "\n", block)))
        out += [l.replace("\xa0", " ").strip() for l in t.split("\n")]
    return [l for l in out if l]


def parse(lines):
    plays, cur, problems = [], None, []
    for line in lines:
        m = HEAD.match(line)
        if m:
            cur = {"n": f"{int(m.group(1))}.{int(m.group(2))}", "title": (m.group(3) or "").strip(), "items": [], "note": ""}
            plays.append(cur)
            continue
        if cur is None:
            continue                                   # the doc's title and introduction
        if re.match(r"^\s*Check\s*[:\-–]", line, re.I):
            continue                                   # the owner's reminder to check an entry
        m = NOTE.match(line)
        if m:
            cur["note"] = (cur["note"] + " " + m.group(1)).strip()
            continue
        m = ITEM.match(line)
        if m:
            cur["items"].append([m.group(1).strip(), m.group(2).strip(), (m.group(3) or "").strip()])
        elif cur["note"]:
            cur["note"] += " " + line                  # a note running onto the next paragraph
        else:
            problems.append(f"{cur['n']}: not understood: {line[:80]}")
    good = []
    for p in plays:
        if len(p["items"]) < 2:
            problems.append(f"{p['n']}: needs at least two 'word = meaning' lines - left out")
        elif len({i[1].lower() for i in p["items"]}) < len(p["items"]):
            problems.append(f"{p['n']}: two words have the same meaning in the shloka - left out")
        else:
            good.append(p)
    return good, problems


KINDS = [                                          # (name, test on the lower-case title), first match wins
    ("Yamaka - the same sounds, new meanings", lambda t: t.startswith("yamaka")),
    ("Shlesha - one word, two meanings", lambda t: "shlesha" in t),
    ("Seeming contradictions (virodhabhasa)", lambda t: "virodhabhasa" in t),
    ("Names and hidden names", lambda t: "name" in t or "hidden" in t),
    ("Other plays on words", lambda t: True),
]
LINK_RE = re.compile(r"<!-- wordplays-link -->.*?<!-- /wordplays-link -->\s*", re.S)


def build(helpers):
    """The wordplays/ page (owner + study members only, like the Similes page) and its owner-only link on
    the Narayaneeyam page. Run by build.py home after quiz.py."""
    plays = json.loads(DATA.read_text(encoding="utf-8")) if DATA.exists() else []
    out = ROOT / "wordplays" / "index.html"
    verses = {}
    qd = ROOT / "quiz" / "data" / "narayaneeyam-1.json"
    if qd.exists():
        for ch in json.loads(qd.read_text(encoding="utf-8"))["chapters"]:
            for v in ch["v"]:
                verses[v["n"]] = (ch["p"], v["t"])
    plays = [p for p in plays if p["n"] in verses]
    _link(bool(plays))
    if not plays:
        if out.exists():
            out.unlink()
        return
    esc = html.escape

    def item(p):
        path, text = verses[p["n"]]
        other = any(r[2] for r in p["items"])
        rows = "".join(f'<tr><td class="wp-word" lang="sa">{esc(r[0])}</td><td>{esc(r[1])}</td>'
                       + (f'<td>{esc(r[2])}</td>' if other else "") + "</tr>" for r in p["items"])
        head = "<tr><th></th><th>In this shloka</th>" + ("<th>Other meaning</th>" if other else "") + "</tr>"
        shl = "<br>".join(esc(l) for l in text.split("\n"))
        note = f'<p class="simile-note">{esc(p["note"])}</p>' if p.get("note") else ""
        return (f'<li><a class="simile-n" href="../{path}#shloka-{p["n"]}">{p["n"]}</a> <strong>{esc(p["title"])}</strong>'
                f'<table class="wp-table">{head}{rows}</table>{note}'
                f'<details class="simile-shloka"><summary>Shloka</summary><p lang="sa">{shl}</p></details></li>')

    def section(title, anchor, groups):
        parts = []
        for g, ps in groups:
            if ps:
                parts.append(f'<details class="simile-group"><summary>{esc(g)} <span class="simile-count">{len(ps)}</span></summary>'
                             f'<ul class="simile-list">{"".join(item(p) for p in ps)}</ul></details>')
        return f'<h2 id="{anchor}">{title}</h2>\n' + "\n".join(parts)

    kinds = [(name, [p for p in plays if next(n for n, t in KINDS if t(p["title"].lower())) == name]) for name, _ in KINDS]
    tens = [(f"Dashakas {a}–{a + 9}", [p for p in plays if a <= int(p["n"].split(".")[0]) <= a + 9]) for a in range(1, 101, 10)]
    main_html = (
        '  <main class="content static-page similes-page" id="content">\n'
        f'    <p>The poet Narayana Bhattathiri\'s word plays in the Narayaneeyam: {len(plays)} of them. Each shows the words, '
        'what they mean in the shloka and the other meaning the poet plays on; tap a shloka number to read it in its dashaka. '
        'Grouped two ways - <a href="#by-kind">by the kind of word play</a> and <a href="#by-dashaka">by dashaka</a>.</p>\n'
        + section("By kind", "by-kind", kinds) + "\n" + section("By dashaka", "by-dashaka", tens) + "\n  </main>\n")
    page = helpers["render_chrome"]("Word plays in the Narayaneeyam | Samskrita Svadhyaya", "The poet's word plays in the Narayaneeyam.",
                                    "../", helpers["fill"](helpers["STATIC_HERO"], TITLE="Word plays in the Narayaneeyam",
                                                           SUBTITLE="श्लेषः यमकम् — the poet's play on words"), main_html)
    page = page.replace("</head>", '  <meta name="robots" content="noindex" />\n</head>', 1)
    page = page.replace('<html lang="en">', '<html lang="en" class="owner-only-page">', 1)
    out.parent.mkdir(exist_ok=True)
    out.write_text(page, encoding="utf-8")


def _link(on):
    """Owner-only "Word plays" link above the Narayaneeyam dashaka list (hidden like the Themes links)."""
    p = ROOT / "narayaneeyam" / "index.html"
    if not p.exists():
        return
    text = p.read_text(encoding="utf-8")
    new = LINK_RE.sub("", text)
    if on:
        link = ('<!-- wordplays-link --><p class="themes-link similes-link"><a href="../wordplays/">श्लेषः Word plays in the '
                'Narayaneeyam →</a></p><!-- /wordplays-link -->\n    ')
        new = new.replace('<div class="chapter-grid">', link + '<div class="chapter-grid">', 1)
    if new != text:
        p.write_text(new, encoding="utf-8")


def main():
    if len(sys.argv) >= 3 and sys.argv[1] == "import":
        sys.stdout.reconfigure(encoding="utf-8")
        plays, problems = parse(lines_of(sys.argv[2]))
        known = set()
        idx = ROOT / "quiz" / "data" / "narayaneeyam-1.json"
        if idx.exists():
            known = {v["n"] for c in json.loads(idx.read_text(encoding="utf-8"))["chapters"] for v in c["v"]}
        for p in plays:
            if known and p["n"] not in known:
                problems.append(f"{p['n']}: no such shloka on the site")
        for pr in problems:
            print("! " + pr)
        DATA.parent.mkdir(parents=True, exist_ok=True)
        DATA.write_text(json.dumps(plays, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        print(f"{len(plays)} word play(s) -> quiz/wordplays.json; now run: python build.py home")
    else:
        print(__doc__)


if __name__ == "__main__":
    main()
