// Reader accounts: sign-in (email/password or Google), bookmarks, "studied" progress,
// "continue where you left off", private notes, and the announcements opt-in.
// Loaded by script.js only on the account page or when the reader has signed in before,
// so visitors who never sign in don't download Firebase at all.
//
// Data (Firestore; security rules in the Firebase console let each reader touch only their own):
//   users/{uid}               { name, email, announcements, lastPage:{path,title,sub,scroll,at} }
//   users/{uid}/pages/{key}   { path, title, sub, bookmarked, studied, note, updated }
//   subscribers/{uid}         { email, name, at }   — exists only while opted in to announcements

import { initializeApp, getApps } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js';
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  GoogleAuthProvider, signInWithPopup, signOut, sendPasswordResetEmail, sendEmailVerification,
  updateProfile, deleteUser,
} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js';
import {
  getFirestore, doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, serverTimestamp, writeBatch, Timestamp,
} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore-lite.js';

const app = initializeApp({
  apiKey: 'AIzaSyAT8e0SjNixG7o3S9jsmZpoH6WSF7OVhQA',
  authDomain: 'samskrita-svadhyaya.firebaseapp.com',
  projectId: 'samskrita-svadhyaya',
  storageBucket: 'samskrita-svadhyaya.firebasestorage.app',
  messagingSenderId: '664969392299',
  appId: '1:664969392299:web:0c0bcedd7c7fcb0a7a87ee',
});
const auth = getAuth(app);
const db = getFirestore(app);

const UI = window.ssUI;            // helpers from script.js
UI.signOut = () => signOut(auth);   // used by the header Sign out button
const BASE = UI.base;              // site root URL, ends with "/"
const PATH = UI.path;              // this page's path from the site root ("" = home)

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const keyOf = path => path.replace(/\/+$/, '').replace(/\//g, '|') || 'home';
const pageRef = (uid, path) => doc(db, 'users', uid, 'pages', keyOf(path));
const userRef = uid => doc(db, 'users', uid);

const MESSAGES = {
  'auth/invalid-credential': 'That email and password don’t match. Please try again, or use “Forgot password?”.',
  'auth/wrong-password': 'That email and password don’t match.',
  'auth/user-not-found': 'No account with that email yet — create one below.',
  'auth/email-already-in-use': 'An account with this email already exists — sign in instead (or use “Forgot password?”).',
  'auth/weak-password': 'Please choose a password of at least 6 characters.',
  'auth/invalid-email': 'Please enter a valid email address.',
  'auth/missing-password': 'Please enter your password.',
  'auth/too-many-requests': 'Too many attempts. Please wait a few minutes and try again.',
  'auth/popup-blocked': 'Your browser blocked the Google sign-in window. Please allow pop-ups for this site and try again.',
  'auth/popup-closed-by-user': 'The Google sign-in window was closed before finishing.',
  'auth/cancelled-popup-request': 'The Google sign-in window was closed before finishing.',
  'auth/network-request-failed': 'Network problem — please check your connection and try again.',
  'auth/requires-recent-login': 'For your security, please sign out, sign in again, and then delete the account.',
  'auth/account-exists-with-different-credential': 'This email is already registered with a password — sign in with email and password.',
};
const friendly = e => MESSAGES[e?.code] || (e?.message || 'Something went wrong.').replace(/^Firebase:\s*/, '');

function nextUrl() {
  const n = new URLSearchParams(location.search).get('next');
  // Only same-site relative paths.
  return n && !/^[a-z]+:|^\/\//i.test(n) ? BASE + n.replace(/^\/+/, '') : null;
}

// Saved chapter descriptions may start with the Sanskrit label ("सर्गः १३ · …"); show just the
// description when there is one (Narayaneeyam's "दशकम् २४" stays, as on its page).
const subOf = sub => {
  const parts = String(sub || '').split(' · ');
  while (parts.length > 1 && /[\u0900-\u097F]/.test(parts[0]) && !/[A-Za-z]/.test(parts[0])) parts.shift();
  return parts.join(' · ');
};
// A chapter's description as it is now (from the build), else the one saved with the bookmark/note.
let SUBS = null;
const subFor = p => {
  if (SUBS === null) { try { SUBS = JSON.parse(document.getElementById('chapter-subs')?.textContent || '{}'); } catch { SUBS = {}; } }
  return (p && SUBS[p.path]) || subOf(p && p.sub);
};

// ---------------------------------------------------------------- rich notes
// Notes can have bold, italics, underline and highlight. Stored as cleaned HTML behind a
// marker ("<!--rich-->…"); older notes are plain text and are shown/edited as such.
const RICH = '<!--rich-->';
const HL = '#fff1a8';                       // highlighter yellow (rgb 255, 241, 168)

// Keep only b / i / u / mark / line breaks; everything else becomes plain text.
function cleanNote(html) {
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  const walk = node => {
    let out = '';
    for (const c of node.childNodes) {
      if (c.nodeType === 3) { out += esc(c.textContent); continue; }
      if (c.nodeType !== 1) continue;
      const tag = c.tagName.toLowerCase();
      if (tag === 'br') { out += '<br>'; continue; }
      if (['script', 'style', 'img', 'iframe', 'object', 'svg', 'video', 'audio'].includes(tag)) continue;
      let inner = walk(c);
      const st = c.getAttribute('style') || '';
      const bg = st.match(/background(?:-color)?\s*:\s*([^;]+)/i);
      const hl = tag === 'mark' || (bg && !/transparent|rgba\(\s*0,\s*0,\s*0,\s*0\s*\)|initial|inherit|none/i.test(bg[1]));
      if (hl) inner = `<mark>${inner}</mark>`;
      if (tag === 'u' || /text-decoration[^;]*underline/i.test(st)) inner = `<u>${inner}</u>`;
      if (tag === 'i' || tag === 'em' || /font-style\s*:\s*italic/i.test(st)) inner = `<i>${inner}</i>`;
      if (tag === 'b' || tag === 'strong' || /font-weight\s*:\s*(bold|[6-9]00)/i.test(st)) inner = `<b>${inner}</b>`;
      if (['div', 'p', 'li'].includes(tag) && out && !out.endsWith('<br>')) inner = '<br>' + inner;
      out += inner;
    }
    return out;
  };
  return walk(tpl.content).replace(/(<br>\s*)+$/, '');
}
// Stored note -> safe HTML for display.
const noteHtml = note => !note ? '' : note.startsWith(RICH) ? cleanNote(note.slice(RICH.length)) : esc(note).replace(/\n/g, '<br>');

// A note box with a formatting toolbar. Saves (after a pause, and on leaving the box) through
// save(value) -> Promise; value is '' when the note is empty.
function noteEditor(host, note, { placeholder, status, save, onBlurEmpty }) {
  host.insertAdjacentHTML('beforeend', `<div class="note-tools" role="toolbar" aria-label="Formatting">
      <button type="button" data-cmd="bold" title="Bold (Ctrl+B)" aria-label="Bold"><b>B</b></button>
      <button type="button" data-cmd="italic" title="Italics (Ctrl+I)" aria-label="Italics"><i>I</i></button>
      <button type="button" data-cmd="underline" title="Underline (Ctrl+U)" aria-label="Underline"><u>U</u></button>
      <button type="button" data-cmd="hl" title="Highlight" aria-label="Highlight"><span class="hl-swatch">ab</span></button>
      <button type="button" data-cmd="clear" title="Clear formatting" aria-label="Clear formatting">clear</button>
    </div>
    <div class="note-editor" contenteditable="true" role="textbox" aria-multiline="true" spellcheck="true" data-placeholder="${esc(placeholder)}"></div>`);
  const tools = host.querySelector('.note-tools');
  const ed = host.querySelector('.note-editor');
  ed.innerHTML = noteHtml(note).replace(/<mark>/g, `<span style="background-color: ${HL};">`).replace(/<\/mark>/g, '</span>');
  let saved = note || '';
  const value = () => ed.textContent.trim() ? RICH + cleanNote(ed.innerHTML) : '';
  let timer = null;
  const flush = () => {
    clearTimeout(timer);
    const v = value();
    if (v === saved) return;
    if (v.length > 19000) { status.textContent = 'This note is too long to save — please shorten it.'; return; }
    status.textContent = 'Saving…';
    save(v).then(() => { saved = v; status.textContent = 'Saved'; })
      .catch(e => { status.textContent = 'Not saved — ' + friendly(e); });
  };
  const schedule = () => { status.textContent = ''; clearTimeout(timer); timer = setTimeout(flush, 1200); };
  const css = on => { try { document.execCommand('styleWithCSS', false, on); } catch {} };
  tools.addEventListener('mousedown', e => e.preventDefault());       // keep the text selection
  tools.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    ed.focus();
    const cmd = b.dataset.cmd;
    if (cmd === 'hl') {
      css(true);
      const cur = String(document.queryCommandValue('backColor') || '').replace(/\s/g, '');
      document.execCommand('backColor', false, cur === 'rgb(255,241,168)' ? 'transparent' : HL);
      css(false);
    } else if (cmd === 'clear') {
      document.execCommand('removeFormat');
      css(true); document.execCommand('backColor', false, 'transparent'); css(false);
    } else {
      css(false);
      document.execCommand(cmd);
    }
    schedule();
  });
  // Paste as plain words (no fonts, colours, links or scripts from other pages).
  ed.addEventListener('paste', e => {
    e.preventDefault();
    document.execCommand('insertText', false, (e.clipboardData || window.clipboardData).getData('text/plain'));
  });
  ed.addEventListener('drop', e => e.preventDefault());
  ed.addEventListener('input', schedule);
  ed.addEventListener('blur', () => { flush(); if (onBlurEmpty && !value() && !saved) setTimeout(onBlurEmpty, 300); });
  return { ed, flush, focus: () => ed.focus() };
}

// ---------------------------------------------------------------- study members
// The study features (tracker, cycle-aware "Mark as studied") are for the site owner and the
// study members the owner lists on the Account page (config/members, checked by firestore.rules
// isStudyMember): they may read config/study. The site
// owner (may list subscribers) always counts, even before the rules are updated. Remembered per
// browser when yes; a "no" is only remembered for the browser session.
let studierCheck = null;
function checkStudier() {
  if (studierCheck) return studierCheck;
  let f = null;
  try { f = localStorage.getItem('ss-study') || sessionStorage.getItem('ss-study'); } catch {}
  if (f === '1') return (studierCheck = Promise.resolve(true));
  if (f === '0') return (studierCheck = Promise.resolve(false));
  studierCheck = getDoc(doc(db, 'config', 'study')).then(() => true)
    .catch(() => getDocs(collection(db, 'subscribers')).then(() => { UI.markOwner && UI.markOwner(); return true; }).catch(() => false))
    .then(ok => {
      try { ok ? localStorage.setItem('ss-study', '1') : sessionStorage.setItem('ss-study', '0'); } catch {}
      if (ok) UI.markStudy && UI.markStudy();
      return ok;
    });
  return studierCheck;
}

// The study-tracker row of a chapter page: { key: tracker tab, id: row id }, or null.
function trackerSlot(path) {
  const p = path.replace(/\/$/, '');
  let m;
  if (/^thestoryofhanuman\/(kishkindhakanda|sundarakanda|yudhdhakanda)\/sarga-\d+$/.test(p)) return { key: 'sundarakanda', id: p };
  if (/^narayaneeyam\/dashaka-\d+$/.test(p)) return { key: 'narayaneeyam', id: p };
  if (/^shrimad-bhagavatam-canto-10\/book-[12]\/ch-\d+$/.test(p)) return { key: 'bhagavatam', id: p };
  // other Cantos on the site: their tracker rows keep the ids "sb/<canto>.<ch>"
  if ((m = p.match(/^shrimad-bhagavatam-canto-(\d+)\/ch-(\d+)$/)) && m[1] !== '10') return { key: 'sb-' + m[1], id: `sb/${m[1]}.${m[2]}` };
  if ((m = p.match(/^shrimad-bhagavatam-mahatmya\/ch-(\d+)$/))) return { key: 'sb-mahatmya', id: `sb/0.${m[1]}` };
  if ((m = p.match(/^bhagavad-geeta\/(ch-\d+)$/))) return { key: 'geeta', id: 'geeta/' + m[1] };
  return null;
}

