#!/usr/bin/env python3
"""Similes (upama) in the Sundarakanda, from the owner's Google Doc "Sundarakanda Similes".

Claude drafts the doc a few sargas at a time (Sargas 1-10 first, 2026-12-17); the owner checks and
edits it, and the site uses only what is in the doc. Each shloka in the doc:

    5.1.5
    Hanuman (leaping into the sky) = Garuda carrying off a serpent | speed and power | गरुड इव
    Lanka = a city in the sky | splendour

(the shloka number on its own line; then one line per simile: what is described, with an optional
detail in brackets = what it is compared to | the shared quality | the Sanskrit words of the
comparison - the last two are optional). "Sarga N" headings are only for finding your way. "Note:" lines are shown with the shloka; "Check:" lines are
reminders for the owner and are ignored.

    python similes.py import <download.json>    # doc (HTML export) -> similes.json, then build.py home

Several docs (owner's choice 2026-12-18): the main doc "Sundarakanda Similes" (Sargas 1-10) and one doc per later batch,
"Sundarakanda Similes Sargas 11-20" etc. Claude drafts a batch as "Sundarakanda Similes – draft Sargas N-M" (ignored by
this script and the update buttons) and renames it, dropping "draft", once the owner has checked it. Importing a doc
replaces only that doc's entries in similes.json (each entry records its doc as "doc").

Uses: the Similes page `similes/` (owner + study members only, like Themes: noindex, owner-only-page,
not in the sitemap; grouped by what is described and by the kind of image), an owner-only link on
the Sundarakanda page, and quiz questions (quiz.py attaches them to the Sundarakanda shlokas as `sim`).
"""
import base64
import html
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "similes.json"
DOC_TITLE = re.compile(r"Sundarakanda\s+Similes(\s+Sargas\s+\d+\s*[-–]\s*\d+)?", re.I)   # never a "draft"
HEAD = re.compile(r"^\s*(5)\s*\.\s*(\d+)\s*\.\s*(\d+)\s*(?:[—–:-].*)?$")
ITEM = re.compile(r"^\s*([^=|]+?)\s*=\s*([^|]+?)\s*(?:\|\s*([^|]*?)\s*)?(?:\|\s*(.*?)\s*)?$")
NOTE = re.compile(r"^\s*Note\s*[:\-–]\s*(.*)$", re.I)
SUNDARAKANDA = "thestoryofhanuman/sundarakanda"

# Kinds of image, for the "By image" half of the page (first match wins; the rest is "Other").
KINDS = [
    ("Gods, sages and legends", r"garuda|vishnu|indra|shiva|rudra|brahma|yama|kubera|varuna|agni\b|vayu|wind-god|wind god|"
     r"god|deva|asura|danava|gandharva|apsara|yaksha|siddha|sage|rishi|shesha|vasuki|airavata|kama|manmatha|"
     r"lakshmi|shri\b|rohini|narayana|trivikrama|mandara|churning|demon|celestial"),
    ("Sky, light and weather", r"moon|sun|star|planet|comet|meteor|sky|cloud|lightning|thunder|rain|rainbow|"
     r"dawn|twilight|dusk|night|day|light|lamp|flame|fire|blaze|ember|smoke|wind|storm|gale"),
    ("Water", r"ocean|sea|river|lake|pond|pool|wave|water|flood|stream|whirlpool|ganga|foam"),
    ("Mountains and the earth", r"mountain|hill|peak|rock|crag|meru|himalaya|himavan|kailasa|earth|cave|gem|"
     r"jewel|gold|pearl|crystal|diamond|mine"),
    ("Animals and birds", r"lion|elephant|tiger|bull|cow|horse|deer|serpent|snake|cobra|naga|bird|swan|"
     r"peacock|crane|eagle|hawk|bee|monkey|fish|crocodile|makara|jackal|wolf|boar|beast|calf"),
    ("Trees and flowers", r"tree|creeper|vine|flower|lotus|lily|bud|blossom|garden|grove|forest|leaf|ashoka|plant"),
    ("People and life", r"king|queen|woman|women|wife|bride|mother|child|man\b|men\b|warrior|hero|devotee|"
     r"ascetic|thief|lover|dancer|drunk|army|city|palace|house|chariot|weapon|arrow|banner|ornament|garland"),
]


