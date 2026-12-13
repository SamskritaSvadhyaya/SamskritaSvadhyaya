"""Recorded English meanings for the chanting player ("♪ Chant + meaning").

For each chapter folder under audio/ that has chant recordings or recorded meanings, reads every shloka's
"Simple meaning" paragraph from the chapter page and records it with the free Kokoro voice
(Apache-2.0; owner's choice 2026-12-12: hf_alpha, an Indian woman's voice, reading English):
    audio/<chapter>/<clip>.en.mp3      one per shloka
    audio/<chapter>/meanings.json      {clip: the text recorded}  - chant.js plays a recording
                                        only while the page's meaning still matches this text
Only meanings that are new or changed are recorded again, so re-run it after a meaning is edited.

Usage (needs kokoro + soundfile, e.g. the scratch kvenv; runs on the laptop CPU, ~1 s per second
of speech):
    python meaning_audio.py [chapter-dir ...]       default: every audio/ folder with chants or meanings
    python meaning_audio.py --check                 only print how many need recording (sets the
                                                    GitHub output todo=N when run in a workflow)
A chapter can be recorded before its chants exist (give its folder, e.g. audio/bhagavad-geeta/ch-5):
then every shloka meaning on the page is recorded, as clip "<ch>.<n>" like the chants will be named.
The "Record meanings" GitHub workflow runs this after every website update, so edited meanings are
re-recorded automatically.
"""
import html, json, os, re, sys
from pathlib import Path

CHECK = '--check' in sys.argv        # only count what needs recording (no voice needed)
if not CHECK:
    import numpy as np
    import soundfile as sf

ROOT = Path(__file__).resolve().parent
VOICE, LANG, SPEED, SR = 'hf_alpha', 'a', 0.95, 24000

# Indian pronunciations for names the voice gets wrong (phonemes in Kokoro's notation)
LEX = {
    "Arjuna": "ˈɑɹʤʊnə", "Partha": "pˈɑɹtə", "Dhananjaya": "dʌnˈʌnʤəjə",
    "Brahman": "bɹˈʌmən", "Brahma": "bɹˈʌmə", "Kurukshetra": "kˌʊɹʊkʃˈAtɹə",
    "Kaunteya": "kˈWntAjə", "Bharata": "bˈʌɹətə", "Keshava": "kˈAʃəvə", "Madhava": "mˈɑdəvə",
    "dharma": "dˈʌɹmə", "Vedas": "vˈAdəz", "Sanjaya": "sˈʌnʤəjə", "Dhritarashtra": "dɹˌɪtəɹˈɑʃtɹə",
}


def clean(s):
    s = html.unescape(re.sub(r'<[^>]+>', '', s))
    s = re.sub(r'[​-‍]', '', s).replace('\xa0', ' ')
    return re.sub(r'\s+', ' ', s).strip()


def page_meanings(page):
    """{printed shloka number: simple meaning} from a chapter page (same rule as chant.js)."""
    s = page.read_text(encoding='utf-8')
    main = s[s.find('<main'):s.find('</main>')]
    out, cur = {}, None
    for m in re.finditer(r'<p([^>]*)>(.*?)</p>', main, re.S):
        attrs, inner = m.groups()
        if re.search(r'text-align:\s*center', attrs):
            n = re.findall(r'॥\s*(\d+(?:\.\d+)+)\s*॥', inner)
            cur = n[-1] if n else cur
            continue
        t = clean(inner)
        if cur and re.match(r'Simple meaning\s*:', t, re.I) and cur not in out:
            out[cur] = re.sub(r'^Simple meaning\s*:\s*', '', t, flags=re.I)
    return out


def speakable(t):
    t = re.sub(r'[‘’“”"]', '', t)
    t = re.sub(r'[ऀ-ॿ]+\s*-\s*', '', t)          # 'अ' - A  ->  A
    t = t.replace('…', ', ').replace('—', ', ').replace('–', ', ').replace(' - ', ', ')
    t = re.sub(r'\s*,\s*(,\s*)+', ', ', t); t = re.sub(r'^\s*,\s*', '', t)
    t = re.sub(r'[ऀ-ॿ]+', '', t)                 # any other Devanagari: not readable in English
    for w, ph in LEX.items():
        t = re.sub(rf'\b{w}\b', f'[{w}](/{ph}/)', t)
    return re.sub(r'\s+', ' ', t).strip()


def main():
    dirs = [Path(d).resolve() for d in sys.argv[1:] if d != '--check'] or sorted(
        {p.parent for p in (ROOT / 'audio').rglob('*.mp3')} | {p.parent for p in (ROOT / 'audio').rglob('meanings.json')})
    pipe, total = None, 0
    for d in dirs:
        page = ROOT / d.relative_to(ROOT / 'audio') / 'index.html'
        if not page.exists():
            print('no page for', d); continue
        chants = {p.name[:-4] for p in d.glob('*.mp3') if not p.name.endswith('.en.mp3')}
        want = page_meanings(page)
        if chants:                                           # chants recorded: only shlokas that have one
            want = {k: v for k, v in want.items() if k in chants}
        f = d / 'meanings.json'
        done = json.loads(f.read_text(encoding='utf-8')) if f.exists() else {}
        todo = [k for k in want if done.get(k) != want[k] or not (d / f'{k}.en.mp3').exists()]
        total += len(todo) + len(set(done) - set(want))
        if CHECK:
            if todo: print(f'{d.relative_to(ROOT).as_posix()}: {len(todo)} to record:', ' '.join(todo))
            continue
        d.mkdir(parents=True, exist_ok=True)
        for k in list(done):                                 # meaning removed from the page
            if k not in want:
                done.pop(k); (d / f'{k}.en.mp3').unlink(missing_ok=True)
                f.write_text(json.dumps(done, ensure_ascii=False, indent=0, sort_keys=True) + '\n', encoding='utf-8')
        print(f'{d.relative_to(ROOT).as_posix()}: {len(want)} meanings, {len(todo)} to record')
        for i, k in enumerate(sorted(todo, key=lambda x: [int(p) for p in x.split('.')]), 1):
            if pipe is None:
                from kokoro import KPipeline
                pipe = KPipeline(lang_code=LANG, repo_id='hexgrad/Kokoro-82M')
            parts = [a.numpy() for _, _, a in pipe(speakable(want[k]), voice=VOICE, speed=SPEED)]
            audio = np.concatenate(parts).astype('float32')
            sf.write(str(d / f'{k}.en.mp3'), audio, SR, format='MP3')
            done[k] = want[k]
            f.write_text(json.dumps(done, ensure_ascii=False, indent=0, sort_keys=True) + '\n', encoding='utf-8')
            print(f'  [{i}/{len(todo)}] {k} {len(audio)/SR:.1f}s', flush=True)
    if CHECK:
        print(total, 'meaning recording(s) to make or remove')
        if os.environ.get('GITHUB_OUTPUT'):
            with open(os.environ['GITHUB_OUTPUT'], 'a') as f:
                f.write(f'todo={total}\n')


if __name__ == '__main__':
    main()
