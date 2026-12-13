"""Word timings for the chanting player's moving underline (chant.js).

For every recording in audio/<chapter>/ it writes audio/<chapter>/timings.json:
    {"<clip id>": [[word, start_seconds, end_seconds], ...], ...}

How: the Vagdhenu chants pause (~0.6 s) at the end of each line, so the pauses give each line's
start and end exactly; inside a line the time is shared out by syllable length (long syllable = 2,
short = 1, as in metre). chant.js matches the words to the shloka on the page.

Usage (needs numpy + soundfile with MP3 support, e.g. the scratch kvenv):
    python chant_timings.py <chant-text.json> [chapter-dir ...]
<chant-text.json> = the shloka list the Colab notebook chanted from (owner's copy:
Documents/Chanting/geeta_chant_text.json; items {id, text, padas?}). Default chapter dirs: every
folder under audio/ with mp3s. Existing entries are kept unless the mp3 is newer than timings.json.
"""
import json, re, sys
from pathlib import Path

import numpy as np
import soundfile as sf

ROOT = Path(__file__).resolve().parent
FRAME = 0.02            # seconds per energy frame
LINE_GAP = 0.3          # a pause at least this long can end a line

CONS = set(chr(c) for c in range(0x0915, 0x093A)) | set(chr(c) for c in range(0x0958, 0x0960))
VIRAMA, ANUSVARA, VISARGA, CHANDRA = '्', 'ं', 'ः', 'ँ'
LONG_VOWELS = set('आईऊॠएऐओऔ') | set('ाीूॄेैोौ')
SHORT_VOWELS = set('अइउऋऌ') | set('िुृॢ')
ZW = re.compile('[​-‍﻿]')


def norm(w):
    """Letters only (no dandas, digits, punctuation), for matching words to the page."""
    return ''.join(c for c in ZW.sub('', w) if 'ऀ' <= c <= 'ॣ' or 'ॱ' <= c <= 'ॿ' or c == 'ॐ')


def syllables(word):
    """Syllable weights of one word: 2 = long (guru), 1 = short (laghu). Position-length from a
    following conjunct is added by `line_words` across words."""
    out = []
    i, s = 0, ZW.sub('', word)
    n = len(s)
    while i < n:
        c = s[i]
        if c == 'ॐ':
            out.append(2); i += 1; continue
        if c in LONG_VOWELS or c in SHORT_VOWELS:   # independent vowel
            w = 2 if c in LONG_VOWELS else 1; i += 1
        elif c in CONS:
            i += 1; cluster = 1
            while i + 1 < n and s[i] == VIRAMA and s[i + 1] in CONS:
                i += 2; cluster += 1
            if cluster > 1 and out: out[-1] = 2       # short vowel before a conjunct is long
            if i < n and s[i] == VIRAMA:            # final dead consonant: belongs to previous syllable
                i += 1
                if out: out[-1] = 2
                continue
            if i < n and s[i] in LONG_VOWELS: w = 2; i += 1
            elif i < n and s[i] in SHORT_VOWELS: w = 1; i += 1
            else: w = 1                             # inherent a
        else:
            i += 1; continue
        while i < n and s[i] in (ANUSVARA, VISARGA, CHANDRA):
            w = 2; i += 1
        out.append(w)
    return out


def starts_with_conjunct(word):
    s = ZW.sub('', word)
    return len(s) >= 3 and s[0] in CONS and s[1] == VIRAMA and s[2] in CONS


def line_words(line):
    """[(word, [syllable weights])] for one line, with position-length from following conjuncts."""
    words = [w for w in line.split() if norm(w)]
    res = []
    for w in words:
        res.append([w, syllables(w) or [1]])
    for k, (w, syl) in enumerate(res):        # ... also before a conjunct starting the next word
        if k + 1 < len(res) and starts_with_conjunct(res[k + 1][0]):
            syl[-1] = 2
    return res