def lines_of(download):
    doc = json.loads(Path(download).read_text(encoding="utf-8"))
    raw = base64.b64decode(doc["content"]).decode("utf-8")
    raw = re.sub(r"<a [^>]*href=\"#cmnt\d+\"[^>]*>.*?</a>", "", raw, flags=re.S)     # doc comments [a]
    body = raw.split("<body", 1)[-1]
    body = re.sub(r"<div[^>]*>.*?</div>", "", body, flags=re.S)                      # page header / footer
    out = []
    for block in re.findall(r"<(?:p|li|h\d)[^>]*>(.*?)</(?:p|li|h\d)>", body, re.S):
        t = html.unescape(re.sub(r"<[^>]+>", "", re.sub(r"<br\s*/?>", "\n", block)))
        out += [l.replace("\xa0", " ").replace("​", "").strip() for l in t.split("\n")]
    return [l for l in out if l]


def parse(lines):
    out, cur, problems = [], None, []
    for line in lines:
        m = HEAD.match(line)
        if m:
            cur = {"n": f"5.{int(m.group(2))}.{int(m.group(3))}", "similes": [], "note": ""}
            out.append(cur)
            continue
        if cur is None or re.match(r"^\s*(Check\s*[:\-–]|Sarga\s+\d+\b)", line, re.I):
            continue                                   # the doc's introduction / the owner's reminders
        m = NOTE.match(line)
        if m:
            cur["note"] = (cur["note"] + " " + m.group(1)).strip()
            continue
        m = ITEM.match(line)
        if m:
            subj = m.group(1).strip()
            d = re.match(r"^(.*?)\s*\((.*)\)\s*$", subj)
            subject, detail = (d.group(1).strip(), d.group(2).strip()) if d else (subj, "")
            cur["similes"].append({"subject": subject, "detail": detail, "image": m.group(2).strip(),
                                   "quality": (m.group(3) or "").strip(), "sa": (m.group(4) or "").strip()})
        else:
            problems.append(f"{cur['n']}: not understood, left out: {line[:80]}")
    for e in out:
        if not e["similes"]:
            problems.append(f"{e['n']}: no 'described = compared to' line - left out")
    return [e for e in out if e["similes"]], problems


def load():
    return json.loads(DATA.read_text(encoding="utf-8")) if DATA.exists() else []


def kind_of(image):
    low = image.lower()
    for name, pat in KINDS:
        if re.search(pat, low):
            return name
    return "Other images"


def shlokas():
    """Sundarakanda shloka number -> (chapter path, sarga label, shloka lines) from the quiz data."""
    out = {}
    p = ROOT / "quiz" / "data" / "hanuman-2.json"
    if p.exists():
        for ch in json.loads(p.read_text(encoding="utf-8"))["chapters"]:
            for v in ch["v"]:
                out[v["n"]] = (ch["p"], ch["l"], v["t"])
    return out


