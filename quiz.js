// Quiz (owner + study members for now): questions made in the browser from quiz/data/*.json,
// which quiz.py builds from the published pages. Loaded by script.js on the quiz/ page only.
// The reader picks only the text; questions then come one after another from the whole text,
// the meaning of the shloka, of a word in it, or of a word from the owner's Ashtadhyayi notes, until they end the quiz (owner's choice 2026-12-16;
// "which chapter is this from?" questions were removed at her request).
const ASK = { meaning: 'Which is the meaning of this shloka?' };
const STORE = 'ss-quiz';

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pick = a => a[Math.floor(Math.random() * a.length)];
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const norm = s => s.toLowerCase().replace(/[^a-z0-9\u0900-\u097F ]/g, '').replace(/\s+/g, ' ').trim();
const load = () => { try { return JSON.parse(localStorage.getItem(STORE) || '{}'); } catch { return {}; } };
const save = o => { try { localStorage.setItem(STORE, JSON.stringify(Object.assign(load(), o))); } catch {} };

export function init({ base }) {
  const app = document.getElementById('quiz-app');
  const index = JSON.parse(document.getElementById('quiz-index')?.textContent || '[]');
  if (!app || !index.length) return;
  const dataDir = base + 'quiz/data/';
  const cache = {};
  const getPart = part => cache[part.f] || (cache[part.f] =
    fetch(dataDir + part.f + '?v=' + (part.h || '')).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }));

  // ---------- Choose a text ----------
  function start(msg) {
    app.innerHTML = `
      <div class="quiz-setup">
        ${msg ? `<p class="quiz-msg">${esc(msg)}</p>` : ''}
        <h2 class="quiz-ask">Choose a text</h2>
        <div class="quiz-texts">${index.map(t => `
          <button type="button" class="quiz-text" data-k="${t.k}">
            <span class="quiz-text-t">${esc(t.t)}</span>
            ${t.parts.length > 1 ? `<span class="quiz-text-p">${esc(t.parts.map(p => p.name).join(' · '))}</span>` : ''}
          </button>`).join('')}
        </div>
        <p class="quiz-note">Questions come one after another from the whole text: the meaning of a shloka,
          or of a word in it (and which word carries a given meaning), questions from your Ashtadhyayi notes and, for the Narayaneeyam, the poet's word plays and, for the Sundarakanda, Valmiki's similes.
          Stop whenever you like.</p>
        ${recent()}
      </div>`;
    app.querySelectorAll('.quiz-text').forEach(b => b.onclick = () => begin(index.find(t => t.k === b.dataset.k), b));
  }

  function recent() {
    const r = (load().recent || []).slice(0, 5);
    if (!r.length) return '';
    return `<div class="quiz-recent"><h3>Recent scores</h3><ul>${r.map(x =>
      `<li><strong>${x.score} of ${x.total}</strong> · ${esc(x.label)} <span class="quiz-date">${esc(x.date)}</span></li>`).join('')}</ul></div>`;
  }

  async function begin(text, btn) {
    btn.disabled = true;
    btn.querySelector('.quiz-text-t').textContent = 'Loading…';
    try {
      const parts = await Promise.all(text.parts.map(getPart));
      const multi = parts.length > 1;
      // every shloka of the text, with its chapter and the part it belongs to
      const items = [];
      parts.forEach((g, pi) => g.chapters.forEach(c => {
        c.label = (multi ? g.name + ' · ' : '') + c.l + (c.s ? ' — ' + c.s : '');
        c.part = pi;
        c.v.forEach(v => items.push({ c, v }));
      }));
      // the owner's Ashtadhyayi notes: [word, note] or, for a grammar note, [word, note, its grammatical terms]
      const notes = [];
      items.forEach(it => (it.v.d || []).forEach(d => {
        if (d.length < 3) notes.push({ it, word: d[0], note: d[1], gram: false });
        else if (d[2]) notes.push({ it, word: d[0], note: d[2], gram: true });   // asked as the terms only
      }));
      // Narayaneeyam word plays (the owner's checked doc): [title, [[word, meaning here, other meaning]], note]
      const plays = [];
      items.forEach(it => (it.v.p || []).forEach(p => plays.push({ it, title: p[0], rows: p[1], note: p[2] })));
      notes.plays = plays;
      // Sundarakanda similes (the owner's checked doc): [subject, detail, what it is compared to, shared quality]
      notes.sims = items.filter(it => it.v.sim && it.v.sim.length).map(it => ({ it, rows: it.v.sim }));
      run(text, parts, items, notes);
    } catch { start('The quiz could not load. Please check the connection and try again.'); }
  }

  // ---------- Questions ----------
  const link = it => ({ href: base + it.c.p + '#shloka-' + it.v.n, text: `${it.c.label.split(' — ')[0]}, shloka ${it.v.n}` });

  function qWord(it, items) {
    const pairs = it.v.w.filter(p => p[1].length > 3 && p[0].replace(/[\s-]/g, '').length > 2);
    if (!pairs.length) return null;
    const [word, mean] = pick(pairs);
    const seen = new Set([norm(mean)]), wrong = [];
    for (let i = 0; i < 300 && wrong.length < 3; i++) {
      const o = pick(items).v.w;
      if (!o.length) continue;
      const [w2, m2] = pick(o);
      // wrong answers of about the same length, so the right one doesn't stand out
      const ratio = m2.length / mean.length;
      if (w2 === word || seen.has(norm(m2)) || m2.length < 4 || (i < 250 && (ratio < 0.6 || ratio > 1.7))) continue;
      seen.add(norm(m2)); wrong.push(m2);
    }
    if (wrong.length < 3) return null;
    const opts = shuffle([mean, ...wrong]);
    return { ask: `What does <span class="quiz-word">${esc(word)}</span> mean in this shloka?`,
      shloka: it.v.t, small: true, opts, answer: opts.indexOf(mean), link: link(it) };
  }

  // The other way round: an English meaning, and the reader picks the Sanskrit word of this shloka that
  // carries it. The wrong answers are other words of the same shloka, so it needs a real reading of it.
  function qWordBack(it) {
    const ok = p => p[1].length > 3 && p[0].replace(/[\s-]/g, '').length > 2;
    const pairs = it.v.w.filter(ok);
    if (pairs.length < 4) return null;
    const [word, mean] = pick(pairs);
    const seenW = new Set([norm(word)]), seenM = new Set([norm(mean)]), wrong = [];
    for (const [w2, m2] of shuffle(pairs.slice())) {
      if (wrong.length === 3) break;
      if (seenW.has(norm(w2)) || seenM.has(norm(m2))) continue;
      seenW.add(norm(w2)); seenM.add(norm(m2)); wrong.push(w2);
    }
    if (wrong.length < 3) return null;
    const opts = shuffle([word, ...wrong]);
    return { ask: `Which word in this shloka means <span class="quiz-en">"${esc(mean)}"</span>?`,
      shloka: it.v.t, small: true, opts, answer: opts.indexOf(word), link: link(it), sa: true };
  }

  function qMeaning(it, items) {
    if (!it.v.m) return null;
    // wrong answers from the same chapter first (same story, so they need real reading), then elsewhere
    const pool = shuffle(it.c.v.filter(v => v !== it.v && v.m).map(v => v.m));
    for (let i = 0; i < 10; i++) { const o = pick(items); if (o.c !== it.c && o.v.m) pool.push(o.v.m); }
    const seen = new Set([norm(it.v.m)]), wrong = [];
    for (const m of pool) { if (wrong.length === 3) break; if (!seen.has(norm(m))) { seen.add(norm(m)); wrong.push(m); } }
    if (wrong.length < 3) return null;
    const opts = shuffle([it.v.m, ...wrong]);
    return { ask: esc(ASK.meaning), shloka: it.v.t, opts, answer: opts.indexOf(it.v.m), link: link(it), long: true };
  }

  // From the owner's Ashtadhyayi notes: the meaning (or, for a grammar note, the form) of the noted word.
  function qNote(nt, notes) {
    const same = notes.filter(o => o.gram === nt.gram && o.word !== nt.word && norm(o.note) !== norm(nt.note));
    const seen = new Set([norm(nt.note)]), wrong = [];
    for (const o of shuffle(same)) { if (wrong.length === 3) break; if (!seen.has(norm(o.note))) { seen.add(norm(o.note)); wrong.push(o.note); } }
    if (wrong.length < 3) return null;
    const opts = shuffle([nt.note, ...wrong]);
    const ask = nt.gram ? `What is the grammatical form of <span class="quiz-word">${esc(nt.word)}</span>?`
                        : `What does <span class="quiz-word">${esc(nt.word)}</span> mean?`;
    return { ask, tag: 'From your Ashtadhyayi notes', shloka: nt.it.v.t, small: true, opts, answer: opts.indexOf(nt.note),
      link: link(nt.it), notes: nt.it.v.d };
  }

  // Word play as match-the-following: the words of the play against their meaning in the shloka, or
  // (half the time) against their other meaning - the play itself.
  function qMatch(pl) {
    const other = !pl.fixed && pl.rows.every(r => r[2]) && Math.random() < 0.5;   // a yamaka has no "other meaning"
    const col = other ? 2 : 1;
    const choices = shuffle(pl.rows.map(r => r[col]));
    if (new Set(choices.map(norm)).size < choices.length) return null;
    return { kind: 'match', tag: pl.tag || 'Word play', shloka: pl.it.v.t, small: true, link: link(pl.it), notes: pl.it.v.d,
      ask: pl.ask || (other ? 'The poet is playing on these words. Match each word to its other meaning.'
                            : 'Match each word to its meaning in this shloka.'),
      words: pl.rows.map(r => r[0]), choices, answers: pl.rows.map(r => r[col]), play: pl };
  }

  // Similes (Sundarakanda): what is X compared to? / what is compared to Y? / match them, for a shloka with several.
  const simLabel = r => r[0] + (r[1] ? ', ' + r[1] : '');
  function qSimile(sm, all) {
    const rows = sm.rows;
    const play = { it: sm.it, title: rows.length > 1 ? 'The similes in this shloka' : 'The simile', fixed: true,
      heads: ['Compared to', 'Shared quality'], tag: 'Simile', rows: rows.map(r => [simLabel(r), r[2], r[3]]),
      ask: 'Match each to what the poet compares it to in this shloka.' };
    if (rows.length > 1 && new Set(rows.map(x => norm(simLabel(x)))).size === rows.length && Math.random() < 0.4) return qMatch(play);
    const r = pick(rows);
    let opts, right;
    if (Math.random() < 0.6) {                          // what is it compared to?
      const seen = new Set(rows.map(x => norm(x[2]))), wrong = [];
      for (const o of shuffle(all.flatMap(x => x.rows).map(x => x[2]))) {
        if (wrong.length === 3) break;
        if (!seen.has(norm(o))) { seen.add(norm(o)); wrong.push(o); }
      }
      if (wrong.length < 3) return null;
      right = r[2]; opts = shuffle([right, ...wrong]);
      return { tag: 'Simile', ask: `In this shloka, what does the poet compare <span class="quiz-en">${esc(simLabel(r))}</span> to?`,
        shloka: sm.it.v.t, small: true, opts, answer: opts.indexOf(right), link: link(sm.it), notes: sm.it.v.d, play, long: true };
    }
    const seen = new Set(rows.map(x => norm(x[0]))), wrong = [];   // what is compared to this?
    for (const o of shuffle(all.flatMap(x => x.rows).map(x => x[0]))) {
      if (wrong.length === 3) break;
      if (!seen.has(norm(o))) { seen.add(norm(o)); wrong.push(o); }
    }
    if (wrong.length < 3) return null;
    right = r[0]; opts = shuffle([right, ...wrong]);
    return { tag: 'Simile', ask: `In this shloka, what does the poet compare to <span class="quiz-en">${esc(r[2])}</span>?`,
      shloka: sm.it.v.t, small: true, opts, answer: opts.indexOf(right), link: link(sm.it), notes: sm.it.v.d, play };
  }

  function nextQuestion(items, notes, used) {
    const plays = notes.plays || [], sims = notes.sims || [];
    for (let tries = 0; tries < 200; tries++) {
      const r = Math.random();
      if (plays.length && r < 0.25) {                    // about one question in four is a word play (Narayaneeyam)
        const pl = pick(plays), key = 'play' + pl.it.v.n + pl.title;
        if (used.has(key)) continue;
        const q = qMatch(pl);
        if (q) { used.add(key); return q; }
        continue;
      }
      if (sims.length && r < 0.2) {                      // about one question in five is a simile (Sundarakanda)
        const sm = pick(sims), key = 'sim' + sm.it.v.n;
        if (used.has(key)) continue;
        const q = qSimile(sm, sims);
        if (q) { used.add(key); return q; }
        continue;
      }
      if (notes.length && (plays.length ? r < 0.45 : sims.length ? (r >= 0.2 && r < 0.4) : r < 0.25)) {   // about one in five (one in four elsewhere) from the notes
        const nt = pick(notes), key = 'note' + nt.it.c.p + nt.it.v.n + nt.word;
        if (used.has(key)) continue;
        const q = qNote(nt, notes);
        if (q) { used.add(key); return q; }
        continue;
      }
      const it = pick(items), kind = r < 0.55 ? 'meaning' : r < 0.78 ? 'word' : 'back';   // word -> English, or English -> word
      const key = kind + it.c.p + it.v.n;
      if (used.has(key)) continue;
      const q = kind === 'word' ? qWord(it, items) : kind === 'back' ? qWordBack(it) : qMeaning(it, items);
      if (q) { used.add(key); q.notes = it.v.d; return q; }
    }
    return null;
  }

  // ---------- Running ----------
  function run(text, parts, items, notes) {
    const used = new Set(), missed = [];
    let n = 0, score = 0, answered = false;
    const progress = () => `${esc(text.t)} · Question ${n} · Score ${score} of ${n - (answered ? 0 : 1)}`;
    const show = () => {
      const q = nextQuestion(items, notes, used);
      if (!q) return finish();
      n++; answered = false;
      app.innerHTML = `
        <div class="quiz-q">
          <p class="quiz-progress">${progress()}</p>
          ${q.tag ? `<p class="quiz-tag">${esc(q.tag)}</p>` : ''}
          <h2 class="quiz-ask">${q.ask}</h2>
          <p class="quiz-shloka${q.small ? ' small' : ''}">${esc(q.shloka).replace(/\n/g, '<br>')}</p>
          ${q.kind === 'match' ? `<div class="quiz-match">${q.words.map((w, i) => `
            <label class="quiz-match-row"><span class="quiz-word">${esc(w)}</span>
              <select data-i="${i}"><option value="">Choose…</option>${q.choices.map(c => `<option>${esc(c)}</option>`).join('')}</select></label>`).join('')}
            <button type="button" class="quiz-btn quiz-next quiz-check" disabled>Check</button></div>`
          : `<div class="quiz-opts${q.long ? ' long' : ''}${q.sa ? ' sa' : ''}">${q.opts.map((o, k) => `<button type="button" class="quiz-opt" data-k="${k}">${esc(o)}</button>`).join('')}</div>`}
          <div class="quiz-feedback" hidden></div>
          <div class="quiz-actions"><button type="button" class="quiz-btn quiz-quit">End quiz</button></div>
        </div>`;
      app.querySelector('.quiz-quit').onclick = finish;
      app.querySelectorAll('.quiz-opt').forEach(b => b.onclick = () => answer(q, +b.dataset.k));
      if (q.kind === 'match') {
        const sels = [...app.querySelectorAll('.quiz-match select')], check = app.querySelector('.quiz-check');
        sels.forEach(sl => sl.onchange = () => { check.disabled = sels.some(x => !x.value); });
        check.onclick = () => answer(q, sels.map(x => x.value));
      }
      app.querySelector('.quiz-ask').scrollIntoView({ block: 'nearest' });
    };
    const answer = (q, k) => {
      let right, extra = '';
      if (q.kind === 'match') {
        const sels = [...app.querySelectorAll('.quiz-match select')];
        right = sels.every((sl, i) => sl.value === q.answers[i]);
        sels.forEach((sl, i) => { sl.disabled = true; sl.closest('.quiz-match-row').classList.add(sl.value === q.answers[i] ? 'right' : 'wrong'); });
        app.querySelector('.quiz-check').remove();
      } else right = k === q.answer;
      if (q.play) {                                       // word play / simile: the whole table
        const pl = q.play, heads = pl.heads || ['In this shloka', 'Other meaning'], third = pl.rows.some(r => r[2]);
        extra = pl.heads ? `<div class="quiz-play"><p class="quiz-notes-h">${esc(pl.title)}</p>${pl.rows.map(r =>
            `<p><strong>${esc(r[0])}</strong> — like <em>${esc(r[1])}</em>${r[2] ? ` (${esc(r[2])})` : ''}</p>`).join('')}</div>`
          : `<div class="quiz-play"><p class="quiz-notes-h">${esc(pl.title || 'The word play')}</p>
          <table><tr><th></th><th>${heads[0]}</th>${third ? `<th>${heads[1]}</th>` : ''}</tr>${pl.rows.map(r =>
            `<tr><td class="${pl.heads ? 'quiz-subj' : 'quiz-word'}">${esc(r[0])}</td><td>${esc(r[1])}</td>${third ? `<td>${esc(r[2])}</td>` : ''}</tr>`).join('')}</table>
          ${pl.note ? `<p>${esc(pl.note)}</p>` : ''}</div>`;
      }
      answered = true;
      if (right) score++; else missed.push(q);
      app.querySelectorAll('.quiz-opt').forEach((b, i) => {
        b.disabled = true;
        if (i === q.answer) b.classList.add('right');
        else if (i === k) b.classList.add('wrong');
      });
      const fb = app.querySelector('.quiz-feedback');
      fb.hidden = false;
      fb.innerHTML = `<p class="${right ? 'yes' : 'no'}">${right ? '✓ Correct!' : q.kind === 'match' ? '✗ Not quite - the right pairs are shown below.' : '✗ Not quite - the right answer is marked in green.'}</p>
        ${extra}
        ${q.notes && q.notes.length ? `<div class="quiz-notes"><p class="quiz-notes-h">Your notes on this shloka</p>${q.notes.map(d =>
          `<p><span class="quiz-word">${esc(d[0])}</span> ${esc(d[1])}</p>`).join('')}</div>` : ''}
        <p><a href="${esc(q.link.href)}" target="_blank" rel="noopener">Read this shloka: ${esc(q.link.text)} ↗</a></p>`;
      const actions = app.querySelector('.quiz-actions');
      actions.insertAdjacentHTML('afterbegin', '<button type="button" class="quiz-btn quiz-next">Next question</button>');
      const next = actions.querySelector('.quiz-next');
      next.onclick = show;
      next.focus({ preventScroll: true });
      app.querySelector('.quiz-progress').innerHTML = progress();
    };
    const finish = () => {
      const total = n - (answered ? 0 : 1);
      if (total > 0) {
        const r = load().recent || [];
        r.unshift({ score, total, label: text.t, date: new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) });
        save({ recent: r.slice(0, 20) });
      }
      app.innerHTML = `
        <div class="quiz-end">
          <h2>${total > 0 ? `You got ${score} of ${total}` : 'Quiz ended'}</h2>
          ${total > 0 && score === total ? '<p class="yes">Every answer right - well done!</p>' : ''}
          ${missed.length ? `<h3>To read again</h3><ul class="quiz-missed">${missed.map(q =>
            `<li><a href="${esc(q.link.href)}" target="_blank" rel="noopener">${esc(q.link.text)} ↗</a></li>`).join('')}</ul>` : ''}
          <div class="quiz-actions">
            <button type="button" class="quiz-btn quiz-again">Start again with ${esc(text.t)}</button>
            <button type="button" class="quiz-btn quiz-new">Choose another text</button>
          </div>
        </div>`;
      app.querySelector('.quiz-again').onclick = () => run(text, parts, items, notes);
      app.querySelector('.quiz-new').onclick = () => start();
    };
    show();
  }

  start();
}