def speech_segments(path):
    a, sr = sf.read(str(path), dtype='float32', always_2d=True)
    a = a.mean(axis=1)
    fr = int(sr * FRAME)
    e = np.sqrt(np.mean(a[: len(a) // fr * fr].reshape(-1, fr) ** 2, axis=1))
    quiet = e < 0.04 * e.max()
    voiced = np.where(~quiet)[0]
    if not len(voiced):
        return len(a) / sr, []
    first, last = voiced[0], voiced[-1] + 1
    gaps, k = [], first
    while k < last:
        if quiet[k]:
            j = k
            while j < last and quiet[j]: j += 1
            if (j - k) * FRAME >= LINE_GAP: gaps.append((k * FRAME, j * FRAME))
            k = j
        else:
            k += 1
    return len(a) / sr, (first * FRAME, last * FRAME, gaps)


def split_lines(item):
    if item.get('padas'):
        return item['padas']
    return [l for l in item['text'].split('\n') if norm(l)]


def timings(item, path):
    lines = [line_words(l) for l in split_lines(item)]
    lines = [l for l in lines if l]
    dur, seg = speech_segments(path)
    if not seg or not lines:
        return []
    start, end, gaps = seg
    weights = [sum(sum(s) for _, s in l) for l in lines]
    n = len(lines)
    # choose the n-1 longest pauses as line ends (fewer if there aren't enough)
    chosen = sorted(sorted(gaps, key=lambda g: g[0] - g[1])[: n - 1])
    bounds = [start] + [x for g in chosen for x in g] + [end]
    segs = [(bounds[2 * i], bounds[2 * i + 1]) for i in range(len(chosen) + 1)]
    # assign lines to segments: consecutive groups whose weight share best matches the time share (DP)
    m = len(segs)
    if m == n:
        groups = [[i] for i in range(n)]
    else:
        seg_d = [b - a for a, b in segs]; tot_d = sum(seg_d); tot_w = sum(weights)
        cw = np.cumsum([0] + weights) / tot_w; cd = np.cumsum([0] + seg_d) / tot_d
        INF = 1e9
        best = [[INF] * (n + 1) for _ in range(m + 1)]; back = [[0] * (n + 1) for _ in range(m + 1)]
        best[0][0] = 0
        for s in range(1, m + 1):
            for l in range(1, n + 1):
                for p in range(s - 1, l):
                    if best[s - 1][p] < INF:
                        c = best[s - 1][p] + abs(cw[l] - cd[s])
                        if c < best[s][l]: best[s][l], back[s][l] = c, p
        groups, l = [], n
        for s in range(m, 0, -1):
            p = back[s][l]; groups.append(list(range(p, l))); l = p
        groups.reverse()
    out = []
    for (a, b), g in zip(segs, groups):
        syl = [(w, s) for li in g for w, s in lines[li]]
        tot = sum(sum(s) for _, s in syl) or 1
        t = a
        for w, s in syl:
            d = (b - a) * sum(s) / tot
            out.append([w, round(t, 2), round(t + d, 2)])
            t += d
    return out


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    items = {x['id']: x for x in json.load(open(sys.argv[1], encoding='utf-8'))}
    dirs = [Path(d).resolve() for d in sys.argv[2:]] or sorted({p.parent for p in (ROOT / 'audio').rglob('*.mp3')})
    for d in dirs:
        f = d / 'timings.json'
        old = json.loads(f.read_text(encoding='utf-8')) if f.exists() else {}
        new = {}
        for mp3 in sorted(m for m in d.glob('*.mp3') if not m.name.endswith('.en.mp3')):
            cid = mp3.stem
            if cid in old and f.exists() and mp3.stat().st_mtime <= f.stat().st_mtime:
                new[cid] = old[cid]; continue
            if cid not in items:
                print(f'  {mp3.relative_to(ROOT)}: no text for {cid}, skipped'); continue
            new[cid] = timings(items[cid], mp3)
        text = json.dumps(new, ensure_ascii=False, separators=(',', ':'), sort_keys=True) + '\n'
        if not f.exists() or f.read_text(encoding='utf-8') != text:
            f.write_text(text, encoding='utf-8')
            print(f'Wrote {f.relative_to(ROOT).as_posix()} ({len(new)} recordings)')


if __name__ == '__main__':
    main()
