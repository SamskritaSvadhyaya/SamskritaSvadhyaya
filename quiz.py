#!/usr/bin/env python3
"""Quiz data, built from the published chapter pages (run by `build.py home`).

For each quiz text it writes quiz/data/<key>-<n>.json per part (and index.json listing them): each part's chapters
(address, "Dashaka 61", subject line) and each chapter's shlokas (printed number, the shloka's
lines, its Simple Meaning and its word-by-word pairs). quiz.js makes the questions from these
in the browser, so they always match the pages:
  - "What does this word mean?"   (word-by-word pairs)
  - "Which is the meaning of this shloka?"  (Simple Meaning)
  - Narayaneeyam word plays as match-the-following ("p": [title, [[word, meaning here, other meaning]], note]),
    from quiz/wordplays.json (wordplays.py, the owner's checked doc "Narayaneeyam Word Plays")
  - "What does X mean?" / "What is the grammatical form of X?" from the owner's Ashtadhyayi notes
    (small-print lines ending "src. Kosha, Ashtadhyayi" etc.; "d": [word, note] or, for a grammar note,
    [word, note, "its grammatical terms"] - "" if too few terms to ask about)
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
    "geeta": ("Bhagavad Geeta", [
        ("bhagavad-geeta", None, "Bhagavad Geeta"),
    ]),
    "bhagavatam": ("Shrimad Bhagavatam", [
        ("shrimad-bhagavatam-mahatmya", None, "Mahatmya"),
        ("shrimad-bhagavatam-canto-1", None, "Canto 1"),
        ("shrimad-bhagavatam-canto-10", "book-1", "Canto 10, Book 1"),
        ("shrimad-bhagavatam-canto-10", "book-2", "Canto 10, Book 2"),
    ]),
}

NUM = re.compile(r"॥\s*([0-9०-९]+(?:\s*\.\s*[0-9०-९]+)+)\s*॥")
GRAMMAR = re.compile(r"लकार|वचनम्|विभक्ति|प्रथमा|द्वितीया|तृतीया|चतुर्थी|पञ्चमी|षष्ठी|सप्तमी|सम्बोधन|संबोधन|पुरुषः\s*,")
TERMS = re.compile(r"[\u0900-\u097F]*(?:लिङ्गः|लकारः|पुरुषः|वचनम्|पदम्|कर्तरि|भावकर्मणोः|कर्मणि)[\u0900-\u097F]*")
BLOCK = re.compile(r"(<hr[^>]*>)|<(p|ul|ol)([^>]*)>(.*?)</\2>", re.S)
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


def dict_note(t):
    """A dictionary note "दीदिवि दी/दिवि mn. boiled rice, food, src. Kosha, Ashtadhyayi" -> [word, meaning]."""
    t = re.sub(r"\s+", " ", t).strip()
    m = re.search(r"[\s,.(-]*\bsrc\b.*$", t, re.I)
    if not m:
        return None
    body = t[:m.start()].strip(" -—,.;:")
    hw = re.match(r"([\u0900-\u097F]+(?:[-—][\u0900-\u097F]+)*)", body)
    if not hw:
        return None
    word = hw.group(1)
    rest = body[hw.end():].strip(" -—,.;:\u200b")
    sign = re.match(r"[\u0900-\u0903\u093a-\u094f]+", rest)    # "प्रहर ः ..." - the ending belongs to the word
    if sign:
        word += sign.group(0)
        rest = rest[sign.end():].strip(" -—,.;:")
    plain = word.replace("—", "").replace("-", "")
    while True:                                       # "दून दून p. p. ..." - drop the repeated headword
        # the whole repeated word, with its ending ("प्रहर प्रहरः ...")
        r2 = re.sub(r"^(?:" + re.escape(word) + "|" + re.escape(plain) + r")[\u0900-\u097F]*", "", rest).strip(" -—,.;:")
        if r2 == rest:
            break
        rest = r2
    if len(re.sub(r"[^\w\u0900-\u097F]", "", rest)) < 3:
        return None
    if GRAMMAR.search(rest):
        # a grammatical form: keep just the terms ("कर्तरि, लट्लकारः, परस्मैपदम्, प्रथमपुरुषः, एकवचनम्"), so the
        # stem written at the start of the note doesn't give the answer away
        terms = ", ".join(dict.fromkeys(TERMS.findall(rest)))
        return [word, rest, terms if terms.count(",") >= 1 else ""]
    return [word, rest]


def chapter_data(rel):
    page = ROOT / rel / "index.html"
    if not page.exists():
        return []
    m = re.search(r'<main[^>]*id="content".*?</main>', page.read_text(encoding="utf-8"), re.S)
    shlokas, cur, open_, after_meaning = [], None, False, False
    for hr, tag, attrs, inner in BLOCK.findall(m.group(0) if m else ""):
        if hr:                                        # a shloka's section ends at the rule after it
            open_ = False
            continue
        if tag in ("ul", "ol"):
            # a list right after the Simple Meaning (Narayaneeyam 93.3-93.8) is part of the meaning
            if cur is not None and open_ and after_meaning:
                items = [text_of(i) for i in re.findall(r"<li[^>]*>(.*?)</li>", inner, re.S)]
                cur["m"] = " ".join([cur["m"]] + [i for i in items if i]).strip()
            continue
        after_meaning = False
        t = text_of(inner)
        if "text-align:center" in attrs and NUM.search(t) and DEVA.search(t):
            num = re.sub(r"\s", "", NUM.findall(t)[-1])
            lines = [l for l in t.split("\n") if l.strip()]
            cur = {"n": num, "t": "\n".join(lines), "m": "", "w": []}
            shlokas.append(cur)
            open_ = True
        elif cur is None or not open_ or not t:
            continue
        elif re.match(r"\s*Word[- ]by[- ]word", t, re.I):
            cur["w"] = word_pairs(inner)
        elif re.match(r"\s*Simple\s+Meaning", t, re.I):
            if not cur["m"]:
                cur["m"] = re.sub(r"^\s*Simple\s+Meaning\s*:?\s*", "", t, flags=re.I)
                after_meaning = True
        elif "text-align:center" not in attrs and re.search(r"font-size:0\.[5-9]\d*em", inner):
            # the owner's small-print dictionary notes ("... src. Kosha, Ashtadhyayi"); other small print
            # (Anvaya, literal meaning of the anvaya, remarks) is not used
            d = dict_note(t)
            if d:
                cur.setdefault("d", []).append(d)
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
    # Narayaneeyam word plays from the owner's checked doc (wordplays.py): shloka number -> [title, items, note]
    wp = ROOT / "quiz" / "wordplays.json"
    plays = {}
    for p in (json.loads(wp.read_text(encoding="utf-8")) if wp.exists() else []):
        plays.setdefault(p["n"], []).append([p["title"], p["items"], p["note"]])
    # Sundarakanda similes from the owner's checked doc (similes.py): shloka number -> [[subject, detail, image, quality]]
    sims = {}
    sp = ROOT / "similes.json"
    for e in (json.loads(sp.read_text(encoding="utf-8")) if sp.exists() else []):
        sims.setdefault(e["n"], []).extend([x["subject"], x["detail"], x["image"], x["quality"]] for x in e["similes"])
    OUT.mkdir(parents=True, exist_ok=True)
    for old in OUT.glob("*.json"):           # (quiz/wordplays.json sits one level up, so it is kept)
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
                if slug == "thestoryofhanuman" and work == "sundarakanda":
                    for s in v:
                        if s["n"] in sims:
                            s["sim"] = sims[s["n"]]
                if slug == "narayaneeyam":
                    for s in v:
                        if s["n"] in plays:
                            s["p"] = plays[s["n"]]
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