def build(helpers):
    """The similes/ page and the owner-only link on the Sundarakanda page (run by build.py home)."""
    data, verses = load(), shlokas()
    out = ROOT / "similes" / "index.html"
    _link(bool(data))
    if not data:
        if out.exists():
            out.unlink()
        return
    esc = html.escape
    rows = []                                           # (entry, simile, verse) for published shlokas only
    for e in data:
        if e["n"] in verses:
            rows += [(e, s, verses[e["n"]]) for s in e["similes"]]

    def item(e, s, v, show_subject):
        path, sarga, text = v
        who = esc(s["subject"]) + (f", {esc(s['detail'])}" if s["detail"] else "")
        line = (f'<strong>{who}</strong>' if show_subject else who) + f' — like <em>{esc(s["image"])}</em>'
        if s["quality"]:
            line += f' <span class="simile-q">({esc(s["quality"])})</span>'
        sa = f'<span class="simile-sa" lang="sa">{esc(s["sa"])}</span> ' if s["sa"] else ""
        shl = "<br>".join(esc(l) for l in text.split("\n"))
        note = f'<p class="simile-note">{esc(e["note"])}</p>' if e.get("note") else ""
        return (f'<li><a class="simile-n" href="../{path}#shloka-{e["n"]}">{e["n"]}</a> {sa}{line}'
                f'<details class="simile-shloka"><summary>Shloka</summary><p lang="sa">{shl}</p>{note}</details></li>')

    def section(title, key, show_subject):
        groups = {}
        for r in rows:
            groups.setdefault(key(r), []).append(r)
        order = sorted(groups, key=lambda g: (-len(groups[g]), g)) if key is not kind_key else \
            [k for k, _ in KINDS] + ["Other images"]
        parts = []
        for g in order:
            if g not in groups:
                continue
            lis = "".join(item(*r, show_subject) for r in groups[g])
            parts.append(f'<details class="simile-group"><summary>{esc(g)} <span class="simile-count">{len(groups[g])}</span>'
                         f'</summary><ul class="simile-list">{lis}</ul></details>')
        return f'<h2 id="{title.lower().replace(" ", "-")}">{title}</h2>\n' + "\n".join(parts)

    def kind_key(r):
        return kind_of(r[1]["image"])

    sargas = sorted({int(e["n"].split(".")[1]) for e, _, _ in rows})
    span = f"Sargas {sargas[0]}–{sargas[-1]} so far" if len(sargas) > 1 else f"Sarga {sargas[0]} so far"
    if sargas[-1] >= 68 and sargas[0] == 1:
        span = "all 68 sargas"
    main_html = (
        '  <main class="content static-page similes-page" id="content">\n'
        f'    <p>Valmiki\'s similes in the Sundarakanda ({span}): {len(rows)} similes. Each is listed with '
        'its shloka; tap a shloka number to read it in its sarga. Grouped two ways - <a href="#by-subject">by what is '
        'described</a> and <a href="#by-image">by the kind of image</a>.</p>\n'
        + section("By subject", lambda r: r[1]["subject"], False) + "\n"
        + section("By image", kind_key, True) + "\n  </main>\n")
    page = helpers["render_chrome"]("Similes in the Sundarakanda | Samskrita Svadhyaya", "Valmiki's similes in the Sundarakanda.",
                                    "../", helpers["fill"](helpers["STATIC_HERO"], TITLE="Similes in the Sundarakanda",
                                                           SUBTITLE="उपमा — Valmiki's comparisons, gathered"), main_html)
    page = page.replace("</head>", '  <meta name="robots" content="noindex" />\n</head>', 1)
    page = page.replace('<html lang="en">', '<html lang="en" class="owner-only-page">', 1)
    out.parent.mkdir(exist_ok=True)
    out.write_text(page, encoding="utf-8")


LINK_RE = re.compile(r"<!-- similes-link -->.*?<!-- /similes-link -->\s*", re.S)


def _link(on):
    """Owner-only "Similes" link above the Sundarakanda chapter list (hidden like the Themes links)."""
    p = ROOT / SUNDARAKANDA / "index.html"
    if not p.exists():
        return
    text = p.read_text(encoding="utf-8")
    new = LINK_RE.sub("", text)
    if on:
        link = ('<!-- similes-link --><p class="themes-link similes-link"><a href="../../similes/">उपमा Similes in the '
                'Sundarakanda →</a></p><!-- /similes-link -->\n    ')
        new = new.replace('<div class="chapter-grid">', link + '<div class="chapter-grid">', 1)
    if new != text:
        p.write_text(new, encoding="utf-8")


def main():
    if len(sys.argv) != 3 or sys.argv[1] != "import":
        sys.exit(__doc__)
    title = re.sub(r"\s+", " ", json.loads(Path(sys.argv[2]).read_text(encoding="utf-8")).get("title", "Sundarakanda Similes")).strip()
    if not DOC_TITLE.fullmatch(title):
        sys.exit(f"Not a checked Similes doc: {title!r} (a draft is moved in by renaming it once checked)")
    key = re.sub(r"[–-]", "-", title.lower())
    data, problems = parse(lines_of(sys.argv[2]))
    for e in data:
        e["doc"] = key
    others = [e for e in load() if e.get("doc", "sundarakanda similes") != key]
    known = shlokas()
    for e in data:
        if known and e["n"] not in known:
            problems.append(f"{e['n']}: no such shloka on the site (yet)")
    for e in data:
        if any(o["n"] == e["n"] for o in others):
            problems.append(f"{e['n']}: also in another Similes doc - both are kept")
    allx = sorted(others + data, key=lambda e: [int(x) for x in e["n"].split(".")])
    DATA.write_text(json.dumps(allx, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    for p in problems:
        print("!", p)
    print(f"{sum(len(e['similes']) for e in data)} simile(s) in {len(data)} shloka(s) from {title} -> similes.json "
          f"({sum(len(e['similes']) for e in allx)} in all); "
          "now run: python build.py home")


if __name__ == "__main__":
    main()