// ---------------------------------------------------------------- chapter pages
function readingPage(user) {
  const bar = UI.studyBar;
  if (!bar) return;
  const info = UI.pageInfo();
  const ref = pageRef(user.uid, PATH);
  let state = { bookmarked: false, studied: false, note: '' };

  bar.innerHTML = `
    <button type="button" class="sb-btn sb-bookmark" aria-pressed="false" disabled>☆ Bookmark</button>
    <button type="button" class="sb-btn sb-studied" aria-pressed="false" disabled>○ Mark as studied</button>
    <a class="sb-btn sb-notes-link" href="#my-notes">✎ My notes</a>`;
  const bBtn = bar.querySelector('.sb-bookmark');
  const sBtn = bar.querySelector('.sb-studied');

  // Is this the site owner? (Remembered per browser; checked once - only the owner may list subscribers.)
  const isOwner = (() => {
    let o = null;
    try { o = localStorage.getItem('ss-owner'); } catch {}
    if (o === '1') return Promise.resolve(true);
    if (o === '0') return Promise.resolve(false);
    return getDocs(collection(db, 'subscribers'))
      .then(() => { UI.markOwner && UI.markOwner(); return true; })
      .catch(() => { try { localStorage.setItem('ss-owner', '0'); } catch {} return false; });
  })();

  // Site owner only: open this page's Google Doc (the master copy) in a new tab.
  const docId = document.querySelector('meta[name="ss-doc"]')?.content;
  if (docId) isOwner.then(ok => {
    if (!ok || bar.querySelector('.sb-doc')) return;
    bar.insertAdjacentHTML('beforeend', `<a class="sb-btn sb-doc" href="https://docs.google.com/document/d/${encodeURIComponent(docId)}/edit"
      target="_blank" rel="noopener" title="Opens the Google Doc in a new tab">↗ Edit in Google Doc</a>
      <button type="button" class="sb-btn sb-comments" title="Adds the comments you wrote in this chapter's Google Doc to your notes under each shloka">✎ Add doc comments to my notes</button>`);
    const cb = bar.querySelector('.sb-comments');
    cb.addEventListener('click', async () => {
      cb.disabled = true;
      const was = cb.textContent;
      cb.textContent = 'Reading the doc’s comments…';
      try {
        const r = await commentsToNotes(docId, ref, info);
        cb.textContent = r;
        if (/^✓ Added/.test(r)) setTimeout(() => location.reload(), 2500);
        else setTimeout(() => { cb.textContent = was; cb.disabled = false; }, 6000);
      } catch (e) {
        cb.textContent = was; cb.disabled = false;
        alert('Could not read the comments: ' + (e.message || e));
      }
    });
  });

  // Study members: "Mark as studied" fills in this chapter's row in their own study tracker
  // (latest cycle, today's date) and starts fresh with each new cycle.
  const slot = trackerSlot(PATH);
  let trk = null;                                  // { key, cell, cycle, value } once loaded
  // After a tick: if every chapter of that tab now has a mark in this cycle, start the next one
  // (the tab's chapter list comes from the tracker page's data).
  async function nextCycleIfDone(key, cycle) {
    const html = await (await fetch(BASE + 'tracker/', { cache: 'no-cache' })).text();
    const m = html.match(/<script type="application\/json" id="tracker-data">([\s\S]*?)<\/script>/);
    const rows = (JSON.parse(m ? m[1] : '[]').find(x => x.key === key) || {}).rows || [];
    const t = ((await getDoc(uref)).data()?.tracker || {})[key] || {};
    const cells = t.cells || {};
    if (!rows.length || Math.max(1, +t.cycles || 1) !== cycle || !rows.every(r => cells[`${r.id}~${cycle}`])) return;
    await setDoc(uref, { tracker: { [key]: { cycles: cycle + 1 } } }, { merge: true });
  }
  const localDay = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const dayLabel = v => v === 'done' ? '' : new Date(v + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

  const notes = document.createElement('section');
  notes.className = 'my-notes';
  notes.id = 'my-notes';
  notes.innerHTML = `
    <h2>My notes on this page</h2>
    <p class="my-notes-hint">Private — only you can see these. Saved automatically.</p>
    <div class="note-box"><p class="acct-loading">Loading your notes…</p></div>
    <div class="my-notes-status" aria-live="polite"></div>`;
  (document.getElementById('content') || bar).after(notes);
  const status = notes.querySelector('.my-notes-status');

  function paint() {
    bBtn.setAttribute('aria-pressed', String(!!state.bookmarked));
    bBtn.textContent = state.bookmarked ? '★ Bookmarked' : '☆ Bookmark';
    if (trk) {
      sBtn.setAttribute('aria-pressed', String(!!trk.value));
      sBtn.textContent = trk.value ? `✓ Studied ${dayLabel(trk.value)} · Cycle ${trk.cycle}`.replace('  ', ' ')
                                   : `○ Mark as studied · Cycle ${trk.cycle}`;
      sBtn.title = trk.value ? 'Marked in your tracker — click to undo' : 'Marks this chapter in your tracker with today’s date';
      return;
    }
    sBtn.setAttribute('aria-pressed', String(!!state.studied));
    sBtn.textContent = state.studied ? '✓ Studied' : '○ Mark as studied';
  }

  async function save(fields) {
    Object.assign(state, fields);
    await setDoc(ref, { ...fields, path: PATH, title: info.title, sub: info.sub, updated: serverTimestamp() }, { merge: true });
  }

  const uref = userRef(user.uid);
  let shlokas = [];
  const loaded = getDoc(ref).then(snap => {
    if (snap.exists()) state = { ...state, ...snap.data() };
    const noteBox = notes.querySelector('.note-box');
    noteBox.innerHTML = '';
    noteEditor(noteBox, state.note || '', { placeholder: 'Your notes on this page…', status, save: v => save({ note: v }) });
    bBtn.disabled = false;
    sBtn.disabled = !!slot;                        // until we know whether the tracker applies
    paint();
    if (slot) checkStudier().then(async ok => {
      if (ok) {
        const t = ((await getDoc(uref)).data()?.tracker || {})[slot.key] || {};
        const cycle = Math.max(1, +t.cycles || 1);
        const cell = `${slot.id}~${cycle}`;
        trk = { key: slot.key, cell, cycle, value: (t.cells || {})[cell] || '' };
      }
    }).catch(() => {}).finally(() => { sBtn.disabled = false; paint(); });
    verseNotes(user, ref, info, state.verses || {});
    shlokas = findShlokas();
    placeMarks();
    placeFavs();
    isOwner.then(ok => { if (ok) themeAdders(shlokas); });   // "+ Theme" (owner only)
    if (location.hash === '#mark') {
      const go = () => goToMark();
      if (document.readyState === 'complete') go(); else addEventListener('load', go, { once: true });
    }
    return state;
  }).catch(err => { status.textContent = 'Couldn’t load your notes: ' + friendly(err); return state; });

  // ---- ♥ Favourite shlokas (any number per chapter) ----
  // Saved as favs: { n: { t: opening words, num: printed number } } and matched back like the
  // ribbon and notes (opening words, then number, then position), so they survive re-imports.
  const HEART = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 20.3s-7.4-4.5-9.2-9C1.5 8 3.6 4.6 7 4.6c2 0 3.6 1.1 5 2.9 1.4-1.8 3-2.9 5-2.9 3.4 0 5.5 3.4 4.2 6.7-1.8 4.5-9.2 9-9.2 9z"/></svg>';
  const favIdx = new Set();
  function placeFavs() {
    const saved = state.favs || {};
    const placed = {};
    let moved = false;
    for (const [n, v] of Object.entries(saved)) {
      if (!v) continue;
      const i = matchShloka(shlokas, { t: v.t, num: v.num, n: Number(n) });
      if (i < 0 || favIdx.has(i)) { if (!placed[n]) placed[n] = v; continue; }
      favIdx.add(i);
      const key = String(i + 1);
      const fresh = { t: firstWords(shlokas[i].el), num: verseNum(shlokas[i].el) };
      if (key !== n || fresh.t !== v.t || fresh.num !== (v.num || '')) moved = true;
      placed[key] = fresh;
    }
    state.favs = placed;
    if (moved) setDoc(ref, { favs: placed }, { mergeFields: ['favs'] }).catch(() => {});
    shlokas.forEach((sh, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'verse-fav';
      b.innerHTML = HEART;
      b.addEventListener('click', () => toggleFav(i).catch(e => alert(friendly(e))));
      sh.el.appendChild(b);
    });
    paintFavs();
  }
  function paintFavs() {
    shlokas.forEach((sh, i) => {
      const b = sh.el.querySelector('.verse-fav');
      if (!b) return;
      const on = favIdx.has(i);
      b.setAttribute('aria-pressed', String(on));
      b.title = on ? 'A favourite shloka — tap to remove' : 'Add to my favourite shlokas';
      b.setAttribute('aria-label', b.title);
    });
  }
  async function toggleFav(i) {
    const key = String(i + 1);
    const favs = { ...(state.favs || {}) };
    if (favIdx.has(i)) { favIdx.delete(i); delete favs[key]; }
    else { favIdx.add(i); favs[key] = { t: firstWords(shlokas[i].el), num: verseNum(shlokas[i].el) }; }
    state.favs = favs;
    paintFavs();
    await setDoc(ref, { favs, path: PATH, title: info.title, sub: info.sub, updated: serverTimestamp() },
      { mergeFields: ['favs', 'path', 'title', 'sub', 'updated'] });
  }

  // ---- "I stopped here" ribbon beside each shloka (one per chapter) ----
  const RIBBON = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 3h12v18l-6-4.5L6 21z"/></svg>';
  const markIndex = () => matchShloka(shlokas, state.mark);
  function paintMarks() {
    const mi = markIndex();
    shlokas.forEach((sh, i) => {
      const on = i === mi;
      sh.el.classList.toggle('is-mark', on);
      const b = sh.el.querySelector('.verse-mark');
      b.setAttribute('aria-pressed', String(on));
      b.title = on ? 'You stopped here — tap to remove' : 'I stopped here (bookmark this shloka)';
      b.setAttribute('aria-label', b.title);
    });
    let resume = bar.querySelector('.sb-resume');
    if (mi >= 0 && !resume) {
      bar.insertAdjacentHTML('beforeend', '<button type="button" class="sb-btn sb-resume">🔖 Go to where I stopped</button>');
      bar.querySelector('.sb-resume').addEventListener('click', () => goToMark('smooth'));
    } else if (mi < 0 && resume) resume.remove();
  }
  function goToMark(behavior = 'instant') {
    const mi = markIndex();
    if (mi < 0) return false;
    shlokas[mi].el.scrollIntoView({ block: 'start', behavior });
    return true;
  }
  async function setMark(i) {
    const m = i == null ? null : { n: i + 1, t: firstWords(shlokas[i].el), num: verseNum(shlokas[i].el) };
    state.mark = m;
    paintMarks();
    await setDoc(ref, { mark: m, markAt: serverTimestamp(), path: PATH, title: info.title, sub: info.sub, updated: serverTimestamp() }, { merge: true });
    // The marked shloka becomes the "continue where you left off" point.
    lastSaved = scrollFrac();
    await setDoc(uref, { lastPage: { path: PATH, title: info.title, sub: info.sub, scroll: lastSaved, mark: m, at: serverTimestamp() } }, { merge: true });
  }
  function placeMarks() {
    shlokas.forEach((sh, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'verse-mark';
      b.innerHTML = RIBBON;
      b.addEventListener('click', () => {
        setMark(markIndex() === i ? null : i).catch(e => alert(friendly(e)));
      });
      sh.el.appendChild(b);
    });
    paintMarks();
    const mi = markIndex();
    // Re-file the ribbon under its shloka's current position, opening words and number
    // (after a re-import that moved or reworded shlokas, or a mark saved before numbers).
    if (mi >= 0 && state.mark) {
      const fresh = { n: mi + 1, t: firstWords(shlokas[mi].el), num: verseNum(shlokas[mi].el) };
      if (fresh.n !== state.mark.n || fresh.t !== state.mark.t || fresh.num !== (state.mark.num || '')) {
        state.mark = fresh;
        setDoc(ref, { mark: fresh }, { merge: true }).catch(() => {});
      }
    }
  }

  bBtn.addEventListener('click', () => { save({ bookmarked: !state.bookmarked }).catch(e => alert(friendly(e))); paint(); });
  sBtn.addEventListener('click', () => {
    if (trk) {                                      // owner: tracker cell for the latest cycle
      const on = !trk.value;
      trk.value = on ? localDay() : '';
      paint();
      Promise.all([
        setDoc(uref, { tracker: { [trk.key]: { cells: { [trk.cell]: trk.value } } } }, { merge: true }),
        save(on ? { studied: true, studiedAt: serverTimestamp() } : { studied: false }),
      ]).then(() => on && nextCycleIfDone(trk.key, trk.cycle))
        .catch(e => { alert('Not saved — ' + friendly(e)); });
      return;
    }
    const on = !state.studied;
    save(on ? { studied: true, studiedAt: serverTimestamp() } : { studied: false }).catch(e => alert(friendly(e)));
    paint();
  });


  // "Continue where you left off": remember this page and how far down the reader is.
  let lastSaved = -1;
  const scrollFrac = () => {
    const h = document.documentElement;
    const max = h.scrollHeight - h.clientHeight;
    return max > 0 ? Math.round((h.scrollTop / max) * 1000) / 1000 : 0;
  };
  const savePos = () => {
    const f = scrollFrac();
    if (Math.abs(f - lastSaved) < 0.01) return;
    lastSaved = f;
    setDoc(uref, { lastPage: { path: PATH, title: info.title, sub: info.sub, scroll: f, mark: state.mark || null, at: serverTimestamp() } }, { merge: true }).catch(() => {});
  };
  Promise.all([loaded, getDoc(uref)]).then(([, snap]) => {
    const lp = snap.exists() && snap.data().lastPage;
    if (lp && lp.path === PATH && lp.mark && state.mark &&
        (lp.mark.n !== state.mark.n || lp.mark.t !== state.mark.t || (lp.mark.num || '') !== state.mark.num))
      setDoc(uref, { lastPage: { mark: state.mark } }, { merge: true }).catch(() => {});
    if (lp && lp.path === PATH) {
      // Same page as last time: keep the saved place until the reader scrolls.
      lastSaved = lp.scroll;
      if (location.hash === '#continue') {
        const go = () => {
          if (goToMark()) return;   // the shloka the reader marked, else how far down they were
          const h = document.documentElement;
          if (lp.scroll > 0) window.scrollTo({ top: lp.scroll * (h.scrollHeight - h.clientHeight), behavior: 'instant' });
        };
        if (document.readyState === 'complete') go(); else addEventListener('load', go, { once: true });
      }
    } else {
      savePos();
    }
  }).catch(() => {});
  // Only after the reader actually scrolls on this visit (so just opening the page again
  // doesn't overwrite the saved place).
  let posTimer = null, moved = false;
  addEventListener('scroll', () => { moved = true; clearTimeout(posTimer); posTimer = setTimeout(savePos, 4000); }, { passive: true });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && moved) savePos(); });
}

