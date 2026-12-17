#!/usr/bin/env python3
"""Quiz data, built from the published chapter pages (run by `build.py home`).

For each quiz text it writes quiz/data/<key>-<n>.json per part (and index.json listing them): each part's chapters
(address, "Dashaka 61", subject line) and each chapter's shlokas (printed number, the shloka's
lines, its Simple Meaning and its word-by-word pairs). quiz.js makes the questions from these
in the browser, so they always match the pages:
  - "Which chapter is this shloka from?"
  - "What does this word mean?"   (word-by-word pairs)
  - "Which is the meaning of this shloka?"  (Simple Meaning)
Story questions will come later from a Google Doc the owner checks.

    python quiz.py
"""
import hashlib
import html
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "quiz" / "data"

# key -> (title, [(texts.json slug, work slug or None, part name)])
TEXTS = {
    "hanuman": ("The Story of Hanuman", [
        ("thestoryofhanuman", "kishkindhakanda", "Kishkindhakanda"),
        ("thestoryofhanuman", "sundarakanda", "Sundarakanda"),
        ("thestoryofhanuman", "yudhdhakanda", "Yuddhakanda"),
    ]),
    "narayaneeyam": ("Narayaneeyam", [
        ("narayaneeyam", None, "Narayaneeyam"),
    ]),
    "bhagavatam": ("Shrimad Bhagavatam", [
        ("shrimad-bhagavatam-mahatmya", None, "Mahatmya"),
        ("shrimad-bhagavatam-canto-1", None, "Canto 1"),
        ("shrimad-bhagavatam-canto-10", "book-1", "Canto 10, Book 1"),
        ("shrimad-bhagavatam-canto-10", "book-2", "Canto 10, Book 2"),
    ]),
}

NUM = re.compile(r"॥\s*([0-9०-९]+(?:\s*\.\s*[0-9०-९]+)+)\s*॥")
PARA = re.compile(r"<p([^>]*)>(.*?)</p>", re.S)
DEVA = re.compile(r"[ऀ-ॿ]")


def text_of(fragment):
    s = re.sub(r"<br\s*/?>", "\n", fragment)
    s = html.unescape(re.sub(r"<[^>]+>", "", s)).replace("\xa0", " ")
    return "\n".join(re.sub(r"[ \t]+", " ", l).strip() for l in s.split("\n")).strip()


def word_pairs(fragment):
    """'Word-by-word meaning:' paragraph -> [[sanskrit, english], ...] (bold Devanagari, then its gloss)."""
    body = re.sub(r"^.*?Word[- ]by[- ]word[^<:]*:?\s*(</strong>)?", "", fragment, count=1, flags=re.S | re.I)
    parts = re.split(r"<strong>(.*?)</strong>", body, flags=re.S)
    pairs, word = [], ""
    for i, part in enumerate(parts):
        t = text_of(part).replace("\n", " ").strip(" ,;")
        if i % 2:                                     # bold: the Sanskrit word (may come in pieces)
            if DEVA.search(t):
                word = (word + " " + t).strip()
        elif t:
            if word and not DEVA.search(t):
                pairs.append([word, t])
            word = ""
    return [p for p in pairs if 1 < len(p[1]) <= 80]


def chapter_data(rel):
    page = ROOT / rel / "index.html"
    if not page.exists():
        return []
    m = re.search(r'<main[^>]*id="content".*?</main>', page.read_text(encoding="utf-8"), re.S)
    shlokas, cur = [], None
    for attrs, inner in PARA.findall(m.group(0) if m else ""):
        t = text_of(inner)
        if "text-align:center" in attrs and NUM.search(t) and DEVA.search(t):
            num = re.sub(r"\s", "", NUM.findall(t)[-1])
            lines = [l for l in t.split("\n") if l.strip()]
            cur = {"n": num, "t": "\n".join(lines), "m": "", "w": []}
            shlokas.append(cur)
        elif cur is not None and re.match(r"\s*Word[- ]by[- ]word", t, re.I):
            cur["w"] = word_pairs(inner)
        elif cur is not None and re.match(r"\s*Simple\s+Meaning", t, re.I) and not cur["m"]:
            cur["m"] = re.sub(r"^\s*Simple\s+Meaning\s*:?\s*", "", t, flags=re.I)
    # keep the chapter's own shlokas (not ones quoted from elsewhere): most common prefix
    pre = [s["n"].rsplit(".", 1)[0] for s in shlokas]
    main_pre = max(set(pre), key=pre.count) if pre else ""
    seen, out = set(), []
    for s, p in zip(shlokas, pre):
        if p == main_pre and s["n"] not in seen:
            seen.add(s["n"])
            out.append(s)
    return out


def main():
    manifest = {e["slug"]: e for e in json.loads((ROOT / "texts.json").read_text(encoding="utf-8"))}
    OUT.mkdir(parents=True, exist_ok=True)
    for old in OUT.glob("*.json"):
        old.unlink()
    index = []
    for key, (title, parts) in TEXTS.items():
        groups = []
        for slug, work, name in parts:
            e = manifest.get(slug)
            if not e:
                continue
            chs = e.get("chapters", []) if work is None else next(
                (w.get("chapters", []) for w in e.get("works", []) if w["slug"] == work), [])
            base = slug if work is None else f"{slug}/{work}"
            chapters = []
            for c in chs:
                rel = f"{base}/{c['slug']}"
                v = chapter_data(rel)
                if v:
                    chapters.append({"p": rel + "/", "l": c.get("title", ""), "s": c.get("subject", ""), "v": v})
            if chapters:
                groups.append({"name": name, "chapters": chapters})
        if not groups:
            continue
        parts_idx = []
        for i, g in enumerate(groups, 1):
            f = f"{key}-{i}.json"
            body = json.dumps(g, ensure_ascii=False, separators=(",", ":"))
            (OUT / f).write_text(body, encoding="utf-8")
            parts_idx.append({"name": g["name"], "f": f, "h": hashlib.sha1(body.encode()).hexdigest()[:10],
                              "chapters": [{"l": c["l"], "s": c["s"]} for c in g["chapters"]]})
        index.append({"k": key, "t": title, "parts": parts_idx})
        n = sum(len(c["v"]) for g in groups for c in g["chapters"])
        print(f"quiz: {title}: {n} shlokas in {sum(len(g['chapters']) for g in groups)} chapters")
    (OUT / "index.json").write_text(json.dumps(index, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return index


if __name__ == "__main__":
    main()
