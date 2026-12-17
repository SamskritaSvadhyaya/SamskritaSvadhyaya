// Quiz (owner + study members for now): questions made in the browser from quiz/data/*.json,
// which quiz.py builds from the published pages. Loaded by script.js on the quiz/ page only.
const TYPES = {
  chapter: 'Which chapter is this shloka from?',
  word: 'What does this word mean?',
  meaning: 'Which is the meaning of this shloka?',
  mix: 'A mix of all three',
};
const STORE = 'ss-quiz';

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pick = a => a[Math.floor(Math.random() * a.length)];
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const norm = s => s.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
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
  const chLabel = c => c.l + (c.s ? ' — ' + c.s : '');
  const short = (s, n = 70) => s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s;

  // ---------- Setup ----------
  function setup(msg) {
    const st = load();
    const text = index.find(t => t.k === st.text) || index[0];
    app.innerHTML = `
      <div class="quiz-setup">
        ${msg ? `<p class="quiz-msg">${esc(msg)}</p>` : ''}
        <label>Text <select id="qz-text">${index.map(t => `<option value="${t.k}"${t === text ? ' selected' : ''}>${esc(t.t)}</option>`).join('')}</select></label>
        <label id="qz-part-l">Part <select id="qz-part"></select></label>
        <div class="quiz-range">
          <label>From <select id="qz-from"></select></label>
          <label>To <select id="qz-to"></select></label>
        </div>
        <label>Questions <select id="qz-type">${Object.entries(TYPES).map(([k, v]) => `<option value="${k}"${k === (st.type || 'chapter') ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
        <label>How many <select id="qz-count">${[10, 20, 30].map(n => `<option${n === (st.count || 10) ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
        <p class="quiz-note" id="qz-note" hidden></p>
        <button type="button" class="quiz-btn quiz-start" id="qz-start">Start the quiz</button>
        ${recent()}
      </div>`;
    const $ = id => app.querySelector('#' + id);
    const fillParts = () => {
      const t = index.find(x => x.k === $('qz-text').value);
      $('qz-part').innerHTML = t.parts.map((p, i) => `<option value="${i}"${t.k === st.text && i === st.part ? ' selected' : ''}>${esc(p.name)}</option>`).join('');
      $('qz-part-l').hidden = t.parts.length < 2;
      fillRange();
    };
    const fillRange = (keep = true) => {
      const t = index.find(x => x.k === $('qz-text').value);
      const p = t.parts[+$('qz-part').value];
      const opts = p.chapters.map((c, i) => `<option value="${i}" title="${esc(chLabel(c))}">${esc(short(chLabel(c), 60))}</option>`).join('');
      $('qz-from').innerHTML = opts; $('qz-to').innerHTML = opts;
      const same = keep && t.k === st.text && +$('qz-part').value === st.part;
      $('qz-from').value = same && st.from < p.chapters.length ? st.from : 0;
      $('qz-to').value = same && st.to < p.chapters.length ? st.to : p.chapters.length - 1;
      check();
    };
    const check = () => {
      const a = +$('qz-from').value, b = +$('qz-to').value;
      const note = $('qz-note');
      if (a > b) { note.textContent = '"From" comes after "To" - they will be swapped.'; note.hidden = false; }
      else if (a === b && $('qz-type').value === 'chapter') { note.textContent = 'Pick at least two chapters for "Which chapter is this shloka from?"'; note.hidden = false; }
      else note.hidden = true;
    };
    $('qz-text').onchange = () => { st.text = null; fillParts(); };
    $('qz-part').onchange = () => fillRange(false);
    $('qz-from').onchange = $('qz-to').onchange = $('qz-type').onchange = check;
    fillParts();
    $('qz-start').onclick = async () => {
      let from = +$('qz-from').value, to = +$('qz-to').value;
      if (from > to) [from, to] = [to, from];
      const t = index.find(x => x.k === $('qz-text').value);
      const partNo = +$('qz-part').value, part = t.parts[partNo];
      const type = $('qz-type').value, count = +$('qz-count').value;
      if (from === to && type === 'chapter') return check();
      save({ text: t.k, part: partNo, from, to, type, count });
      $('qz-start').disabled = true; $('qz-start').textContent = 'Loading…';
      try {
        const data = await getPart(part);
        const chapters = data.chapters.slice(from, to + 1);
        const range = chapters.length === 1 ? chLabel(chapters[0]) : `${chapters[0].l} to ${chapters[chapters.length - 1].l}`;
        const label = `${t.t}${t.parts.length > 1 ? ', ' + part.name : ''}: ${range}`;
        const qs = makeQuestions(chapters, data.chapters, type, count);
        if (!qs.length) return setup('No questions could be made from these chapters.');
        run(qs, label, type);
      } catch { setup('The quiz could not load. Please check the connection and try again.'); }
    };
  }

  function recent() {
    const r = (load().recent || []).slice(0, 5);
    if (!r.length) return '';
    return `<div class="quiz-recent"><h3>Recent scores</h3><ul>${r.map(x =>
      `<li><strong>${x.score} of ${x.total}</strong> · ${esc(x.label)} · ${esc(TYPES[x.type] || '')} <span class="quiz-date">${esc(x.date)}</span></li>`).join('')}</ul></div>`;
  }

  // ---------- Questions ----------
  function makeQuestions(chapters, all, type, count) {
    const items = [];
    chapters.forEach(c => c.v.forEach(v => items.push({ c, v })));
    const used = new Set(), out = [];
    const types = type === 'mix' ? ['chapter', 'word', 'meaning'].filter(t => t !== 'chapter' || chapters.length > 1) : [type];
    for (let tries = 0; out.length < count && tries < count * 40; tries++) {
      const it = pick(items), ty = pick(types);
      const key = ty + it.v.n;
      if (used.has(key)) continue;
      const q = ty === 'chapter' ? qChapter(it, chapters, all) : ty === 'word' ? qWord(it, items) : qMeaning(it, chapters, items);
      if (!q) continue;
      used.add(key);
      out.push(q);
    }
    return out;
  }

  const link = it => ({ href: base + it.c.p + '#shloka-' + it.v.n, text: `${it.c.l}, shloka ${it.v.n}` });

  function qChapter(it, chapters, all) {
    const others = shuffle(chapters.filter(c => c !== it.c));
    if (others.length < 3) others.push(...shuffle(all.filter(c => c !== it.c && !others.includes(c))));
    const opts = shuffle([it.c, ...others.slice(0, 3)]);
    const stripped = it.v.t.replace(/॥\s*[\d.\s]+॥\s*$/, '॥');   // hide the shloka number
    return { kind: 'chapter', ask: TYPES.chapter, shloka: stripped, opts: opts.map(chLabel), answer: opts.indexOf(it.c), link: link(it) };
  }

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
    return { kind: 'word', ask: `What does <span class="quiz-word">${esc(word)}</span> mean in this shloka?`, html: true,
      shloka: it.v.t, small: true, opts, answer: opts.indexOf(mean), link: link(it) };
  }

  function qMeaning(it, chapters, items) {
    if (!it.v.m) return null;
    // wrong answers from the same chapter first (same story, so they need real reading), then the range
    const pool = shuffle(it.c.v.filter(v => v !== it.v && v.m).map(v => v.m));
    pool.push(...shuffle(items.filter(x => x.c !== it.c && x.v.m).map(x => x.v.m)).slice(0, 10));
    const seen = new Set([norm(it.v.m)]), wrong = [];
    for (const m of pool) { if (wrong.length === 3) break; if (!seen.has(norm(m))) { seen.add(norm(m)); wrong.push(m); } }
    if (wrong.length < 3) return null;
    const opts = shuffle([it.v.m, ...wrong]);
    return { kind: 'meaning', ask: TYPES.meaning, shloka: it.v.t, opts, answer: opts.indexOf(it.v.m), link: link(it), long: true };
  }

  // ---------- Running ----------
  function run(qs, label, type) {
    let i = 0, score = 0;
    const missed = [];
    const show = () => {
      const q = qs[i];
      app.innerHTML = `
        <div class="quiz-q">
          <p class="quiz-progress">${esc(label)} · Question ${i + 1} of ${qs.length} · Score ${score}</p>
          <h2 class="quiz-ask">${q.html ? q.ask : esc(q.ask)}</h2>
          <p class="quiz-shloka${q.small ? ' small' : ''}">${esc(q.shloka).replace(/\n/g, '<br>')}</p>
          <div class="quiz-opts${q.long ? ' long' : ''}">${q.opts.map((o, k) => `<button type="button" class="quiz-opt" data-k="${k}">${esc(o)}</button>`).join('')}</div>
          <div class="quiz-feedback" hidden></div>
          <div class="quiz-actions"><button type="button" class="quiz-btn quiz-quit">End quiz</button></div>
        </div>`;
      app.querySelector('.quiz-quit').onclick = () => finish(true);
      app.querySelectorAll('.quiz-opt').forEach(b => b.onclick = () => answer(+b.dataset.k));
      app.querySelector('.quiz-ask').scrollIntoView({ block: 'nearest' });
    };
    const answer = k => {
      const q = qs[i], right = k === q.answer;
      if (right) score++; else missed.push(q);
      app.querySelectorAll('.quiz-opt').forEach((b, n) => {
        b.disabled = true;
        if (n === q.answer) b.classList.add('right');
        else if (n === k) b.classList.add('wrong');
      });
      const fb = app.querySelector('.quiz-feedback');
      fb.hidden = false;
      fb.innerHTML = `<p class="${right ? 'yes' : 'no'}">${right ? '✓ Correct!' : '✗ Not quite - the right answer is marked in green.'}</p>
        <p><a href="${esc(q.link.href)}" target="_blank" rel="noopener">Read this shloka: ${esc(q.link.text)} ↗</a></p>`;
      const actions = app.querySelector('.quiz-actions');
      actions.insertAdjacentHTML('afterbegin', `<button type="button" class="quiz-btn quiz-next">${i + 1 < qs.length ? 'Next question' : 'See my score'}</button>`);
      const next = actions.querySelector('.quiz-next');
      next.onclick = () => { i++; i < qs.length ? show() : finish(false); };
      next.focus({ preventScroll: true });
      app.querySelector('.quiz-progress').textContent = `${label} · Question ${i + 1} of ${qs.length} · Score ${score}`;
    };
    const finish = early => {
      const total = early ? i + (app.querySelector('.quiz-opt[disabled]') ? 1 : 0) : qs.length;
      if (total) {
        const r = load().recent || [];
        r.unshift({ score, total, label, type, date: new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) });
        save({ recent: r.slice(0, 20) });
      }
      app.innerHTML = `
        <div class="quiz-end">
          <h2>${total ? `You got ${score} of ${total}` : 'Quiz ended'}</h2>
          ${total && score === total ? '<p class="yes">Every answer right - well done!</p>' : ''}
          ${missed.length ? `<h3>To read again</h3><ul class="quiz-missed">${missed.map(q =>
            `<li><a href="${esc(q.link.href)}" target="_blank" rel="noopener">${esc(q.link.text)} ↗</a></li>`).join('')}</ul>` : ''}
          <div class="quiz-actions">
            <button type="button" class="quiz-btn quiz-again">Another quiz like this</button>
            <button type="button" class="quiz-btn quiz-new">Change the settings</button>
          </div>
        </div>`;
      app.querySelector('.quiz-again').onclick = () => { setup(); app.querySelector('#qz-start').click(); };
      app.querySelector('.quiz-new').onclick = () => setup();
    };
    show();
  }

  setup();
}