// ---------------------------------------------------------------- notes on each shloka
// A shloka is a centred Devanagari block directly followed by its (left-aligned) meaning.
// Notes are stored on the page's document as verses: { n: { t: first words, note } } and
// matched back by the shloka's first words (falling back to its position), so they stay
// on the right shloka when the chapter is re-imported.
const verseText = el => (el.innerText || el.textContent).replace(/\s+/g, ' ').trim();
const firstWords = el => verseText(el).slice(0, 40);
// The shloka's own number as printed in the text (॥10.4.19॥, ॥24.1॥); a block holding two
// numbered verses gives a range (5.58.14–15). Empty if the text has no numbers.
function verseNum(el) {
  const ns = [...verseText(el).matchAll(/॥\s*([0-9०-९]+(?:\.[0-9०-९]+)+)\s*॥/g)].map(m => m[1]);
  if (!ns.length) return '';
  if (ns.length === 1) return ns[0];
  const last = ns[ns.length - 1];
  return ns[0] + '–' + last.slice(last.lastIndexOf('.') + 1);
}

// Find a saved shloka ({t: opening words, num: printed number, n: position}) on the page:
// by opening words (follows a shloka that was moved), then by its printed number (follows a
// reworded one), then by position.
function matchShloka(shlokas, ref) {
  if (!ref) return -1;
  let i = ref.t ? shlokas.findIndex(s => firstWords(s.el) === ref.t) : -1;
  if (i >= 0) return i;
  if (ref.num) {
    i = shlokas.findIndex(s => verseNum(s.el) === ref.num);
    if (i >= 0) return i;
  }
  return ref.n >= 1 && ref.n <= shlokas.length ? ref.n - 1 : -1;
}

function findShlokas(main = document.getElementById('content')) {
  if (!main) return [];
  const els = [...main.children];
  const centred = el => el.tagName === 'P' && /text-align:\s*center/.test(el.getAttribute('style') || '');
  const out = [];
  els.forEach((el, i) => {
    const next = els[i + 1];
    if (centred(el) && /[ऀ-ॿ]/.test(el.textContent) && next && next.tagName === 'P' && !centred(next)) {
      // The note goes at the end of this shloka's explanation (before the <hr> / next shloka).
      let end = next, j = i + 1;
      while (els[j + 1] && els[j + 1].tagName === 'P' && !centred(els[j + 1])) end = els[++j];
      out.push({ el, end });
    }
  });
  return out;
}

// ---- Site owner only: "+ Theme" under each shloka writes it into the Themes Google Doc ----
// The doc stays the master copy (themes.py builds the theme pages from it). The browser gets a
// short-lived Google token for the Docs API through a separate Firebase app instance, so the
// reader sign-in itself is never touched.
const THEMES_DOC = '16Az_fz6eqcTgLxkMc1Fzo9T58VQu7OAiQJ7NaThGlpE';
const DOCS_API = 'https://docs.googleapis.com/v1/documents/' + THEMES_DOC;
const T_LABELS = { BG: ['', 2], N: ['', 2], SB: ['10.', 3], SK: ['5.', 3], KK: ['4.', 3], YK: ['6.', 3], VR: ['', 3], RV: ['', 2], GA: ['', 1] };
const T_ALIAS = { GITA: 'BG', GEETA: 'BG', NA: 'N', NAR: 'N', BHAG: 'SB', R: 'VR', RAM: 'VR', RAGHU: 'RV', GAN: 'GA' };
const T_REF = /(?:\b([A-Za-z]{1,6})\.?\s*)?(\d{1,3}(?:\s*\.\s*\d{1,3}){0,2})(?:\s*[-–]\s*(\d{1,3}))?/g;

// The doc's way of writing this page's shloka: "BG 9.22", "SK 5.38.33", "N 33.2", "GA 5"…
function themeRef(el) {
  const p = PATH.replace(/\/$/, '');
  let num = verseNum(el);
  if (!num) { const m = verseText(el).match(/॥\s*([0-9]{1,3})\s*॥/); num = m ? m[1] : ''; }
  if (!num) return null;
  const label = p.startsWith('bhagavad-geeta/') ? 'BG' : p.startsWith('narayaneeyam/') ? 'N'
    : p.startsWith('shrimad-bhagavatam-canto-10/') ? 'SB' : p.startsWith('raghuvamsha/') ? 'RV'
    : p.startsWith('ganapati-atharvashirsha') ? 'GA'
    : /^(thestoryofhanuman\/kishkindhakanda|eclectic-collection\/kishkindhakanda)/.test(p) ? 'KK'
    : p.startsWith('thestoryofhanuman/sundarakanda/') ? 'SK' : p.startsWith('thestoryofhanuman/yudhdhakanda/') ? 'YK' : null;
  return label ? `${label} ${num.replace('–', '-')}` : null;
}

// "SK 38.33-35, N 32.4" -> Set{"SK 5.38.33", …} (same rules as themes.py refs_in)
function themeRefsIn(text) {
  const out = new Set();
  let cur = 'BG';
  for (const m of text.matchAll(T_REF)) {
    if (m[1]) {
      const w = m[1].toUpperCase(), lab = T_ALIAS[w] || w;
      if (!T_LABELS[lab]) continue;
      cur = lab;
    }
    const [prefix, parts] = T_LABELS[cur];
    let num = m[2].replace(/\s+/g, '');
    if (num.split('.').length === parts - (prefix ? 1 : 0)) num = prefix + num;
    if (num.split('.').length !== parts) continue;
    const head = num.includes('.') ? num.slice(0, num.lastIndexOf('.') + 1) : '';
    const a = +num.slice(head.length), z = m[3] ? +m[3] : a;
    let lab = cur;
    if (lab === 'VR') lab = { 4: 'KK', 5: 'SK', 6: 'YK' }[num.split('.')[0]] || 'VR';
    for (let v = a; v <= Math.max(a, z); v++) out.add(`${lab} ${head}${v}`);
  }
  return out;
}
const isRefsLine = t => /\d/.test(t) && !t.replace(T_REF, (m0, w) => (!w || T_LABELS[T_ALIAS[w.toUpperCase()] || w.toUpperCase()]) ? '' : m0)
  .replace(/[\s,;.&]|and/gi, '');

async function docsToken(interactive) {
  try {
    const t = JSON.parse(sessionStorage.getItem('ss-gtoken') || 'null');
    if (t && t.exp > Date.now() + 60000) return t.tok;
  } catch {}
  if (!interactive) return null;
  const app2 = getApps().find(a => a.name === 'docs') || initializeApp(app.options, 'docs');
  const a2 = getAuth(app2);
  const provider = new GoogleAuthProvider();
  provider.addScope('https://www.googleapis.com/auth/documents');
  provider.addScope('https://www.googleapis.com/auth/drive.readonly');   // reading a doc's comments
  provider.setCustomParameters({ login_hint: auth.currentUser?.email || '' });
  let cred;
  try { cred = GoogleAuthProvider.credentialFromResult(await signInWithPopup(a2, provider)); }
  catch (e) { cred = GoogleAuthProvider.credentialFromError(e); if (!cred?.accessToken) throw e; }
  signOut(a2).catch(() => {});
  try { sessionStorage.setItem('ss-gtoken', JSON.stringify({ tok: cred.accessToken, exp: Date.now() + 50 * 60000 })); } catch {}
  return cred.accessToken;
}

async function docsCall(tok, url, body) {
  const r = await fetch(url, body ? { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
    : { headers: { Authorization: 'Bearer ' + tok } });
  if (r.ok) return r.json();
  let msg = '';
  try { msg = (await r.json()).error?.message || ''; } catch {}
  if (r.status === 401) { try { sessionStorage.removeItem('ss-gtoken'); } catch {} }
  if (/has not been used|is disabled/i.test(msg)) throw new Error('The Google Docs API is not switched on yet for this website. '
    + 'Open https://console.cloud.google.com/apis/library/docs.googleapis.com?project=samskrita-svadhyaya, click “Enable”, wait a minute and try again.');
  throw new Error(msg || `Google Docs answered ${r.status}`);
}

// Read the Themes doc: [{title, start, end (of the theme's last paragraph), refsPara (last "Shlokas" paragraph), refs:Set}]
function themesFromDoc(d) {
  const paras = (d.body?.content || []).filter(c => c.paragraph).map(c => {
    const runs = (c.paragraph.elements || []).filter(e => e.textRun);
    const text = runs.map(e => e.textRun.content).join('').replace(/\s+/g, ' ').trim();
    const inked = runs.filter(e => e.textRun.content.trim());
    const bold = inked.length && inked.every(e => e.textRun.textStyle?.bold);
    const heading = /^HEADING_|^TITLE$/.test(c.paragraph.paragraphStyle?.namedStyleType || '');
    const raw = runs.map(e => e.textRun.content).join('').replace(/\n$/, '');
    return { text, raw, bold, heading, bullet: !!c.paragraph.bullet, start: c.startIndex, end: c.endIndex };
  });
  const useHeadings = paras.some(p => p.heading && p.text);
  const out = [];
  let cur = null;
  for (const p of paras) {
    if (!p.text) continue;
    const label = /^\s*shlokas?\s*[:\-–]\s*(.*)$/i.exec(p.text);
    const refsOnly = cur && isRefsLine(p.text);
    if (!label && !refsOnly && !p.bullet && (useHeadings ? p.heading : (p.bold && p.text.length <= 250))) {
      cur = { title: p.text.replace(/^\s*\d+\s*[.)]\s*/, ''), start: p.start, end: p.end, refsPara: null, refs: new Set() };   // end = its last line with text
      out.push(cur);
      continue;
    }
    if (!cur) continue;
    cur.end = p.end;
    if (label || refsOnly) {
      const found = themeRefsIn(label ? label[1] : p.text);
      cur.refsPara = { ...p, empty: !found.size };   // an empty "Shlokas:" line gets no leading comma
      found.forEach(r => cur.refs.add(r));
    }
  }
  return out;
}

