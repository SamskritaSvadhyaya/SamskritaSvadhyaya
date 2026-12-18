// Chanting player (site owner + study members only; script.js loads this module only for them).
// Plays the Vagdhenu chant recordings of a chapter (audio/<chapter path>/<clip>.mp3, listed in
// audio/manifest.json by build.py home) shloka by shloka, each followed (optionally) by its
// "Simple meaning" read aloud by the device's English voice (speechSynthesis).
// Clip ids: "<ch>.dhyana" / "<ch>.title" (opening prayer + title lines), "<ch>.<n>" (shloka,
// including its "... उवाच" line), "<ch>.end" (closing lines). <ch> may itself be dotted (Sundarakanda
// "5.1.dhyana", shloka "5.1.12"). A manifest entry is either a list of clips (mp3s in this site's
// audio/ folder) or {base, clips}: the mp3s live at base (the Hugging Face dataset) and only
// timings.json / meanings.json are here.

const SETTINGS_KEY = 'ss-chant';
const load = () => { try { return JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'); } catch { return {}; } };
const settings = Object.assign({ mode: 'both', repeat: 1, rate: 0.95, voice: '', chantRate: 1, rec: true }, load());
const save = () => { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch {} };

// Texts whose English meanings are read after each shloka (owner's choice 2026-12-16: only the Geeta;
// Narayaneeyam, Sundarakanda and the Bhagavatam are chanted in Sanskrit only).
const MEANING_TEXTS = ['bhagavad-geeta/'];

const centred = p => /text-align:\s*center/.test(p.getAttribute('style') || '');

function findElements(main, id) {
  const ps = [...main.querySelectorAll('p')];
  const cps = ps.filter(centred);
  const part = id.split('.').pop();
  // Opening prayers: Geeta कृष्णाय वासुदेवाय…, Narayaneeyam वसुदेवसुतं देवं…, Sundarakanda मनोजवं…
  if (part === 'dhyana') return { el: cps.find(p => /कृष्णाय\s*वासुदेवाय|वसुदेवसुतं|मनोजवं/.test(p.textContent)) };
  if (part === 'title') return { el: cps.find(p => /योगो\s*नाम\s*(अथ\s*)?\S*ध्यायः/.test(p.textContent) && !/तत्सदिति/.test(p.textContent)) };
  if (part === 'end') {
    // Closing lines (Geeta तत्सदिति…, Sundarakanda इत्यार्षे…), plus the "॥ सर्वं श्रीकृष्णार्पणमस्तु ॥" /
    // "जय श्री हनुमान्" line under it (chanted in the same clip). Narayaneeyam has only that last line.
    const done = /कृष्णार्पणमस्तु|जय\s*श्री\s*हनुमान्/;
    const el = cps.find(p => /तत्सदिति|इत्यार्षे/.test(p.textContent)) || [...cps].reverse().find(p => done.test(p.textContent));
    const extra = el && !done.test(el.textContent) ? cps.slice(cps.indexOf(el) + 1, cps.indexOf(el) + 4).find(p => done.test(p.textContent)) : null;
    return { el, extra };
  }
  // The shloka's printed number (॥5.1.12॥; a slip like ।5.43.25॥ also counts; 5.1.1 never matches 5.1.12).
  const re = new RegExp('(?<![\\d.])' + id.replace(/\./g, '\\.') + '\\s*[॥।]');
  const el = cps.find(p => re.test(p.textContent));
  if (!el) return {};
  // The shloka's "Simple meaning" paragraph: the next one before the following shloka.
  let meaning = null;
  for (let n = el.nextElementSibling; n; n = n.nextElementSibling) {
    if (n.tagName === 'P' && centred(n)) break;
    if (/^\s*Simple meaning\s*:/i.test(n.textContent)) { meaning = n; break; }
  }
  return { el, meaning };
}

const meaningText = p => (p?.textContent || '').replace(/^\s*Simple meaning\s*:\s*/i, '').replace(/\s+/g, ' ').trim();
// Speak in sentence-sized pieces: some browsers stop long utterances after ~15 seconds.
const sentences = t => (t.match(/[^.!?;]+[.!?;]*["'”’)]*\s*/g) || [t]).map(s => s.trim()).filter(Boolean);

export async function init({ base, path }) {
  const main = document.getElementById('content');
  if (!main || !('Audio' in window)) return;
  let manifest;
  try { manifest = await (await fetch(base + 'audio/manifest.json', { cache: 'no-cache' })).json(); } catch { return; }
  const entry = manifest[path];
  const clips = Array.isArray(entry) ? entry : entry?.clips;
  if (!clips || !clips.length) return;
  const mp3Base = Array.isArray(entry) ? base + 'audio/' + path : entry.base;   // where the mp3s are

  let timings = {};
  try { timings = await (await fetch(base + 'audio/' + path + 'timings.json', { cache: 'no-cache' })).json(); } catch {}
  // Recorded English meanings (meaning_audio.py): <clip>.en.mp3, used while the page's meaning
  // still matches the text that was recorded (meanings.json).
  let recorded = {};
  try { recorded = await (await fetch(base + 'audio/' + path + 'meanings.json', { cache: 'no-cache' })).json(); } catch {}
  const letters = t => (t || '').replace(/[^A-Za-z0-9]/g, '').toLowerCase();

  const items = clips.map(id => {
    const { el, meaning, extra } = findElements(main, id);
    const text = meaningText(meaning);
    const rec = recorded[id] && letters(recorded[id]) === letters(text) ? mp3Base + id + '.en.mp3' : null;
    const file = (!Array.isArray(entry) && entry.files && entry.files[id]) || id;   // renumbered shloka: its old recording
    return { id, src: mp3Base + file + '.mp3', el, extra, meaning, text, rec };
  });
  const labelOf = it => {
    const part = it.id.split('.').pop();
    return part === 'dhyana' ? 'Opening prayer' : part === 'title' ? 'Chapter title' : part === 'end' ? 'Closing' : 'Shloka ' + it.id;
  };

  const meaningsOn = MEANING_TEXTS.some(t => path.startsWith(t));
  const mode = () => meaningsOn ? settings.mode : 'chant';

  // ---- UI ----
  // Two start buttons: chant only, or chant with each shloka's meaning read in English.
  const fab = document.createElement('div');
  fab.className = 'chant-fab';
  fab.innerHTML = `
    <button type="button" data-mode="chant" title="Listen to the shlokas of this chapter chanted, one after another">♪ Chant</button>
    <button type="button" data-mode="both" title="Listen to each shloka chanted, followed by its meaning in English">♪ Chant + meaning</button>`;
  if (!meaningsOn) fab.querySelector('[data-mode="both"]').remove();
  document.body.append(fab);

  const bar = document.createElement('div');
  bar.className = 'chant-bar'; bar.hidden = true;
  bar.innerHTML = `
    <div class="cb-row">
      <button type="button" class="cb-prev" title="Previous shloka" aria-label="Previous">⏮</button>
      <button type="button" class="cb-play" title="Play / pause" aria-label="Play">▶</button>
      <button type="button" class="cb-next" title="Next shloka" aria-label="Next">⏭</button>
      <span class="cb-now" aria-live="polite"></span>
      <button type="button" class="cb-gear" title="Settings" aria-label="Settings" aria-expanded="false">⚙</button>
      <button type="button" class="cb-min" title="Minimise (chanting continues)" aria-label="Minimise">–</button>
      <button type="button" class="cb-close" title="Close the player" aria-label="Close">✕</button>
    </div>
    <div class="cb-settings" hidden>
      <label>Play <select class="cb-mode">
        <option value="both">chant + meaning</option><option value="chant">chant only</option></select></label>
      <label>Each shloka <select class="cb-repeat">
        <option value="1">once</option><option value="2">2 times</option><option value="3">3 times</option></select></label>
      <label>Meaning voice <select class="cb-voice"></select></label>
      <label>Chant speed <input class="cb-crate" type="range" min="0.7" max="1.3" step="0.05"> <span class="cb-crate-v"></span></label>
      <label>Meaning speed <input class="cb-rate" type="range" min="0.6" max="1.4" step="0.05"> <span class="cb-rate-v"></span></label>
      <span class="cb-credit">Chant: Vāgdhenu (Prof. Prathosh A P, IISc). Meanings: recorded with AI4Bharat's Indic Parler-TTS (voice “Mary”), or your device's voice.</span>
    </div>`;
  if (!meaningsOn) {                         // Sanskrit chant only: no meaning settings, plain credit
    ['.cb-mode', '.cb-voice', '.cb-rate'].forEach(c => { bar.querySelector(c).closest('label').hidden = true; });
    bar.querySelector('.cb-credit').textContent = 'Chant: Vāgdhenu (Prof. Prathosh A P, IISc).';
  }
  document.body.append(bar);
  // Minimised player: a small corner button with play/pause, the shloka number and "restore".
  const mini = document.createElement('div');
  mini.className = 'chant-mini'; mini.hidden = true;
  mini.innerHTML = `
    <button type="button" class="cm-play" aria-label="Play">▶</button>
    <span class="cm-now"></span>
    <button type="button" class="cm-restore" title="Show the player" aria-label="Show the player">▢</button>`;
  document.body.append(mini);
  // The page's "back to top" arrow sits in the same corner: lift it above whichever player part is showing.
  const lift = () => {
    const tops = [fab, bar, mini].filter(e => !e.hidden).map(e => e.getBoundingClientRect().top);
    const h = tops.length ? Math.max(0, window.innerHeight - Math.min(...tops)) : 0;
    document.documentElement.style.setProperty('--chant-lift', h + 'px');
  };
  if ('ResizeObserver' in window) { const ro = new ResizeObserver(lift); [fab, bar, mini].forEach(e => ro.observe(e)); }
  new MutationObserver(lift).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['hidden'] });
  window.addEventListener('resize', lift);
  lift();
  const $ = s => bar.querySelector(s);
  const playBtn = $('.cb-play'), nowEl = $('.cb-now'), sets = $('.cb-settings');
  $('.cb-mode').value = mode();
  $('.cb-repeat').value = String(settings.repeat);
  $('.cb-rate').value = settings.rate; $('.cb-rate-v').textContent = settings.rate + '×';
  $('.cb-crate').value = settings.chantRate; $('.cb-crate-v').textContent = settings.chantRate + '×';

  // Voices (they load asynchronously in Chrome).
  const synth = window.speechSynthesis;
  const hasRec = items.some(it => it.rec);
  let voices = [];
  const fillVoices = () => {
    if (!synth && !hasRec) return;
    voices = (synth ? synth.getVoices() : []).filter(v => /^en(-|_|$)/i.test(v.lang));
    // Prefer an Indian English voice (e.g. "Google English (India)", "Microsoft Heera/Ravi", "Rishi"),
    // and among those a natural-sounding one; the reader can choose another under ⚙.
    voices.sort((a, b) => (/en[-_]IN/i.test(b.lang) - /en[-_]IN/i.test(a.lang)) || (/natural|online|google|enhanced|premium/i.test(b.name) - /natural|online|google|enhanced|premium/i.test(a.name)));
    const sel = $('.cb-voice'); sel.innerHTML = '';
    if (hasRec) sel.add(new Option('Recorded Indian voice (all devices)', '__rec'));
    voices.forEach(v => sel.add(new Option(`${v.name}${/en[-_]IN/i.test(v.lang) ? ' (Indian English)' : ' (' + v.lang + ')'}`, v.name)));
    const pick = voices.find(v => v.name === settings.voice) || voices.find(v => /en[-_]IN/i.test(v.lang))
      || voices.find(v => /en[-_]GB/i.test(v.lang)) || voices[0];
    if (hasRec && settings.rec) sel.value = '__rec';
    else if (pick) sel.value = pick.name;
  };
  fillVoices();
  if (synth) synth.addEventListener?.('voiceschanged', fillVoices);
  if (meaningsOn && !synth && !hasRec) { $('.cb-mode').value = settings.mode = 'chant'; $('.cb-mode').disabled = true; }

  if (meaningsOn) $('.cb-mode').addEventListener('change', e => { settings.mode = e.target.value; save(); });
  $('.cb-repeat').addEventListener('change', e => { settings.repeat = +e.target.value; save(); });
  $('.cb-voice').addEventListener('change', e => {
    if (e.target.value === '__rec') settings.rec = true; else { settings.rec = false; settings.voice = e.target.value; }
    save();
  });
  $('.cb-rate').addEventListener('input', e => {
    settings.rate = +e.target.value; $('.cb-rate-v').textContent = settings.rate + '×'; save();
    // A spoken sentence can't change speed while it is being read: start the sentence again at the new speed.
    if (phase === 'meaning') audio.playbackRate = settings.rate;
    if (playing && !paused && phase === 'speech') { clearTimeout(rateTimer); rateTimer = setTimeout(() => { respeak = true; synth?.cancel(); }, 250); }
  });
  $('.cb-crate').addEventListener('input', e => {
    settings.chantRate = +e.target.value; $('.cb-crate-v').textContent = settings.chantRate + '×'; save();
    if (phase === 'audio') audio.playbackRate = settings.chantRate;      // takes effect at once, also mid-shloka
  });
  $('.cb-gear').addEventListener('click', () => { sets.hidden = !sets.hidden; $('.cb-gear').setAttribute('aria-expanded', String(!sets.hidden)); });

  // ---- Playback engine ----
  const audio = new Audio(); audio.preload = 'auto';
  let index = 0, playing = false, paused = false, run = 0, phase = '';
  let resumeWaiters = [], cancelers = new Set(), wake = null, respeak = false, rateTimer = 0;
  const waitIfPaused = () => paused ? new Promise(r => resumeWaiters.push(r)) : Promise.resolve();
  const cancelAll = () => { run++; audio.pause(); synth?.cancel(); cancelers.forEach(f => f()); cancelers.clear(); resumeWaiters.forEach(r => r()); resumeWaiters = []; };

  // kind 'audio' = chant recording, 'meaning' = recorded English meaning. Resolves false if it failed.
  const playAudio = (src, my, kind = 'audio') => new Promise(resolve => {
    let ok = true;
    const done = () => { cancelers.delete(done); audio.onended = audio.onerror = null; resolve(ok); };
    cancelers.add(done);
    audio.onended = done;
    audio.onerror = () => {
      ok = false;
      if (kind === 'meaning') return done();
      nowEl.textContent = labelOf(items[index]) + ' (recording not found)'; setTimeout(done, 800);
    };
    audio.src = src; phase = kind;
    audio.preservesPitch = audio.mozPreservesPitch = audio.webkitPreservesPitch = true;   // slower/faster, same pitch
    audio.defaultPlaybackRate = audio.playbackRate = kind === 'meaning' ? settings.rate : settings.chantRate;
    audio.play().catch(() => { if (my === run) setPaused(true); });
  });

  // iPhone / iPad (WebKit) only lets a page speak if speech was first started directly by a tap;
  // the meanings start later (after a recording ends), so say an empty, silent sentence on each tap.
  const unlockSpeech = () => {
    if (!synth) return;
    try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; u.rate = 1; synth.speak(u); } catch {}
    if (!voices.length) fillVoices();
  };
  let speechFails = 0;
  const speakOne = (text, plain = false) => new Promise(resolve => {
    if (!voices.length) fillVoices();      // iOS fills its voice list late (and may not fire voiceschanged)
    const u = new SpeechSynthesisUtterance(text);
    const v = plain ? null : (voices.find(x => x.name === settings.voice) || voices.find(x => x.name === $('.cb-voice').value));
    if (v) { u.voice = v; u.lang = v.lang; } else u.lang = plain ? 'en-US' : 'en-IN';
    u.rate = settings.rate;
    let ok = false, finished = false, started = false;
    // Safety net: some devices never fire onend (no voice, stuck engine) -> move on anyway.
    const guard = setTimeout(() => { ok = started; done(started ? '' : 'no-start'); }, 4000 + text.length * 110 / settings.rate);
    const startGuard = setTimeout(() => { if (!started && !paused) done('did not start'); }, 4000);
    const done = (err = '') => {
      if (finished) return; finished = true; clearTimeout(guard); clearTimeout(startGuard); cancelers.delete(done);
      if (err && err !== 'interrupted' && err !== 'canceled' && !paused && !respeak) {
        speechFails++;
        nowEl.textContent = 'Meaning voice problem: ' + err + (plain ? '' : ' (trying the default voice)');
        if (!plain) { speakOne(text, true).then(resolve); return; }
      }
      resolve(ok);
    };
    u.onstart = () => { started = true; };
    u.onend = () => { ok = true; done(); };
    u.onerror = e => done(e?.error || 'error');
    cancelers.add(done);
    try { synth.resume(); } catch {}          // iOS/Android can leave speech stuck in "paused"
    synth.speak(u);
  });

  const speak = async (text, my) => {
    phase = 'speech';
    const parts = sentences(text);
    for (let k = 0; k < parts.length && my === run; ) {
      await waitIfPaused(); if (my !== run) return;
      const ok = await speakOne(parts[k]);
      if (my !== run) return;
      if (respeak) { respeak = false; continue; }   // speed changed -> read this sentence again
      if (ok || !paused) k++;          // interrupted by pause -> say this sentence again on resume
    }
  };

  const pauseFor = (ms, my) => new Promise(r => { const t = setTimeout(done, ms); function done() { clearTimeout(t); cancelers.delete(done); r(); } cancelers.add(done); });

  // Faint moving underline under the word being chanted. Word times come from
  // audio/<chapter>/timings.json (chant_timings.py: line starts/ends from the pauses in the
  // recording, syllable lengths inside a line), matched to the words of the shloka on the page.
  const norm = w => w.replace(/[^\u0900-\u0963\u0971-\u097F]/g, '');
  const wordSpans = el => {
    if (el._cw) return el._cw;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
      acceptNode: n => n.parentElement.closest('button, .chant-from') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
    const nodes = []; while (walker.nextNode()) nodes.push(walker.currentNode);
    const spans = [];
    nodes.forEach(n => {
      if (!norm(n.textContent)) return;
      const frag = document.createDocumentFragment();
      n.textContent.split(/(\s+)/).forEach(tok => {
        if (norm(tok)) { const sp = document.createElement('span'); sp.className = 'cw'; sp.textContent = tok; frag.append(sp); spans.push(sp); }
        else if (tok) frag.append(tok);
      });
      n.replaceWith(frag);
    });
    return (el._cw = spans);
  };
  const timeWords = it => {
    if (it.words !== undefined) return it.words;
    const t = timings[it.id];
    if (!t || !it.el) return (it.words = null);
    const spans = [...wordSpans(it.el), ...(it.extra ? wordSpans(it.extra) : [])], words = [];
    let j = 0;
    spans.forEach(sp => {
      const w = norm(sp.textContent);
      for (let k = j; k < Math.min(t.length, j + 5); k++)
        if (norm(t[k][0]) === w) { words.push({ sp, start: t[k][1], end: t[k][2] }); j = k + 1; break; }
    });
    return (it.words = words.length ? words : null);
  };
  let raf = 0, curWord = null, curItem = null;
  const setWord = sp => { if (curWord === sp) return; curWord?.classList.remove('chant-word'); curWord = sp; sp?.classList.add('chant-word'); };
  const tick = () => {
    const words = curItem && phase === 'audio' && !audio.paused ? curItem.words : null;
    if (words) {
      const t = audio.currentTime;
      let w = null;
      for (const x of words) { if (x.start <= t + 0.05) w = x; else break; }
      setWord(w && t < w.end + 0.4 ? w.sp : null);
    } else if (phase !== 'audio' || audio.ended) setWord(null);
    raf = requestAnimationFrame(tick);
  };
  const highlight = (it, scroll = true) => {
    main.querySelectorAll('.chant-now, .chant-reading').forEach(e => e.classList.remove('chant-now', 'chant-reading'));
    setWord(null); curItem = it; timeWords(it); syncFromBtns();
    if (it.el) { it.el.classList.add('chant-now'); it.extra?.classList.add('chant-now'); if (scroll) it.el.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
    nowEl.textContent = `${labelOf(it)}  ·  ${index + 1} of ${items.length}`;
    if ('mediaSession' in navigator) {
      try { navigator.mediaSession.metadata = new MediaMetadata({ title: labelOf(it), artist: 'Samskrita Svadhyaya', album: document.title }); } catch {}
    }
  };

  async function runFrom(i) {
    cancelAll(); const my = run;
    index = Math.max(0, Math.min(i, items.length - 1));
    setPlaying(true);
    while (my === run && index < items.length) {
      const it = items[index]; highlight(it);
      for (let r = 0; r < settings.repeat && my === run; r++) {
        await waitIfPaused(); if (my !== run) return;
        await playAudio(it.src, my);
        if (my !== run) return;
        if (r + 1 < settings.repeat) await pauseFor(500, my);
      }
      if (my !== run) return;
      const useRec = it.rec && (settings.rec || !synth);
      if (mode() === 'both' && it.text && (synth || useRec)) {
        await pauseFor(350, my); if (my !== run) return;
        it.meaning?.classList.add('chant-reading');
        let played = false;
        if (useRec) { await waitIfPaused(); if (my !== run) return; played = await playAudio(it.rec, my, 'meaning'); }
        if (my !== run) return;
        if (!played && synth) await speak(it.text, my);
        it.meaning?.classList.remove('chant-reading');
      }
      if (my !== run) return;
      await pauseFor(700, my); await waitIfPaused();
      if (my !== run) return;
      index++;
    }
    if (my === run) { setPlaying(false); index = 0; nowEl.textContent = 'Finished the chapter'; }
  }

  async function keepAwake(on) {
    try {
      if (on && !wake && navigator.wakeLock) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); }
      if (!on && wake) { await wake.release(); wake = null; }
    } catch {}
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && playing && !paused) keepAwake(true); });

  function setPlaying(on) { playing = on; paused = false; playBtn.textContent = on ? '⏸' : '▶'; playBtn.setAttribute('aria-label', on ? 'Pause' : 'Play'); keepAwake(on); syncFromBtns(); }
  function setPaused(on) {
    if (!playing) return;
    paused = on;
    playBtn.textContent = on ? '▶' : '⏸'; playBtn.setAttribute('aria-label', on ? 'Play' : 'Pause'); syncFromBtns();
    if (on) { audio.pause(); synth?.cancel(); keepAwake(false); }
    else {
      if ((phase === 'audio' || phase === 'meaning') && audio.src && !audio.ended) audio.play().catch(() => {});
      resumeWaiters.forEach(r => r()); resumeWaiters = []; keepAwake(true);
    }
  }
  const toggle = () => { if (!playing) runFrom(index); else setPaused(!paused); };
  const stop = () => { cancelAll(); setPlaying(false); setWord(null); curItem = null; main.querySelectorAll('.chant-now, .chant-reading').forEach(e => e.classList.remove('chant-now', 'chant-reading')); };

  playBtn.addEventListener('click', () => { toggle(); unlockSpeech(); });
  $('.cb-next').addEventListener('click', () => { runFrom(index + 1); unlockSpeech(); });
  $('.cb-prev').addEventListener('click', () => { runFrom(index - 1); unlockSpeech(); });
  if ('mediaSession' in navigator) {
    try {
      navigator.mediaSession.setActionHandler('play', () => playing ? setPaused(false) : runFrom(index));
      navigator.mediaSession.setActionHandler('pause', () => setPaused(true));
      navigator.mediaSession.setActionHandler('nexttrack', () => runFrom(index + 1));
      navigator.mediaSession.setActionHandler('previoustrack', () => runFrom(index - 1));
    } catch {}
  }

  // "▶" buttons on each shloka (while the player is open): start from that shloka; on the shloka
  // being chanted it shows ⏸ and pauses / resumes.
  const fromBtns = [];
  const syncMini = () => {
    const on = playing && !paused;
    mini.querySelector('.cm-play').textContent = on ? '⏸' : '▶';
    mini.querySelector('.cm-play').setAttribute('aria-label', on ? 'Pause' : 'Play');
    const it = items[index]; const part = it ? it.id.split('.').slice(1).join('.') : '';
    mini.querySelector('.cm-now').textContent = !playing ? '♪' : /^\d/.test(part) ? it.id : part === 'dhyana' ? 'Prayer' : part === 'title' ? 'Title' : 'Closing';
  };
  const syncFromBtns = () => syncMini() || fromBtns.forEach(b => {
    const on = playing && !paused && index === b._i;
    b.textContent = on ? '⏸' : '▶'; b.title = on ? 'Pause' : (playing && paused && index === b._i ? 'Resume' : 'Chant from here');
  });
  const addFromButtons = () => items.forEach((it, i) => {
    if (!it.el) return;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'chant-from'; b.textContent = '▶'; b.title = 'Chant from here';
    b._i = i;
    // The shloka playing now: pause / resume. Any other shloka: chant from there.
    b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); if (playing && index === i) setPaused(!paused); else runFrom(i); unlockSpeech(); });
    it.el.append(b); fromBtns.push(b);
  });

  const open = () => {
    bar.hidden = false; fab.hidden = true; document.body.classList.add('chant-open');
    if (!fromBtns.length) addFromButtons();
    if (!raf) raf = requestAnimationFrame(tick);
    nowEl.textContent = `${items.length} recordings · press ▶ or a ▶ beside any shloka`;
  };
  const close = () => {
    stop(); bar.hidden = true; mini.hidden = true; fab.hidden = false; document.body.classList.remove('chant-open');
    fromBtns.splice(0).forEach(b => b.remove());
    cancelAnimationFrame(raf); raf = 0;
  };
  const minimise = () => { bar.hidden = true; sets.hidden = true; $('.cb-gear').setAttribute('aria-expanded', 'false'); mini.hidden = false; document.body.classList.remove('chant-open'); syncMini(); };
  const restore = () => { mini.hidden = true; bar.hidden = false; document.body.classList.add('chant-open'); };
  $('.cb-min').addEventListener('click', minimise);
  mini.querySelector('.cm-restore').addEventListener('click', restore);
  mini.querySelector('.cm-play').addEventListener('click', () => { toggle(); unlockSpeech(); });
  fab.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
    if (meaningsOn) { settings.mode = synth || hasRec ? b.dataset.mode : 'chant'; $('.cb-mode').value = settings.mode; save(); }
    open(); runFrom(0); unlockSpeech();
  }));
  $('.cb-close').addEventListener('click', close);
}
