"""Recorded English meanings for the chanting player ("♪ Chant + meaning").

For each chapter folder under audio/ that has chant recordings (or a remote.json, or recorded meanings),
reads every shloka's "Simple meaning" paragraph from the chapter page and records it in the voice
"Mary" of AI4Bharat's Indic Parler-TTS (Indian English; owner's choice 2026-12-15, replacing Kokoro):
    <clip>.en.mp3            one per shloka
    meanings.json            {clip: the text recorded} - chant.js plays a recording only while the
                             page's meaning still matches this text
    voice.txt                "parler-mary-2" (a folder recorded in an older voice is re-recorded)
Chapters with mp3s in this site (Bhagavad Geeta) keep the .en.mp3 in audio/<chapter>/. Chapters whose
audio is on Hugging Face (audio/<chapter>/remote.json: Narayaneeyam, Sundarakanda) get the new .en.mp3
uploaded to the dataset (needs HF_TOKEN); only meanings.json is kept here.
Only meanings that are new or changed are recorded, so re-run it after a meaning is edited. The big
first recordings were made on an AMD GPU with Documents/Chanting/Chanting_AMD_HuggingFace.ipynb.

Usage (needs parler-tts + transformers 4.46.1 + soundfile; the model is gated: HF_TOKEN of an account
that accepted its terms; on a CPU it takes about a minute a meaning):
    python meaning_audio.py [chapter-dir ...]       default: every audio/ chapter folder
    python meaning_audio.py --check                 only print how many need recording (sets the
                                                    GitHub output todo=N when run in a workflow)
The "Record meanings" GitHub workflow runs this after every website update.
"""
import html, json, os, re, sys
from pathlib import Path

CHECK = '--check' in sys.argv        # only count what needs recording (no voice needed)
ROOT = Path(__file__).resolve().parent
VOICE_TAG = 'parler-mary-2'
MODEL = 'ai4bharat/indic-parler-tts'
DESC = ("Mary speaks slowly and clearly in Indian English, pronouncing every word distinctly, with a warm, "
        "calm voice. The recording is very clear with no background noise.")
HF_REPO = 'SamskritaSvadhyaya/chanting'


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
            n = re.findall(r'[॥।]\s*(\d+(?:\.\d+)+)\s*॥', clean(inner))   # clean: a number may be split by tags
            cur = n[-1] if n else cur
            continue
        t = clean(inner)
        if cur and re.match(r'Simple meaning\s*:', t, re.I) and cur not in out:
            out[cur] = re.sub(r'^Simple meaning\s*:\s*', '', t, flags=re.I)
    return out


def plain(t):
    """The page's meaning as Mary reads it: Devanagari words left out, quotes/dashes made gentle
    (same as the AMD notebook)."""
    t = re.sub(r'[ऀ-ॿ]+\s*-\s*', '', t); t = re.sub(r'[ऀ-ॿ]+', '', t)
    t = re.sub(r'[‘’“”"]', '', t).replace('—', ', ').replace('–', ', ').replace('…', ', ')
    return re.sub(r'\s*,\s*(,\s*)+', ', ', re.sub(r'\s+', ' ', t)).strip(' ,')


def pieces(t, mx=120):
    """Short phrases (Parler drops syllables in long ones)."""
    out = []
    for s in re.split(r'(?<=[.;?!:])\s+', t):
        s = s.strip()
        while len(s) > mx:
            cuts = [k for k in range(len(s)) if s[k] == ',' and 35 < k < mx]
            k = cuts[-1] if cuts else (s.rfind(' ', 0, mx) if s.rfind(' ', 0, mx) > 35 else mx)
            out.append(s[:k + 1].strip()); s = s[k + 1:].strip()
        if s: out.append(s)
    return out


class Voice:
    def __init__(self):
        import torch
        from parler_tts import ParlerTTSForConditionalGeneration
        from transformers import AutoTokenizer
        self.torch = torch
        self.dev = 'cuda' if torch.cuda.is_available() else 'cpu'
        self.m = ParlerTTSForConditionalGeneration.from_pretrained(MODEL).to(self.dev)
        self.tok = AutoTokenizer.from_pretrained(MODEL)
        dtok = AutoTokenizer.from_pretrained(self.m.config.text_encoder._name_or_path)
        self.d = dtok(DESC, return_tensors='pt').to(self.dev)
        self.sr = self.m.config.sampling_rate

    def say(self, text):
        import numpy as np
        out = []
        for k, s in enumerate(pieces(plain(text))):
            self.torch.manual_seed(1000 + k)
            p = self.tok(s, return_tensors='pt').to(self.dev)
            with self.torch.no_grad():
                a = self.m.generate(input_ids=self.d.input_ids, attention_mask=self.d.attention_mask,
                                    prompt_input_ids=p.input_ids, prompt_attention_mask=p.attention_mask)
            out += [a.cpu().numpy().squeeze().astype('float32'), np.zeros(int(0.3 * self.sr), dtype='float32')]
        return np.concatenate(out[:-1])