function themeAdders(shlokas) {
  shlokas.forEach(sh => {
    const ref = themeRef(sh.el);
    if (!ref) return;
    const row = document.createElement('div');
    row.className = 'verse-theme';
    row.innerHTML = '<button type="button" class="verse-theme-add" title="Add this shloka to a theme (site owner only)">+ Theme</button><div class="theme-pop" hidden></div>';
    const anchor = sh.end.nextElementSibling?.classList.contains('verse-note') ? sh.end.nextElementSibling : sh.end;
    anchor.after(row);
    const pop = row.querySelector('.theme-pop');
    const btn = row.querySelector('.verse-theme-add');
    const mine = themeRefsIn(ref);
    const say = (html, cls = '') => { pop.innerHTML = `<p class="theme-pop-msg ${cls}">${html}</p>`; };

    async function load(interactive) {
      say('Reading your Themes doc…');
      const tok = await docsToken(interactive);
      const d = await docsCall(tok, DOCS_API);
      return { tok, d, themes: themesFromDoc(d) };
    }
    function menu({ themes }) {
      pop.innerHTML = `<p class="theme-pop-head">Add <strong>${esc(ref)}</strong> to a theme:</p>
        <div class="theme-pop-list">${themes.map((t, i) => {
          const has = [...mine].every(r => t.refs.has(r));
          return `<button type="button" data-i="${i}" ${has ? 'disabled' : ''}>${has ? '✓ ' : ''}${esc(t.title)}</button>`;
        }).join('')}</div>
        <button type="button" class="theme-pop-new">+ New theme…</button>
        <p class="theme-pop-foot"><a href="https://docs.google.com/document/d/${THEMES_DOC}/edit" target="_blank" rel="noopener">Open the Themes doc ↗</a>
        · <button type="button" class="theme-pop-close">Close</button></p>`;
      pop.querySelectorAll('.theme-pop-list button').forEach(b => b.addEventListener('click', () => add(+b.dataset.i)));
      pop.querySelector('.theme-pop-new').addEventListener('click', newForm);
      pop.querySelector('.theme-pop-close').addEventListener('click', () => { pop.hidden = true; });
    }
    function newForm() {
      pop.innerHTML = `<p class="theme-pop-head">New theme with <strong>${esc(ref)}</strong></p>
        <label>Title<input type="text" class="tp-title" maxlength="200" placeholder="e.g. Surrender to the Lord"></label>
        <label>One-line quote (optional)<input type="text" class="tp-quote" maxlength="200" placeholder="e.g. Take refuge in Him alone"></label>
        <p class="theme-pop-foot"><button type="button" class="tp-add">Add theme</button> · <button type="button" class="theme-pop-close">Cancel</button></p>`;
      pop.querySelector('.tp-title').focus();
      pop.querySelector('.theme-pop-close').addEventListener('click', () => { pop.hidden = true; });
      pop.querySelector('.tp-add').addEventListener('click', () => {
        const title = pop.querySelector('.tp-title').value.trim();
        if (!title) { pop.querySelector('.tp-title').focus(); return; }
        addNew(title, pop.querySelector('.tp-quote').value.trim());
      });
    }
    const done = what => say(`✓ Added <strong>${esc(ref)}</strong> ${what} in your Themes doc. `
      + 'The theme pages change when you publish: ask Claude to “update themes”, or use your Update website button. '
      + `<a href="https://docs.google.com/document/d/${THEMES_DOC}/edit" target="_blank" rel="noopener">Open the doc ↗</a>`, 'ok');

    async function add(i) {
      try {
        const { tok, d, themes } = await load(true);           // read again: the doc may have changed
        const t = themes[i];
        if (!t) throw new Error('The doc changed — please try again.');
        if ([...mine].every(r => t.refs.has(r))) { say(`${esc(ref)} is already in “${esc(t.title)}”.`); return; }
        let at, text, boldFrom;
        if (t.refsPara) { at = t.refsPara.end - 1; text = (t.refsPara.empty ? (/\s$/.test(t.refsPara.raw) ? '' : ' ') : ', ') + ref; boldFrom = at; }
        else { at = t.end - 1; text = '\nShlokas: ' + ref; boldFrom = at + 1; }
        await docsCall(tok, DOCS_API + ':batchUpdate', {
          writeControl: { requiredRevisionId: d.revisionId },
          requests: [
            { insertText: { location: { index: at }, text } },
            { updateTextStyle: { range: { startIndex: boldFrom, endIndex: at + text.length }, textStyle: { bold: true }, fields: 'bold' } },
            ...(t.refsPara ? [] : [{ deleteParagraphBullets: { range: { startIndex: at + 1, endIndex: at + text.length } } }]),
          ],
        });
        done(`to “${esc(t.title)}”`);
      } catch (e) { say(esc(e.message || e), 'err'); }
    }
    async function addNew(title, quote) {
      try {
        const { tok, d, themes } = await load(true);
        const last = (d.body.content || []).at(-1);
        const at = last.endIndex - 1;
        const head = `${themes.length + 1}. ${title}`;
        const q = quote ? `“${quote.replace(/^["“]|["”]$/g, '')}”` : '';
        const text = '\n\n' + head + (q ? '\n' + q : '') + '\nShlokas: ' + ref;
        const hs = at + 2, he = hs + head.length;
        const qs = he + 1, qe = qs + q.length;
        const ss = (q ? qe : he) + 1;
        await docsCall(tok, DOCS_API + ':batchUpdate', {
          writeControl: { requiredRevisionId: d.revisionId },
          requests: [
            { insertText: { location: { index: at }, text } },
            { deleteParagraphBullets: { range: { startIndex: at + 1, endIndex: at + text.length } } },
            { updateParagraphStyle: { range: { startIndex: at + 1, endIndex: at + text.length }, paragraphStyle: { namedStyleType: 'NORMAL_TEXT' }, fields: 'namedStyleType' } },
            { updateTextStyle: { range: { startIndex: at, endIndex: at + text.length }, textStyle: { bold: false }, fields: 'bold' } },
            { updateTextStyle: { range: { startIndex: hs, endIndex: he }, textStyle: { bold: true }, fields: 'bold' } },
            { updateTextStyle: { range: { startIndex: ss, endIndex: at + text.length }, textStyle: { bold: true }, fields: 'bold' } },
          ],
        });
        done(`as a new theme “${esc(title)}”`);
      } catch (e) { say(esc(e.message || e), 'err'); }
    }

    btn.addEventListener('click', async () => {
      if (!pop.hidden && pop.querySelector('.theme-pop-list')) { pop.hidden = true; return; }
      pop.hidden = false;
      try {
        menu(await load(true));            // the first time this session, Google asks for permission in a small window
      } catch (e) { say(esc(friendly(e)), 'err'); }
    });
  });
}

