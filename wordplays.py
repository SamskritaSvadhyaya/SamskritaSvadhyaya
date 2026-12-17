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
shlokas, and quiz.js asks them as match-the-following questions.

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