# Texts that get recorded meanings (same list as chant.js MEANING_TEXTS; owner's choice 2026-12-16: only the
# Geeta - Narayaneeyam, Sundarakanda and the Bhagavatam are chanted in Sanskrit only).
MEANING_TEXTS = ['bhagavad-geeta']


def chapter_dirs():
    a = ROOT / 'audio'
    found = ({p.parent for p in a.rglob('*.mp3')} | {p.parent for p in a.rglob('remote.json')}
             | {p.parent for p in a.rglob('meanings.json')})
    return sorted(d for d in found if d.relative_to(a).parts[0] in MEANING_TEXTS)


def main():
    import time
    budget = float(os.environ.get('MAX_MINUTES', '0')) * 60    # stop cleanly after this long (0 = no limit)
    t0 = time.time()
    dirs = [Path(d).resolve() for d in sys.argv[1:] if d != '--check'] or chapter_dirs()
    voice, total, api = None, 0, None
    for d in dirs:
        page = ROOT / d.relative_to(ROOT / 'audio') / 'index.html'
        if not page.exists():
            print('no page for', d); continue
        remote = d / 'remote.json'
        rem = json.loads(remote.read_text(encoding='utf-8')) if remote.exists() else None
        chants = set(rem['clips']) if rem else {p.name[:-4] for p in d.glob('*.mp3') if not p.name.endswith('.en.mp3')}
        want = page_meanings(page)
        if chants:                                           # chants recorded: only shlokas that have one
            want = {k: v for k, v in want.items() if k in chants}
        f = d / 'meanings.json'
        vt = d / 'voice.txt'
        same_voice = vt.exists() and vt.read_text(encoding='utf-8').strip() == VOICE_TAG
        done = json.loads(f.read_text(encoding='utf-8')) if f.exists() and same_voice else {}
        have = (lambda k: True) if rem else (lambda k: (d / f'{k}.en.mp3').exists())
        todo = [k for k in want if done.get(k) != want[k] or not have(k)]
        gone = [k for k in done if k not in want]
        total += len(todo) + len(gone)
        if CHECK:
            if todo or gone: print(f'{d.relative_to(ROOT).as_posix()}: {len(todo)} to record:', ' '.join(todo))
            continue
        d.mkdir(parents=True, exist_ok=True)
        if not same_voice:
            vt.write_text(VOICE_TAG, encoding='utf-8')
        for k in gone:                                       # meaning removed from the page
            done.pop(k)
            if not rem: (d / f'{k}.en.mp3').unlink(missing_ok=True)
        f.write_text(json.dumps(done, ensure_ascii=False, indent=0, sort_keys=True) + '\n', encoding='utf-8')
        print(f'{d.relative_to(ROOT).as_posix()}: {len(want)} meanings, {len(todo)} to record')
        for i, k in enumerate(sorted(todo, key=lambda x: [int(p) for p in x.split('.')]), 1):
            if budget and time.time() - t0 > budget:
                print('Time is up for this run; the rest is recorded in the next one.')
                return
            import soundfile as sf
            if voice is None: voice = Voice()
            audio = voice.say(want[k])
            out = d / f'{k}.en.mp3'
            sf.write(str(out), audio, voice.sr, format='MP3')
            if rem:                                          # audio lives on Hugging Face
                from huggingface_hub import HfApi
                api = api or HfApi(token=os.environ['HF_TOKEN'])
                api.upload_file(path_or_fileobj=str(out), repo_id=HF_REPO, repo_type='dataset',
                                path_in_repo=f'{d.relative_to(ROOT / "audio").as_posix()}/{k}.en.mp3',
                                commit_message=f'Meaning re-recorded: {k}')
                out.unlink()
            done[k] = want[k]
            f.write_text(json.dumps(done, ensure_ascii=False, indent=0, sort_keys=True) + '\n', encoding='utf-8')
            print(f'  [{i}/{len(todo)}] {k} {len(audio)/voice.sr:.1f}s', flush=True)
    if CHECK:
        print(total, 'meaning recording(s) to make or remove')
        if os.environ.get('GITHUB_OUTPUT'):
            with open(os.environ['GITHUB_OUTPUT'], 'a') as fo:
                fo.write(f'todo={total}\n')


if __name__ == '__main__':
    main()