// ---- Site owner only: the comments in a chapter's Google Doc -> her private notes ----
// Each comment goes into the note of the shloka whose text it is attached to (the highlighted
// words are looked for in the shloka and its meanings); a comment on anything else (heading,
// introduction) goes into the page's own note. A comment already in the note is not added again,
// so the button can be pressed again after adding more comments. The doc is not changed.
async function commentsToNotes(docId, ref, info) {
  const tok = await docsToken(true);
  const comments = [];
  let page = '';
  do {
    const r = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(docId)}/comments?pageSize=100`
      + '&fields=nextPageToken,comments(content,deleted,quotedFileContent,replies(content,deleted))' + (page ? '&pageToken=' + page : ''),
      { headers: { Authorization: 'Bearer ' + tok } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const msg = j.error?.message || `Google Drive answered ${r.status}`;
      if (r.status === 401 || r.status === 403) { try { sessionStorage.removeItem('ss-gtoken'); } catch {} }
      if (/has not been used|is disabled/i.test(msg)) throw new Error('The Google Drive API is not switched on yet for this website. '
        + 'Open https://console.cloud.google.com/apis/library/drive.googleapis.com?project=samskrita-svadhyaya, click “Enable”, wait a minute and try again.');
      if (/insufficient|scope/i.test(msg)) throw new Error('Google did not give permission to read the comments - press the button again and allow it.');
      throw new Error(msg);
    }
    comments.push(...(j.comments || []));
    page = j.nextPageToken || '';
  } while (page);
  const live = comments.filter(c => !c.deleted && (c.content || '').trim());
  if (!live.length) return 'No comments in this doc';

  const norm = t => (t || '').normalize('NFC').replace(/[​-‍﻿]/g, '').replace(/\s+/g, ' ').trim();
  const shlokas = findShlokas();
  const blockText = shlokas.map(s => {
    let t = '', el = s.el;
    for (;;) { t += ' ' + (el.innerText || el.textContent); if (el === s.end) break; el = el.nextElementSibling; }
    return norm(t);
  });
  const where = q => {
    q = norm(q);
    if (!q) return -1;
    for (const part of [q, q.slice(0, 30), q.slice(-30)]) {
      if (part.length < 4 && part !== q) continue;
      const i = blockText.findIndex(b => b.includes(part));
      if (i >= 0) return i;
    }
    return -1;
  };

  const data = (await getDoc(ref)).data() || {};
  const saved = data.verses || {};
  const keyOf = i => Object.keys(saved).find(k => (saved[k]?.note || '').trim()
    && matchShloka(shlokas, { t: saved[k].t, num: saved[k].num, n: Number(k) }) === i) || String(i + 1);
  const plainOf = note => { const d = document.createElement('div'); d.innerHTML = noteHtml(note); return norm(d.textContent); };
  const verses = {};
  let pageNote = data.note || '', added = 0, toPage = 0, already = 0;
  const append = (note, text) => {
    if (plainOf(note).includes(norm(text))) { already++; return null; }
    const old = noteHtml(note);
    return RICH + cleanNote((old ? old + '<br><br>' : '') + esc(text).replace(/\n/g, '<br>'));
  };
  for (const c of live) {
    const text = [c.content, ...(c.replies || []).filter(r => !r.deleted && (r.content || '').trim()).map(r => r.content)].join('\n').trim();
    const q = c.quotedFileContent?.value || '';
    const i = where(q);
    if (i >= 0) {
      const k = keyOf(i);
      const cur = verses[k] ? verses[k].note : (saved[k]?.note || '');
      const next = append(cur, text);
      if (next) { verses[k] = { t: firstWords(shlokas[i].el), num: verseNum(shlokas[i].el), note: next }; added++; }
    } else {
      const quote = norm(q) ? `On “${norm(q).slice(0, 80)}${norm(q).length > 80 ? '…' : ''}”: ` : '';
      const next = append(pageNote, quote + text);
      if (next) { pageNote = next; added++; toPage++; }
    }
  }
  if (!added) return `✓ All ${live.length} comment(s) are already in your notes`;
  await setDoc(ref, { ...(Object.keys(verses).length ? { verses } : {}), ...(toPage ? { note: pageNote } : {}),
    path: PATH, title: info.title, sub: info.sub, updated: serverTimestamp() }, { merge: true });
  return `✓ Added ${added} comment(s)` + (toPage ? ` (${toPage} to the page note)` : '') + (already ? `, ${already} already there` : '') + ' - reloading…';
}

function verseNotes(user, ref, info, saved) {
  const shlokas = findShlokas();
  if (!shlokas.length) return;
  // Match saved notes to shlokas (opening words, then printed number, then position), so a
  // note follows its shloka when the chapter is re-imported with shlokas reworded or reordered.
  const notes = new Array(shlokas.length).fill('');
  const placed = {};      // the notes re-filed under each shloka's current position
  let moved = false;
  // Exact opening-words matches first, so a moved shloka can't be claimed by position.
  const entries = Object.entries(saved).filter(([, v]) => v && (v.note || '').trim());
  const order = [...entries].sort(([, a], [, b]) =>
    (shlokas.some(s => firstWords(s.el) === b.t) ? 1 : 0) - (shlokas.some(s => firstWords(s.el) === a.t) ? 1 : 0));
  for (const [n, v] of order) {
    let i = matchShloka(shlokas, { t: v.t, num: v.num, n: Number(n) });
    if (i >= 0 && notes[i]) i = -1;              // that shloka already has its own note
    if (i < 0) { placed[n] = v; continue; }      // keep unmatched notes as they were
    notes[i] = v.note;
    const key = String(i + 1);
    const fresh = { t: firstWords(shlokas[i].el), num: verseNum(shlokas[i].el), note: v.note };
    if (key !== n || fresh.t !== v.t || fresh.num !== (v.num || '')) moved = true;
    placed[key] = fresh;
  }
  // Rewrite the whole map (not a merge) so old keys of moved notes are removed.
  if (moved) updateDoc(ref, { verses: placed }).catch(() => {});
  const byWords = new Map(shlokas.map((s, i) => [firstWords(s.el), i]));

  // Links from the Account page: #shloka-10.4.19 (by printed number) or #note-<key>.
  const hash = decodeURIComponent(location.hash.slice(1));
  let target = -1;
  if (hash.startsWith('shloka-')) target = shlokas.findIndex(s => verseNum(s.el) === hash.slice(7));
  else if (hash.startsWith('note-') && saved[hash.slice(5)]) {
    const v = saved[hash.slice(5)];
    target = matchShloka(shlokas, { t: v.t, num: v.num, n: Number(hash.slice(5)) });
  }
  if (target >= 0 && target < shlokas.length) {
    const el = shlokas[target].el;
    const go = () => {
      el.classList.add('flash');   // first: it also keeps the shloka clear of the sticky header
      el.scrollIntoView({ block: 'start', behavior: 'instant' });
      setTimeout(() => el.classList.remove('flash'), 2600);
    };
    if (document.readyState === 'complete') go(); else addEventListener('load', go, { once: true });
  }

  shlokas.forEach((s, i) => {
    const n = String(i + 1);
    const box = document.createElement('div');
    box.className = 'verse-note';
    s.end.after(box);
    let current = notes[i];
    const num = verseNum(s.el);
    const open = () => {
      box.innerHTML = `<label class="verse-note-label">✎ My note on ${num ? 'shloka ' + esc(num) : 'this shloka'}</label>
        <div class="note-box"></div>
        <div class="verse-note-status" aria-live="polite"></div>`;
      const st = box.querySelector('.verse-note-status');
      return noteEditor(box.querySelector('.note-box'), current, {
        placeholder: 'Your note on this shloka…', status: st, onBlurEmpty: closed,
        save: v => setDoc(ref, { verses: { [n]: { t: firstWords(s.el), num, note: v } }, path: PATH, title: info.title, sub: info.sub, updated: serverTimestamp() }, { merge: true })
          .then(() => { current = v; }),
      });
    };
    const closed = () => {
      box.innerHTML = '<button type="button" class="verse-note-add">✎ Note on this shloka</button>';
      box.querySelector('button').addEventListener('click', () => open().focus());
    };
    if (current.trim()) open(); else closed();
  });
}

const hasVerseNotes = d => Object.values(d.verses || {}).some(v => (v?.note || '').trim());

// Account page, favourites: replace each favourite's opening words with the whole shloka, read
// from its chapter page (matched like everywhere else: opening words, then number, then position).
async function fillFavVerses(panel) {
  if (panel.dataset.loaded) return;
  panel.dataset.loaded = '1';
  try {
    const html = await (await fetch(BASE + panel.dataset.path)).text();
    const page = new DOMParser().parseFromString(html, 'text/html');
    page.querySelectorAll('#content br').forEach(b => b.replaceWith('\n'));
    const shlokas = findShlokas(page.getElementById('content'));
    panel.querySelectorAll('.fav-item').forEach(item => {
      const i = matchShloka(shlokas, { t: item.dataset.t, num: item.dataset.num, n: Number(item.dataset.key) });
      if (i < 0) return;
      const lines = shlokas[i].el.textContent.split('\n').map(x => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
      item.querySelector('.fav-verse').innerHTML = lines.map(esc).join('<br>');
    });
  } catch { delete panel.dataset.loaded; }
}

// ---------------------------------------------------------------- index pages: ✓ / ★ on chapter cards
async function markIndex(user) {
  const cards = [...document.querySelectorAll('a.chapter-card')];
  if (!cards.length) return;
  const snap = await getDocs(collection(db, 'users', user.uid, 'pages'));
  const byPath = new Map(snap.docs.map(d => [d.data().path, d.data()]));
  // Study members whose tracker has this text: ✓ and the count follow the tracker's LATEST
  // cycle (like the Account page), so they start again from 0 with each new cycle.
  let cur = null;                                  // { cells, cycle } when the tracker applies
  const slots = cards.map(a => trackerSlot(UI.pathOf(a.href)));
  const key = slots.find(Boolean)?.key;
  if (key && await checkStudier().catch(() => false)) {
    const tr = ((await getDoc(userRef(user.uid))).data()?.tracker || {})[key];
    const ids = new Set(slots.filter(Boolean).map(s => s.id));
    const cells = tr?.cells || {};
    if (Object.keys(cells).some(c => ids.has(c.slice(0, c.lastIndexOf('~')))))
      cur = { cells, cycle: Math.max(1, +tr.cycles || 1) };
  }
  let studied = 0;
  cards.forEach((a, i) => {
    const p = UI.pathOf(a.href);
    const d = byPath.get(p) || {};
    const done = cur && slots[i] ? !!cur.cells[`${slots[i].id}~${cur.cycle}`] : !!d.studied;
    if (done) studied++;
    const marks = [done && `<span title="${cur && slots[i] ? `Studied in cycle ${cur.cycle}` : 'Studied'}">✓</span>`, d.bookmarked && '<span title="Bookmarked">★</span>', (d.note || hasVerseNotes(d)) && '<span title="You have notes here">✎</span>',
      Object.keys(d.favs || {}).length && '<span title="Favourite shlokas here">♥</span>'].filter(Boolean);
    if (marks.length) a.insertAdjacentHTML('beforeend', `<span class="card-marks">${marks.join('')}</span>`);
  });
  const grid = document.querySelector('.chapter-grid');
  if (grid) grid.insertAdjacentHTML('beforebegin',
    `<p class="index-progress">Your progress: <strong>${studied}</strong> of ${cards.length} studied${cur ? ` · Cycle ${cur.cycle}` : ''}</p>`);
}

// "shloka 10.4.19", or the opening words for texts without shloka numbers.
const markWhere = mark => mark.num
  ? `shloka <strong>${esc(mark.num)}</strong>`
  : `the shloka <span lang="sa">“${esc(mark.t.split(/[।॥|]/)[0].trim())}…”</span>`;
const markLine = lp => lp.mark && lp.mark.t
  ? `<span class="continue-mark">🔖 from ${markWhere(lp.mark)}</span>` : '';

const COLLECTIONS = {
  'thestoryofhanuman': 'The Story of Hanuman',
  'narayaneeyam': 'Narayaneeyam',
  'shrimad-bhagavatam-canto-10': 'Shrimad Bhagavatam',
  'raghuvamsha': 'Raghuvamsha',
  'ganapati-atharvashirsha': 'Ganapati Atharvashirsha',
  'eclectic-collection': 'Kavyakusumanjali',
};
const collectionOf = path => path.split('/')[0];

// The latest marked shloka in each text, most recent first.
function stoppedPlaces(pages) {
  const best = new Map();
  const when = p => (p.markAt || p.updated)?.seconds || 0;
  for (const p of pages) {
    if (!p.mark || !p.mark.t) continue;
    const c = collectionOf(p.path);
    if (!best.has(c) || when(p) > when(best.get(c))) best.set(c, p);
  }
  return [...best.values()].sort((a, b) => when(b) - when(a));
}

// Saved titles come from the chapter breadcrumb ("Book 1 — पूर्वार्धः · Chapter 4"). Show which
// text a "Book N" belongs to: "Shrimad Bhagavatam Book 1 · Chapter 4".
function displayTitle(p) {
  const title = p.title || p.path || '';
  const col = COLLECTIONS[collectionOf(p.path || '')] || '';
  return title.replace(/^Book (\d+)(?:\s+—\s+[^·]*?)?(?=\s+·|$)/, (_, n) => `${col} Book ${n}`.trim());
}
const workOf = p => displayTitle(p).split(' · ')[0];

function stoppedItem(p) {
  const col = COLLECTIONS[collectionOf(p.path)] || '';
  const title = displayTitle(p);
  const label = col && !title.startsWith(col) ? `${col} — ${title}` : title;
  return `<li><a href="${esc(BASE + p.path)}#mark">${esc(label)}</a>${subFor(p) ? ` <span class="acct-sub">${esc(subFor(p))}</span>` : ''}
    <div class="stopped-shloka">🔖 from ${markWhere(p.mark)}</div></li>`;
}

// ---------------------------------------------------------------- home page: continue reading
async function homeContinue(user) {
  const grid = document.querySelector('.home-grid');
  if (!grid || PATH !== '') return;
  const [snap, pagesSnap] = await Promise.all([
    getDoc(userRef(user.uid)),
    getDocs(collection(db, 'users', user.uid, 'pages')),
  ]);
  const lp = snap.exists() && snap.data().lastPage;
  const others = stoppedPlaces(pagesSnap.docs.map(d => d.data()))
    .filter(p => !lp || collectionOf(p.path) !== collectionOf(lp.path));
  const first = esc((user.displayName || '').split(' ')[0]);
  const box = document.createElement('div');
  box.className = 'continue-box';
  box.innerHTML = (lp ? `
    <span class="continue-label">${first ? `Namaste ${first} — c` : 'C'}ontinue where you left off</span>
    <a class="continue-link" href="${esc(BASE + lp.path)}#continue">${esc(displayTitle(lp))}${subFor(lp) ? ` <span class="continue-sub">${esc(subFor(lp))}</span>` : ''} →</a>${markLine(lp)}`
    : `<span class="continue-label">${first ? `Namaste ${first}! ` : ''}Pick a text below to begin.</span>`)
    + (others.length ? `<div class="stopped-box"><span class="continue-label">Where I stopped in my other texts</span>
        <ul class="stopped-list">${others.map(stoppedItem).join('')}</ul></div>` : '')
    + `<a class="continue-account" href="${BASE}account/">My bookmarks, progress &amp; notes</a>`;
  grid.before(box);
}

// ---------------------------------------------------------------- account page
function accountPage() {
  const root = document.getElementById('account-app');
  let mode = new URLSearchParams(location.search).get('mode') === 'signup' ? 'signup' : 'signin';

  function renderSignedOut(msg = '', kind = 'error') {
    root.innerHTML = `
      <div class="acct-card">
        <div class="acct-tabs" role="tablist">
          <button type="button" role="tab" data-mode="signin" aria-selected="${mode === 'signin'}">Sign in</button>
          <button type="button" role="tab" data-mode="signup" aria-selected="${mode === 'signup'}">Create account</button>
        </div>
        <button type="button" class="acct-google"><svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.7 13.3l7.9 6.1C12.5 13.6 17.8 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.7c4.3-4 6.9-9.9 6.9-17.1z"/><path fill="#FBBC05" d="M10.6 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.1C1 16.6 0 20.2 0 24s1 7.4 2.7 10.7l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.2-8.5 2.2-6.2 0-11.5-4.1-13.4-9.9l-7.9 6.1C6.6 42.6 14.6 48 24 48z"/></svg>Continue with Google</button>
        <div class="acct-or"><span>or with email</span></div>
        <form class="acct-form" novalidate>
          ${mode === 'signup' ? `<label>Your name <span class="opt">(optional)</span><input name="name" autocomplete="name" maxlength="80"></label>` : ''}
          <label>Email<input name="email" type="email" autocomplete="email" required></label>
          <label>Password${mode === 'signup' ? ' <span class="opt">(at least 6 characters)</span>' : ''}<input name="password" type="password" autocomplete="${mode === 'signup' ? 'new-password' : 'current-password'}" required minlength="6"></label>
          ${mode === 'signup' ? `<label class="acct-check"><input type="checkbox" name="announce" checked> Email me when new chapters are released</label>` : ''}
          <button type="submit" class="acct-primary">${mode === 'signup' ? 'Create account' : 'Sign in'}</button>
          ${mode === 'signin' ? '<button type="button" class="acct-link acct-forgot">Forgot password?</button>' : ''}
          <p class="acct-msg ${kind}" aria-live="polite">${esc(msg)}</p>
        </form>
        <p class="acct-fine">Signing in is optional — every page stays free to read without an account.
          See our <a href="${BASE}privacy/">privacy policy</a>.</p>
      </div>`;
    const form = root.querySelector('form');
    const msgEl = root.querySelector('.acct-msg');
    const say = (t, k = 'error') => { msgEl.textContent = t; msgEl.className = 'acct-msg ' + k; };
    root.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => { mode = b.dataset.mode; renderSignedOut(); }));
    root.querySelector('.acct-google').addEventListener('click', async () => {
      say('');
      try { await signInWithPopup(auth, new GoogleAuthProvider()); } catch (e) { say(friendly(e)); }
    });
    root.querySelector('.acct-forgot')?.addEventListener('click', async () => {
      const email = form.email.value.trim();
      if (!email) return say('Type your email above, then click “Forgot password?” again.');
      try { await sendPasswordResetEmail(auth, email); say('If an account exists for ' + email + ', a password-reset email is on its way. Check your inbox (and spam folder).', 'ok'); }
      catch (e) { say(friendly(e)); }
    });
    form.addEventListener('submit', async ev => {
      ev.preventDefault();
      const email = form.email.value.trim(), pw = form.password.value;
      const btn = form.querySelector('.acct-primary');
      btn.disabled = true; say('');
      try {
        if (mode === 'signup') {
          pendingAnnounce = form.announce.checked;
          signingUp = true;
          const cred = await createUserWithEmailAndPassword(auth, email, pw);
          const name = form.name.value.trim();
          if (name) { await updateProfile(cred.user, { displayName: name }); UI.setSignedIn(cred.user); }
          sendEmailVerification(cred.user).catch(() => {});
          await ensureUser(cred.user);
          signingUp = false;
          renderSignedIn(cred.user);
        } else {
          await signInWithEmailAndPassword(auth, email, pw);
        }
      } catch (e) { signingUp = false; say(friendly(e)); btn.disabled = false; }
    });
  }

  async function renderSignedIn(user) {
    const go = nextUrl();
    if (go && !root.dataset.redirected) { root.dataset.redirected = '1'; location.replace(go); return; }
    root.innerHTML = '<p class="acct-loading">Loading your library…</p>';
    let profile = {}, pages = [];
    try {
      profile = (await ensureUser(user)) || {};
      pages = (await getDocs(collection(db, 'users', user.uid, 'pages'))).docs.map(d => d.data());
    } catch (e) {
      root.innerHTML = `<p class="acct-msg error">Couldn’t load your account: ${esc(friendly(e))}</p>`;
      return;
    }
    const byTime = (a, b) => (b.updated?.seconds || 0) - (a.updated?.seconds || 0);
    const link = p => `<a href="${esc(BASE + p.path)}">${esc(displayTitle(p))}</a>${subFor(p) ? ` <span class="acct-sub">${esc(subFor(p))}</span>` : ''}`;
    const bookmarks = pages.filter(p => p.bookmarked).sort(byTime);
    const stopped = stoppedPlaces(pages);
    const studied = pages.filter(p => p.studied);
    const notes = pages.filter(p => (p.note || '').trim() || hasVerseNotes(p)).sort(byTime);
    const favPages = pages.filter(p => Object.keys(p.favs || {}).length);
    // Text names from the build (they say which collection a part belongs to).
    let TEXT_LABELS = {};
    try { TEXT_LABELS = JSON.parse(document.getElementById('text-labels')?.textContent || '{}'); } catch {}
    const textName = (key, p) => TEXT_LABELS[key] || workOf(p) || key;
    // My notes grouped by text (Narayaneeyam, Sundarakanda, Shrimad Bhagavatam Book 1 …);
    // texts with the latest note first, chapters in their own order (Dashaka 1, 2, 3 …).
    // Inside a text's group the heading names the text, so show just "Sarga 2" / "The story of Prahlada".
    // Dropdown labels: "Sarga 13 — Hanuman's soliloquy…", "Dashaka 24 — The story of Prahlada", "Chapter 4 — …".
    const UNIT = { sarga: 'Sarga', dashaka: 'Dashaka', ch: 'Chapter' };
    const slugOf = p => (p.path.split('/').filter(Boolean).pop() || '');
    const unitWord = p => (UNIT[slugOf(p).split('-')[0]] || 'chapter').toLowerCase();
    const noteCount = p => ((p.note || '').trim() ? 1 : 0) + Object.values(p.verses || {}).filter(v => (v?.note || '').trim()).length;
    const chapterLabel = p => {
      const unit = UNIT[slugOf(p).split('-')[0]];
      const no = +((slugOf(p).match(/(\d+)$/) || [])[1] || 0);
      if (!unit || !no) return shortTitle(p);
      // Dashakas saved before 13 Nov 2026 have the name as their title, later ones as the description.
      const subject = unit === 'Dashaka' && !/^Dashaka \d/.test(shortTitle(p)) ? shortTitle(p) : subFor(p).replace(/^[^A-Za-z]*$/, '');
      return `${unit} ${no}` + (subject ? ` — ${subject.length > 60 ? subject.slice(0, 58) + '…' : subject}` : '');
    };
    const shortTitle = p => { const parts = displayTitle(p).split(' · '); return parts.length > 1 ? parts.slice(1).join(' · ') : parts[0]; };
    const shortLink = p => {
      const label = shortTitle(p);
      return `<a href="${esc(BASE + p.path)}">${esc(label)}</a>${subFor(p) ? ` <span class="acct-sub">${esc(subFor(p))}</span>` : ''}`;
    };
    const chapterNo = p => +((p.path.match(/(\d+)\/?$/) || [])[1] || 0);
    const noteGroups = list => {
      const byText = new Map();
      for (const p of list) {
        const parts = p.path.split('/').filter(Boolean);
        const key = parts.length > 1 ? parts.slice(0, -1).join('/') : parts[0];
        if (!byText.has(key)) byText.set(key, { key, label: textName(key, p), items: [] });
        byText.get(key).items.push(p);
      }
      const groupsOut = [...byText.values()];
      for (const g of groupsOut) g.items.sort((a, b) => chapterNo(a) - chapterNo(b));
      return groupsOut;
    };
    // Each shloka label links to that shloka in its chapter (#shloka-10.4.19, or #note-<key>
    // for texts without shloka numbers).
    const verseList = p => Object.entries(p.verses || {}).filter(([, v]) => (v?.note || '').trim())
      .sort((a, b) => a[0] - b[0])
      .map(([key, v]) => `<div class="acct-snippet">${v.num
        ? `<a class="acct-verse-num" href="${esc(BASE + p.path)}#shloka-${esc(v.num)}" title="Read shloka ${esc(v.num)}">Shloka ${esc(v.num)}</a>`
        : `<a class="acct-verse" lang="sa" href="${esc(BASE + p.path)}#note-${esc(key)}">${esc(v.t)}…</a>`} — <span class="note-text">${noteHtml(v.note)}</span></div>`).join('');
    const lp = profile.lastPage;

    // Studied count per text (the chapter's folder: narayaneeyam, thestoryofhanuman/sundarakanda,
    // shrimad-bhagavatam-canto-10/book-1 …), out of that text's total from the build.
    let totals = {};
    try { totals = JSON.parse(document.getElementById('text-totals')?.textContent || '{}'); } catch {}
    // Progress per text (textKey = the chapter's folder): "N of TOTAL studied", or "completed".
    // (profile.readings from the earlier reading-cycles feature is no longer shown.)
    const readings = profile.readings || {};
    const textKey = p => { const parts = p.path.split('/').filter(Boolean); return parts.length > 1 ? parts.slice(0, -1).join('/') : parts[0]; };
    const groups = new Map();
    const group = (key, label) => {
      if (!groups.has(key)) groups.set(key, { key, label, n: 0, total: totals[key] || 0, pages: [], last: 0, lastTs: null,
        done: readings[key.replace(/\//g, '|')] || [] });
      return groups.get(key);
    };
    for (const p of studied) {
      const g = group(textKey(p), textName(textKey(p), p));
      g.n += 1;
      g.pages.push(p);
      const ts = p.studiedAt || p.updated;
      if (ts && ts.seconds > g.last) { g.last = ts.seconds; g.lastTs = ts; }
    }
    // Study tracker (owner + study members): a text in the tracker counts only its LATEST cycle,
    // so the bar starts again from 0 when a new cycle begins.
    for (const t of Object.values(profile.tracker || {})) {
      const cycle = Math.max(1, +t?.cycles || 1);
      const counts = {};
      for (const [cell, v] of Object.entries(t?.cells || {})) {
        const i = cell.lastIndexOf('~');
        if (!v || +cell.slice(i + 1) !== cycle) continue;
        const path = cell.slice(0, i).replace(/^geeta\//, 'bhagavad-geeta/').replace(/^sb\/0\.(\d+)$/, 'shrimad-bhagavatam-mahatmya/ch-$1').replace(/^sb\/(\d+)\.(\d+)$/, 'shrimad-bhagavatam-canto-$1/ch-$2');
        const key = textKey({ path });
        if (totals[key]) counts[key] = (counts[key] || 0) + 1;
      }
      for (const key of new Set([...Object.keys(counts),
        ...Object.keys(t?.cells || {}).map(c => textKey({ path: c.slice(0, c.lastIndexOf('~')).replace(/^geeta\//, 'bhagavad-geeta/').replace(/^sb\/0\.(\d+)$/, 'shrimad-bhagavatam-mahatmya/ch-$1').replace(/^sb\/(\d+)\.(\d+)$/, 'shrimad-bhagavatam-canto-$1/ch-$2') }))])) {
        if (!totals[key]) continue;
        const g = groups.get(key) || group(key, textName(key, { path: key + '/' }));
        g.n = Math.min(counts[key] || 0, g.total);
      }
    }
    // Texts read before but with nothing studied in the current reading.
    const pastLabels = () => { try { return JSON.parse(document.getElementById('text-labels')?.textContent || '{}'); } catch { return {}; } };
    const fmt = ts => ts ? new Date(ts.seconds * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
    // One row per text: name · bar across the box · "26 of 100 studied" (or "completed").
    const progressItem = g => {
      const complete = g.total > 0 && g.n >= g.total;
      const pct = complete ? 100 : g.total ? Math.min(100, Math.round((g.n / g.total) * 100)) : 0;
      return `<li class="acct-progress${complete ? ' acct-complete' : ''}">`
        + `<span class="ap-name">${complete ? '✓ <strong>' + esc(g.label) + '</strong>' : esc(g.label)}</span>`
        + (g.total ? `<span class="acct-bar" aria-hidden="true"><span style="width:${pct}%"></span></span>` : '<span></span>')
        + `<span class="ap-count">${complete ? 'completed' : `<strong>${g.n}</strong>${g.total ? ` of ${g.total}` : ''} studied`}</span></li>`;
    };

    // One chapter's favourite shlokas: "Shloka 24.5 — opening words…" (linked to the shloka).
    const favList = p => Object.entries(p.favs || {}).sort((x, y) => Number(x[0]) - Number(y[0]))
      .map(([n, v]) => `<div class="acct-snippet fav-item" data-key="${esc(n)}" data-t="${esc(v.t)}" data-num="${esc(v.num || '')}">${v.num
        ? `<a class="acct-verse-num" href="${esc(BASE + p.path)}#shloka-${encodeURIComponent(v.num)}" title="Read shloka ${esc(v.num)} in its chapter">♥ Shloka ${esc(v.num)}</a>`
        : `<a class="acct-verse-num" href="${esc(BASE + p.path)}">♥ Shloka</a>`}
        <div class="fav-verse" lang="sa">${esc(v.t)}…</div></div>`).join('');

    const unverified = user.providerData.some(p => p.providerId === 'password') && !user.emailVerified;
    root.innerHTML = `
      <div class="acct-card acct-me">
        <div>
          <div class="acct-hello">Namaste${user.displayName ? ', ' + esc(user.displayName) : ''}</div>
          ${unverified ? `<div class="acct-note">Please confirm your email address — we sent you a link. <button type="button" class="acct-link acct-resend">Send it again</button></div>` : ''}
        </div>
      </div>

      ${lp ? `<section class="acct-section"><h2>Continue where you left off</h2>
        <p><a class="continue-link" href="${esc(BASE + lp.path)}#continue">${esc(displayTitle(lp))}${subFor(lp) ? ` <span class="continue-sub">${esc(subFor(lp))}</span>` : ''} →</a>${markLine(lp)}</p></section>` : ''}

      ${stopped.length ? `<section class="acct-section"><h2>🔖 Where I stopped <span class="acct-count">one per text</span></h2>
        <ul class="acct-list stopped-list">${stopped.map(stoppedItem).join('')}</ul></section>` : ''}

      <section class="acct-section"><h2>★ Bookmarks <span class="acct-count">${bookmarks.length}</span></h2>
        ${bookmarks.length ? `<ul class="acct-list">${bookmarks.map(p => `<li>${link(p)}</li>`).join('')}</ul>`
          : '<p class="acct-empty">No bookmarks yet. Use “☆ Bookmark” at the top of any chapter.</p>'}</section>

      ${favPages.length ? `<section class="acct-section acct-favs"><h2>♥ Favourite shlokas <span class="acct-count">${favPages.reduce((k, p) => k + Object.keys(p.favs).length, 0)}</span></h2>
        ${(() => {
          const gs = noteGroups(favPages);
          return `<div class="note-tabs" role="tablist" aria-label="Favourite shlokas by text">${gs.map((g, i) =>
            `<button type="button" class="note-tab" role="tab" id="fav-tab-${i}" aria-controls="fav-panel-${i}" aria-selected="false" data-key="${esc(g.key)}">${esc(g.label)}</button>`).join('')}</div>`
            + gs.map((g, i) => `<div class="note-panel" role="tabpanel" id="fav-panel-${i}" aria-labelledby="fav-tab-${i}" hidden>
              <label class="ch-pick"><span class="sr-only">Chapter</span>
                <select class="ch-select" data-panel="${i}">
                  <option value="">Choose a ${unitWord(g.items[0])}…</option>
                  ${g.items.map((p, j) => `<option value="${j}" data-path="${esc(p.path)}">${esc(chapterLabel(p))}</option>`).join('')}
                </select></label>
              ${g.items.map((p, j) => `<div class="ch-panel" data-path="${esc(p.path)}" hidden>
                <ul class="acct-list acct-notes"><li>${shortLink(p)}${favList(p)}</li></ul></div>`).join('')}</div>`).join('');
        })()}</section>` : ''}

      <section class="acct-section"><h2>✓ Progress <span class="acct-count">${[...groups.values()].reduce((s, g) => s + g.n, 0)} studied</span></h2>
        ${groups.size ? `<ul class="acct-progress-list">${[...groups.values()].map(progressItem).join('')}</ul>`
          : '<p class="acct-empty">Nothing marked yet. Use “○ Mark as studied” at the top of a chapter when you finish it.</p>'}</section>

      <section class="acct-section acct-mynotes"><h2>✎ My notes</h2>
        ${notes.length ? (() => {
          const gs = noteGroups(notes);
          return `<div class="note-tabs" role="tablist" aria-label="Notes by text">${gs.map((g, i) =>
            `<button type="button" class="note-tab" role="tab" id="note-tab-${i}" aria-controls="note-panel-${i}" aria-selected="false" data-key="${esc(g.key)}">${esc(g.label)}</button>`).join('')}</div>`
            + gs.map((g, i) => `<div class="note-panel" role="tabpanel" id="note-panel-${i}" aria-labelledby="note-tab-${i}" hidden>
              <label class="ch-pick"><span class="sr-only">Chapter</span>
                <select class="ch-select" data-panel="${i}">
                  <option value="">Choose a ${unitWord(g.items[0])}…</option>
                  ${g.items.map((p, j) => `<option value="${j}" data-path="${esc(p.path)}">${esc(chapterLabel(p))}</option>`).join('')}
                </select></label>
              ${g.items.map((p, j) => `<div class="ch-panel" id="ch-panel-${i}-${j}" hidden>
                <ul class="acct-list acct-notes"><li>${shortLink(p)}${(p.note || '').trim() ? `<div class="acct-snippet"><span class="note-text">${noteHtml(p.note)}</span></div>` : ''}${verseList(p)}</li></ul></div>`).join('')}</div>`).join('');
        })()
          : '<p class="acct-empty">No notes yet. Every shloka has a “✎ Note on this shloka” button, and each chapter a “My notes” box at the end.</p>'}</section>

      <div class="acct-small-row">
      <section class="acct-section acct-small">
        <label class="acct-check"><input type="checkbox" class="acct-announce" ${profile.announcements ? 'checked' : ''}> Email me when new chapters are released</label>
        <span class="acct-saved" aria-live="polite"></span>
        <p class="acct-fine"><button type="button" class="acct-link acct-danger acct-delete">Delete my account</button></p>
      </section>
      <div class="acct-admin"></div>
      </div>`;

    root.querySelector('.acct-resend')?.addEventListener('click', e => {
      sendEmailVerification(user).then(() => { e.target.outerHTML = '<em>Sent — check your inbox.</em>'; }).catch(err => alert(friendly(err)));
    });
    const ann = root.querySelector('.acct-announce');
    ann.addEventListener('change', async () => {
      const saved = root.querySelector('.acct-saved');
      try { await setAnnouncements(user, ann.checked); saved.textContent = 'Saved'; }
      catch (e) { ann.checked = !ann.checked; saved.textContent = friendly(e); }
    });
    root.querySelector('.acct-delete').addEventListener('click', () => deleteAccount(user, pages));
    // Tabs per text + chapter dropdown (My notes, Favourite shlokas); each box remembers its choice.
    const wireBox = (box, store, onShow) => {
      if (!box) return;
      const tabs = [...box.querySelectorAll('.note-tab')];
      if (!tabs.length) return;
      const show = (tab, remember = true) => {
        tabs.forEach(t => {
          const on = t === tab;
          t.setAttribute('aria-selected', String(on));
          document.getElementById(t.getAttribute('aria-controls')).hidden = !on;
        });
        if (remember) { try { localStorage.setItem(store + '-tab', tab ? tab.dataset.key : ''); } catch {} }
      };
      tabs.forEach(t => t.addEventListener('click', () => show(t.getAttribute('aria-selected') === 'true' ? null : t)));
      let saved = null;
      try { saved = localStorage.getItem(store + '-tab'); } catch {}
      show(saved === '' ? null : (tabs.find(t => t.dataset.key === saved) || tabs[0]), false);

      // Chapter dropdown inside a text: shows the chosen chapter's entries.
      const pick = (select, remember = true) => {
        select.closest('.note-panel').querySelectorAll('.ch-panel').forEach((pnl, j) => {
          pnl.hidden = String(j) !== select.value;
          if (!pnl.hidden && onShow) onShow(pnl);
        });
        if (remember) {
          const opt = select.selectedOptions[0];
          try { localStorage.setItem(store + '-ch', opt && opt.dataset.path ? opt.dataset.path : ''); } catch {}
        }
      };
      box.querySelectorAll('.ch-select').forEach(sel => sel.addEventListener('change', () => pick(sel)));
      let savedCh = null;
      try { savedCh = localStorage.getItem(store + '-ch'); } catch {}
      const opt = savedCh && [...box.querySelectorAll('.ch-select option')].find(o => o.dataset.path === savedCh);
      if (opt) {
        // Reopen the remembered chapter inside its own text's tab.
        const sel = opt.closest('select');
        const tab = tabs.find(t => t.getAttribute('aria-controls') === sel.closest('.note-panel').id);
        if (tab) show(tab, false);
        sel.value = opt.value;
        pick(sel, false);
      }
    };
    wireBox(root.querySelector('.acct-mynotes'), 'ss-notes');
    wireBox(root.querySelector('.acct-favs'), 'ss-favs', fillFavVerses);
    root.querySelectorAll('.acct-again').forEach(btn => btn.addEventListener('click', async () => {
      const g = groups.get(btn.dataset.key);
      if (!g) return;
      const cycle = g.done.length + 1;
      if (!confirm(`Record reading ${cycle} of ${g.label} as finished on ${fmt(g.lastTs) || 'today'}, and start reading ${cycle + 1}?\n\nThe ✓ studied marks for ${g.label} will be cleared. Your bookmarks, notes and ribbons stay.`)) return;
      btn.disabled = true;
      try {
        const done = [...g.done, { cycle, finished: g.lastTs || Timestamp.now() }];
        await setDoc(userRef(user.uid), { readings: { [g.key.replace(/\//g, '|')]: done } }, { merge: true });
        const batch = writeBatch(db);
        for (const p of g.pages) batch.set(pageRef(user.uid, p.path), { studied: false }, { merge: true });
        await batch.commit();
        renderSignedIn(user);
      } catch (e) { btn.disabled = false; alert(friendly(e)); }
    }));
    adminPanel(root.querySelector('.acct-admin'));
    checkStudier();                                 // shows the Tracker button for study members
  }

  onAuthStateChanged(auth, user => {
    UI.setSignedIn(user);
    if (user && signingUp) return;   // the sign-up form finishes setting up the account itself
    if (user) renderSignedIn(user); else renderSignedOut();
  });
}

let signingUp = false;        // true while the sign-up form creates the account
let pendingAnnounce = null;   // chosen on the sign-up form, applied when the user record is created

async function ensureUser(user) {
  const ref = userRef(user.uid);
  const snap = await getDoc(ref);
  if (snap.exists()) return snap.data();
  const data = { name: user.displayName || '', email: user.email || '', announcements: !!pendingAnnounce, created: serverTimestamp() };
  await setDoc(ref, data);
  if (pendingAnnounce) await setAnnouncements(user, true);
  pendingAnnounce = null;
  return data;
}

async function setAnnouncements(user, on) {
  await setDoc(userRef(user.uid), { announcements: on }, { merge: true });
  const sref = doc(db, 'subscribers', user.uid);
  if (on) await setDoc(sref, { email: user.email || '', name: user.displayName || '', at: serverTimestamp() });
  else await deleteDoc(sref);
}

async function deleteAccount(user, pages) {
  if (!confirm('Delete your account? Your bookmarks, progress and notes will be erased permanently. This cannot be undone.')) return;
  try {
    const batch = writeBatch(db);
    for (const p of pages) batch.delete(pageRef(user.uid, p.path));
    batch.delete(doc(db, 'subscribers', user.uid));
    batch.delete(userRef(user.uid));
    await batch.commit();
    await deleteUser(user);
    alert('Your account has been deleted.');
  } catch (e) {
    alert(friendly(e));
  }
}

// Site owner only (Firestore rules allow just the owner to list subscribers): download the
// announcements list as a spreadsheet (CSV).
async function adminPanel(el) {
  let snap;
  try { snap = await getDocs(collection(db, 'subscribers')); } catch { return; }
  const rows = snap.docs.map(d => d.data()).sort((a, b) => (a.at?.seconds || 0) - (b.at?.seconds || 0));
  UI.markOwner && UI.markOwner();
  // The owner sends the announcements, so no "Email me when new chapters are released" for her.
  const mine = el.closest('.acct-small-row')?.querySelector('.acct-small');
  mine?.querySelectorAll('.acct-check, .acct-saved').forEach(x => x.remove());
  // Everything for the site owner sits in one folded "Admin" box at the end of the page (owner's
  // request), so the page itself shows only her own reading: notes, bookmarks, progress. Open/closed
  // is remembered in this browser.
  const panel = document.createElement('details');
  panel.className = 'acct-admin-panel';
  try { panel.open = localStorage.getItem('ss-admin-open') === '1'; } catch {}
  panel.addEventListener('toggle', () => { try { localStorage.setItem('ss-admin-open', panel.open ? '1' : '0'); } catch {} });
  panel.innerHTML = `<summary>Admin <span class="acct-count">only you see this</span></summary>
    <div class="acct-admin-body"><section class="acct-section acct-small"><h2>Announcements</h2>
    <p>Announcements list: <strong>${rows.length}</strong> reader${rows.length === 1 ? '' : 's'} opted in.</p>
    <button type="button" class="acct-secondary">Download list (CSV)</button>
    <button type="button" class="acct-secondary acct-mail-open">Email the readers about new pages…</button>
    <div class="acct-mail" hidden></div></section></div>`;
  (el.closest('.acct-small-row') || el).after(panel);
  mailComposer(panel.querySelector('.acct-mail-open'), panel.querySelector('.acct-mail'), rows);
  panel.querySelector('button').addEventListener('click', () => {
    const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
    const csv = 'Name,Email,Joined\r\n' + rows.map(r => [r.name, r.email, r.at ? new Date(r.at.seconds * 1000).toISOString().slice(0, 10) : ''].map(q).join(',')).join('\r\n');
    const a = Object.assign(document.createElement('a'), {
      href: URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' })),
      download: 'samskrita-svadhyaya-announcements.csv',
    });
    a.click();
  });
  membersPanel(panel.querySelector('.acct-admin-body > section'));
}

// Site owner: "Email the readers about new pages…" - lists the most recently changed pages (from
// sitemap.xml), she ticks the new ones, and it opens a Gmail draft with every subscriber in BCC
// and the ticked pages as links. She reads it and presses Send herself. Pages already put in an
// email are remembered in this browser (localStorage ss-announced) and start unticked.
function mailComposer(btn, box, rows) {
  const emails = [...new Set(rows.map(r => (r.email || '').trim()).filter(Boolean))];
  let sent = [];
  try { sent = JSON.parse(localStorage.getItem('ss-announced') || '[]'); } catch {}
  // Emailed pages are kept in Firestore config/announced {urls} (owner only), so every device
  // agrees; localStorage is the fallback until the new rules are published.
  const aref = doc(db, 'config', 'announced');
  btn.addEventListener('click', async () => {
    if (!box.hidden) { box.hidden = true; return; }
    box.hidden = false;
    try { const snap = await getDoc(aref); if (snap.exists()) sent = [...new Set([...sent, ...(snap.data().urls || [])])]; } catch {}
    if (!emails.length) { box.innerHTML = '<p class="acct-fine">No readers have opted in yet.</p>'; return; }
    box.innerHTML = '<p class="acct-fine">Finding the latest pages…</p>';
    let pages = [];
    try {
      // pages-added.json (seo.py): the day each page FIRST went on the site, so edits don't count.
      const added = await (await fetch(BASE + 'pages-added.json', { cache: 'no-cache' })).json();
      pages = Object.entries(added).map(([path, day]) => ({ url: BASE + path, day }))
        // Only the texts that still get new pages (owner, 2026-12-07): add a folder here if that changes.
        .filter(p => /^(bhagavad-geeta|eclectic-collection)\/[^/]+\/$/.test(p.url.slice(BASE.length)))
        .filter(p => p.day >= new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10))   // added in the last 7 days
        .filter(p => !sent.includes(p.url))                   // already put in an email: gone from the list
        .sort((a, b) => b.day.localeCompare(a.day));
      await Promise.all(pages.map(async p => {
        try {
          const h = await (await fetch(p.url)).text();
          p.title = (h.match(/<title>([^<]*)<\/title>/) || [, p.url])[1].replace(/\s*\|\s*Samskrita Svadhyaya\s*$/, '').split(' — ')[0].replace(/&amp;/g, '&').replace(/&#39;|&#x27;/g, "'").replace(/&quot;/g, '"');
        } catch { p.title = p.url; }
      }));
    } catch { box.innerHTML = '<p class="acct-fine">Could not read the list of pages. Try again in a moment.</p>'; return; }
    if (!pages.length) { box.innerHTML = '<p class="acct-fine">No new pages since your last email.</p>'; return; }
    box.innerHTML = `<p class="acct-fine">Tick the pages to announce (pages added in the last 7 days, newest first):</p>
      <ul class="acct-mail-list">${pages.map((p, i) => `<li><label><input type="checkbox" data-i="${i}">
        ${esc(p.title)} <span class="acct-fine">${esc(p.day)}</span></label></li>`).join('')}</ul>
      <label class="acct-fine">Send from (Gmail address, or its account number - 0, 1, 2…): <input type="text" class="acct-mail-from" size="30"></label><br>
      <button type="button" class="acct-secondary acct-mail-go">Open the email in Gmail (${emails.length} reader${emails.length === 1 ? '' : 's'} in BCC)</button>
      <br><button type="button" class="acct-secondary acct-mail-clear">I've sent the email - clear the list</button>
      <p class="acct-fine">Gmail opens a draft in a new tab; check it, then press Send. The address above must be signed in to Gmail in this browser (add it with “Add another account” in Gmail if needed).</p>`;
    const from = box.querySelector('.acct-mail-from');
    try { from.value = localStorage.getItem('ss-mail-from') || auth.currentUser?.email || ''; } catch { from.value = auth.currentUser?.email || ''; }
    // After sending: count every listed page as done (cleared on every device).
    box.querySelector('.acct-mail-clear').addEventListener('click', () => {
      sent = [...new Set([...sent, ...pages.map(p => p.url)])].slice(-200);
      try { localStorage.setItem('ss-announced', JSON.stringify(sent)); } catch {}
      setDoc(aref, { urls: sent, updated: serverTimestamp() }).catch(() => {});
      box.innerHTML = '<p class="acct-fine">List cleared. New pages will appear here once they are added.</p>';
    });
    box.querySelector('.acct-mail-go').addEventListener('click', () => {
      const picked = [...box.querySelectorAll('input:checked')].map(c => pages[+c.dataset.i]);
      if (!picked.length) { alert('Tick at least one page.'); return; }
      const body = `Namaste,\n\nNew on Samskrita Svadhyaya:\n\n${picked.map(p => `• ${p.title}\n  ${p.url}`).join('\n\n')}\n\nHappy reading!\n\n—\nYou are receiving this because you ticked “Email me when new chapters are released”. To stop, untick it on your Account page: ${BASE}account/`;
      const su = picked.length === 1 ? `New on Samskrita Svadhyaya: ${picked[0].title}` : 'New on Samskrita Svadhyaya';
      const sender = from.value.trim();
      try { localStorage.setItem('ss-mail-from', sender); } catch {}
      // /mail/u/<address>/ makes Gmail open the draft in that account (it must be signed in in this browser).
      const url = 'https://mail.google.com/mail/' + (sender ? 'u/' + (/^\d+$/.test(sender) ? sender : encodeURIComponent(sender)) + '/' : '') + '?' + (sender && !/^\d+$/.test(sender) ? 'authuser=' + encodeURIComponent(sender) + '&' : '') + 'view=cm&fs=1&bcc=' + encodeURIComponent(emails.join(','))
        + '&su=' + encodeURIComponent(su) + '&body=' + encodeURIComponent(body);
      window.open(url, '_blank', 'noopener');
      // The list stays until she presses "I've sent the email - clear the list".
    });
  });
}

// Site owner: who gets the study features (tracker, cycle-aware "Mark as studied"). The list is
// config/members { emails: [...] }; firestore.rules lets only the site owner read or change it,
// and treats every address on it as a study member (each with their own tracker).
async function membersPanel(after) {
  const ref = doc(db, 'config', 'members');
  const box = document.createElement('section');
  box.className = 'acct-section acct-members';
  after.after(box);
  let emails = [];
  try {
    const snap = await getDoc(ref);
    emails = (snap.exists() && Array.isArray(snap.data().emails)) ? snap.data().emails : [];
  } catch {
    box.innerHTML = `<h2>Study members</h2><p class="acct-fine">To manage study members here, the new Firebase rules need to be published first.</p>`;
    return;
  }
  const render = (msg = '') => {
    box.innerHTML = `<h2>Study members <span class="acct-count">${emails.length}</span></h2>
      <p class="acct-fine">These accounts get the study tracker and “Mark as studied · Cycle”, each with their own tracker. They need to sign in with this email address (Google sign-in, or a confirmed email).</p>
      ${emails.length ? `<ul class="acct-list members-list">${emails.map(e => `<li><span>${esc(e)}</span>
        <button type="button" class="acct-link acct-danger" data-email="${esc(e)}">Remove</button></li>`).join('')}</ul>` : ''}
      <form class="members-add">
        <input type="email" required placeholder="name@gmail.com" aria-label="Email address to add" autocomplete="off">
        <button type="submit" class="acct-secondary">Add</button>
        <span class="members-msg" aria-live="polite">${esc(msg)}</span>
      </form>`;
    const save = async (list, done) => {
      box.querySelectorAll('button, input').forEach(x => { x.disabled = true; });
      try {
        await setDoc(ref, { emails: list, updated: serverTimestamp() });
        emails = list;
        render(done);
      } catch (e) { render('Not saved — ' + friendly(e)); }
    };
    box.querySelector('form').addEventListener('submit', e => {
      e.preventDefault();
      const v = box.querySelector('input').value.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) { box.querySelector('.members-msg').textContent = 'Please enter an email address.'; return; }
      if (emails.includes(v)) { box.querySelector('.members-msg').textContent = 'Already on the list.'; return; }
      save([...emails, v], `Added ${v}.`);
    });
    box.querySelectorAll('[data-email]').forEach(b => b.addEventListener('click', () => {
      if (!confirm(`Remove ${b.dataset.email} from the study members? Their tracker is kept, but they won't see it until added again.`)) return;
      save(emails.filter(x => x !== b.dataset.email), `Removed ${b.dataset.email}.`);
    }));
  };
  render();
}

// ---------------------------------------------------------------- study tracker (site owner only)
// tracker/: one table per text (Sundarakanda with KK 66-67, Narayaneeyam, Shrimad Bhagavatam),
// one column per cycle. Saved in the owner's own user document:
//   users/{uid}.tracker[textKey] = { cycles: N, cells: { "<chapter path>~<cycle>": "YYYY-MM-DD" | "done" | "" } }
// The page is only shown to the site owner and the study members (checkStudier); each has their own tracker.
function trackerPage() {
  const root = document.getElementById('tracker-app');
  let texts = [];
  try { texts = JSON.parse(document.getElementById('tracker-data')?.textContent || '[]'); } catch {}
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };   // local date
  const nice = v => {
    if (!v || v === 'done') return v === 'done' ? 'Done' : '';
    const d = new Date(v + 'T12:00:00');
    return isNaN(d) ? v : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  };

  async function load(user) {
    if (!(await checkStudier())) {                                   // owner + study members only
      // Say which account this is (the usual reason: signed in with a different address,
      // or an email/password account whose address isn't confirmed yet).
      root.innerHTML = `<p class="acct-empty">This page is private.</p>
        <p class="acct-fine">You're signed in as <strong>${esc(user.email || '')}</strong>${user.emailVerified ? '' : ' (email address not confirmed yet)'}.</p>`;
      try { sessionStorage.removeItem('ss-study'); } catch {}      // check again on the next visit
      return;
    }
    const snap = await getDoc(userRef(user.uid));
    const tracker = (snap.exists() && snap.data().tracker) || {};
    let active = 0;
    try { active = Math.max(0, texts.findIndex(t => t.key === localStorage.getItem('ss-tracker-tab'))); } catch {}
    // A tab may have been saved with only some fields (e.g. a new cycle before any ticks).
    const data = k => {
      const d = (tracker[k] = tracker[k] || {});
      d.cells = d.cells || {};
      d.cycles = Math.max(1, +d.cycles || 1);
      return d;
    };
    // Ticking the last empty chapter of the latest cycle starts the next cycle automatically.
    const saveCell = (k, cell, value) => {
      const d = data(k);
      d.cells[cell] = value;
      const rows = texts.find(x => x.key === k)?.rows || [];
      const c = +cell.split('~').pop();
      const next = value && c === d.cycles && rows.length && rows.every(r => d.cells[`${r.id}~${c}`]);
      if (next) d.cycles = c + 1;
      return setDoc(userRef(user.uid), { tracker: { [k]: { cells: { [cell]: value }, ...(next ? { cycles: c + 1 } : {}) } } }, { merge: true });
    };

    // A tab that groups several trackers (the Bhagavatam's Cantos) opens on the one used last.
    const lastIn = tab => {
      let k = null; try { k = localStorage.getItem('ss-tracker-sub-' + tab); } catch {}
      const i = texts.findIndex(x => x.tab === tab && x.key === k);
      return i >= 0 ? i : texts.findIndex(x => x.tab === tab);
    };
    function render() {
      const t = texts[active];
      if (t.tab) try { localStorage.setItem('ss-tracker-sub-' + t.tab, t.key); } catch {}
      const d = data(t.key);
      const cyc = [];
      for (let c = d.cycles; c >= 1; c--) cyc.push(c);              // newest first, like the sheet
      const doneIn = c => t.rows.filter(r => d.cells[`${r.id}~${c}`]).length;
      root.innerHTML = `
        <div class="note-tabs tr-tabs" role="tablist">${texts.map((x, i) => [x, i]).filter(([x, i]) => !x.tab || texts.findIndex(y => y.tab === x.tab) === i).map(([x, i]) =>
          `<button type="button" class="note-tab" role="tab" aria-selected="${x.tab ? x.tab === t.tab : i === active}" data-i="${x.tab && x.tab === t.tab ? active : (x.tab ? lastIn(x.tab) : i)}">${esc(x.tab || x.title)}</button>`).join('')}</div>
        ${t.tab ? `<div class="tr-subtabs" role="tablist">${texts.map((x, i) => x.tab === t.tab
          ? `<button type="button" class="tr-subtab" role="tab" aria-selected="${i === active}" data-i="${i}">${esc(x.title)}</button>` : '').join('')}</div>` : ''}
        <div class="tr-actions">
          <button type="button" class="acct-secondary tr-new">+ New cycle</button>
          <button type="button" class="acct-link tr-set">Set number of cycles</button>
        </div>
        ${t.note ? `<details class="tr-note"><summary>${esc(t.note_title || 'Notes')}</summary><div class="tr-note-body">${t.note}</div></details>` : ''}
        <div class="tr-scroll"><table class="tr-table">
          <thead><tr><th class="tr-no">No.</th><th class="tr-name">Name</th><th class="tr-sh">Shlokas</th>
            ${cyc.map(c => `<th class="tr-cyc">Cycle ${c}<span>${doneIn(c)} / ${t.rows.length}</span></th>`).join('')}</tr></thead>
          <tbody>${t.rows.map(r => `<tr><td class="tr-no">${esc(r.no)}</td>
            <td class="tr-name">${r.nolink ? esc(r.name) : `<a href="${esc(BASE + (r.href || r.id) + '/')}">${esc(r.name)}</a>`}</td><td class="tr-sh">${esc(String(r.shlokas))}</td>
            ${cyc.map(c => { const v = d.cells[`${r.id}~${c}`] || '';
              return `<td class="tr-cell${v ? ' is-done' : ''}"><button type="button" data-cell="${esc(r.id)}~${c}" title="${v ? 'Done ' + esc(nice(v)) + ' — click to change' : 'Mark done'}">${v ? '✓ ' + esc(nice(v)) : '·'}</button></td>`; }).join('')}
          </tr>`).join('')}</tbody></table></div>
        <div class="tr-editor" hidden><span class="tr-ed-title"></span>
          <input type="date" max="${today()}"> <button type="button" class="acct-secondary tr-ed-save">Save</button>
          <button type="button" class="acct-link tr-ed-done">Done (no date)</button>
          <button type="button" class="acct-link acct-danger tr-ed-clear">Clear</button>
          <button type="button" class="acct-link tr-ed-close">Close</button></div>`;

      root.querySelectorAll('.tr-tabs .note-tab, .tr-subtabs .tr-subtab').forEach(b => b.addEventListener('click', () => {
        active = +b.dataset.i; try { localStorage.setItem('ss-tracker-tab', texts[active].key); } catch {}
        render();
      }));
      // "+ New cycle" asks on the page itself (no browser pop-up, which some browsers block).
      root.querySelector('.tr-new').addEventListener('click', () => {
        const bar = root.querySelector('.tr-actions');
        bar.innerHTML = `<span class="tr-ask">Start cycle ${d.cycles + 1} of ${esc(t.tab ? t.tab + ' ' + t.title : t.title)}?</span>
          <button type="button" class="acct-secondary tr-yes">Start cycle ${d.cycles + 1}</button>
          <button type="button" class="acct-link tr-no">Cancel</button> <span class="tr-err" aria-live="polite"></span>`;
        bar.querySelector('.tr-no').addEventListener('click', render);
        bar.querySelector('.tr-yes').addEventListener('click', async e => {
          e.target.disabled = true;
          try {
            await setDoc(userRef(user.uid), { tracker: { [t.key]: { cycles: d.cycles + 1 } } }, { merge: true });
            d.cycles += 1;
            render();
          } catch (err) {
            bar.querySelector('.tr-err').textContent = 'Couldn’t save — ' + friendly(err);
            e.target.disabled = false;
          }
        });
        bar.querySelector('.tr-yes').focus();
      });
      // "Set number of cycles": jump straight to cycle N (e.g. someone already on their fourth
      // reading), optionally marking every chapter "Done" in the earlier cycles (empty cells only).
      root.querySelector('.tr-set').addEventListener('click', () => {
        const bar = root.querySelector('.tr-actions');
        bar.innerHTML = `<label class="tr-ask">Number of cycles for ${esc(t.tab ? t.tab + ' ' + t.title : t.title)}:
            <input type="number" class="tr-n" min="1" max="50" value="${d.cycles}"></label>
          <label class="tr-ask tr-fill-label"><input type="checkbox" class="tr-fill">
            <span class="tr-fill-text"></span></label>
          <button type="button" class="acct-secondary tr-yes">Save</button>
          <button type="button" class="acct-link tr-no">Cancel</button> <span class="tr-err" aria-live="polite"></span>`;
        const inp = bar.querySelector('.tr-n'), fill = bar.querySelector('.tr-fill'), err = bar.querySelector('.tr-err');
        const fillLabel = bar.querySelector('.tr-fill-label');
        const upd = () => {
          const n = Math.floor(+inp.value || 0);
          fillLabel.hidden = !(n >= 2);
          bar.querySelector('.tr-fill-text').textContent = n === 2
            ? 'Mark every chapter as done in Cycle 1'
            : `Mark every chapter as done in Cycles 1–${n - 1}`;
        };
        inp.addEventListener('input', upd);
        upd();
        bar.querySelector('.tr-no').addEventListener('click', render);
        bar.querySelector('.tr-yes').addEventListener('click', async e => {
          const n = Math.floor(+inp.value || 0);
          if (!(n >= 1 && n <= 50)) { err.textContent = 'Please enter a number from 1 to 50.'; return; }
          // Fewer cycles only if the columns that would go have no ticks.
          for (let c = n + 1; c <= d.cycles; c++) {
            if (t.rows.some(r => d.cells[`${r.id}~${c}`])) {
              err.textContent = `Cycle ${c} has ticks — clear them first, or keep at least ${c} cycles.`;
              return;
            }
          }
          const cells = {};
          if (fill.checked && n >= 2) {
            for (let c = 1; c < n; c++) for (const r of t.rows) {
              const k = `${r.id}~${c}`;
              if (!d.cells[k]) cells[k] = 'done';
            }
          }
          e.target.disabled = true;
          try {
            await setDoc(userRef(user.uid), { tracker: { [t.key]: { cycles: n, ...(Object.keys(cells).length ? { cells } : {}) } } }, { merge: true });
            d.cycles = n;
            Object.assign(d.cells, cells);
            render();
          } catch (x) {
            err.textContent = 'Couldn’t save — ' + friendly(x);
            e.target.disabled = false;
          }
        });
        inp.focus();
        inp.select();
      });
      // Cell editor: empty cell -> done today; filled cell -> change date / done without date / clear.
      const ed = root.querySelector('.tr-editor');
      let editing = null;
      const closeEd = () => { ed.hidden = true; editing = null; };
      root.querySelectorAll('.tr-cell button').forEach(b => b.addEventListener('click', async () => {
        const cell = b.dataset.cell, v = d.cells[cell] || '';
        if (!v) {
          b.disabled = true;
          try { await saveCell(t.key, cell, today()); } catch (err) { alert(friendly(err)); }
          return render();
        }
        editing = cell;
        const r = t.rows.find(x => cell.startsWith(x.id + '~'));
        ed.querySelector('.tr-ed-title').textContent = `${r ? r.no + ' ' + r.name : ''} — Cycle ${cell.split('~').pop()}:`;
        ed.querySelector('input').value = v === 'done' ? '' : v;
        ed.hidden = false;
        ed.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }));
      const editTo = async value => {
        if (!editing) return;
        try { await saveCell(t.key, editing, value); } catch (err) { alert(friendly(err)); }
        closeEd(); render();
      };
      ed.querySelector('.tr-ed-save').addEventListener('click', () => editTo(ed.querySelector('input').value || 'done'));
      ed.querySelector('.tr-ed-done').addEventListener('click', () => editTo('done'));
      ed.querySelector('.tr-ed-clear').addEventListener('click', () => editTo(''));
      ed.querySelector('.tr-ed-close').addEventListener('click', closeEd);
    }
    render();
  }

  onAuthStateChanged(auth, user => {
    UI.setSignedIn(user);
    if (!user) { root.innerHTML = `<p class="acct-empty">This page is private. <a href="${BASE}account/">Sign in</a></p>`; return; }
    load(user).catch(e => { root.innerHTML = `<p class="acct-msg error">${esc(friendly(e))}</p>`; });
  });
}

// ---------------------------------------------------------------- start
if (UI.isTrackerPage) {
  trackerPage();
} else if (UI.isAccountPage) {
  accountPage();
} else {
  let started = false;
  onAuthStateChanged(auth, user => {
    UI.setSignedIn(user);
    if (!user) { UI.renderSignedOut(); return; }
    if (started) return;
    started = true;
    checkStudier();                                 // study members get the Tracker button on any page
    if (UI.studyBar) readingPage(user);
    markIndex(user).catch(() => {});
    // (home-page "Continue where you left off" box removed at the owner's request 2026-11-20: the
    // Account page has the same - continue, where I stopped, bookmarks. homeContinue() kept for a revert.)
  });
}
