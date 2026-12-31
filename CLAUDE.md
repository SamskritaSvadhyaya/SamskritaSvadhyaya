# Samskrita Svadhyaya

Static site of Sanskrit texts, published with GitHub Pages.

- Repo: https://github.com/SamskritaSvadhyaya/SamskritaSvadhyaya (PUBLIC), branch `main`
- Live: https://samskritasvadhyaya.github.io/SamskritaSvadhyaya/
- Source material: Google Docs in the user's Google Drive (via the claude.ai Google Drive
  connector — needs `/login` with the claude.ai account; it does not load through the AMD gateway).

## Rules

- **No Claude attribution** in commits or PRs: no `Co-Authored-By: Claude` trailer, no
  "Generated with Claude Code" footer. The user has explicitly corrected this ("No co author").
- Push with `env -u GITHUB_TOKEN git push` (and `env -u GITHUB_TOKEN gh ...` for gh).
- Check `git status` before committing; descriptive commit messages.
- **Shlokas are tight couplets/blocks**: each shloka's lines go in one centred `<p>` joined
  with `<br>` (no paragraph gap between its lines). `gdoc_to_body.py` does this on every
  Drive import (`join_dhyana` → `join_verses`). For any other source (.docx via pandoc or a
  hand converter), run the body through `gdoc_to_body.join_dhyana()` before `build.py page`.
  It is safe to re-run on existing pages; text must be unchanged apart from `<p>`/`<br>`.

## Layout

- `texts.json` — manifest. Top-level entries: `raghuvamsha` (work), `ganapati-atharvashirsha`
  (text), `thestoryofhanuman` (parent: Kishkindhakanda/Sundarakanda/Yuddhakanda sargas (Yuddhakanda keeps the URL slug `yudhdhakanda` - its old spelling - so links, bookmarks and notes keep working)),
  `shrimad-bhagavatam-canto-10` (parent: `book-1` पूर्वार्धः ch-1–49, `book-2` उत्तरार्धः
  ch-50–90; Drive folders "Book1 - …" / "Book2 - …" under "Shrimad Bhagavatam Canto 10", docs
  "श्रीमद्भागवतमहापुराणम् Ch.N", being renamed to "SB-10.N <English title>" like the other Cantos; import-drive.py accepts both), `narayaneeyam` (work), `eclectic-collection` (work), `bhagavad-geeta` (work, `ch-N`).
  `shrimad-bhagavatam-canto-1` (work, `ch-N`, added 2026-12-10 with ch-1 at the owner's request; listed just before
  Canto 10): the owner's study docs "SB-1.N <title>" (folder "Shrimad Bhagavatam Canto 1" under "Shrimad Bhagavatam
  Cantos 1 - 12"); import-drive.py pattern takes the title as the description. Add the next chapter by hand
  (download + `PYTHONUTF8=1 python import-drive.py <json>`) when the owner says it is ready: the phone button never
  adds new SB-1.N chapters (OTHER_CANTO skips docs not yet on the site) but does update chapters already on it.
  Before publishing, the owner wanted Goswami's (Gita Press, copyrighted) simple meanings replaced by her own -
  she chose to publish 1.1 while still revising some; offer the comparison check, don't block.
  `shrimad-bhagavatam-mahatmya` (work, `ch-N` 1-6, added 2026-12-11 with ch-5 at the owner's request; listed just before
  Canto 1, in the "Shrimad Bhagavatam" home folder): docs "SB-Mahatmya.N <title>" (folder "Mahatmya" under "Shrimad
  Bhagavatam Cantos 1 - 12"); same rules as Canto 1 (add a chapter by hand when she says; phone button only updates
  chapters already on the site). Tracker rows keep ids `sb/0.N` (key `sb-mahatmya`); trackerSlot and the Account page map them.
- **Home-page folder "Shrimad Bhagavatam"** (owner's request 2026-12-10): build.py `GROUPS` puts Canto 1 and Canto 10
  under one home tile -> landing page `shrimad-bhagavatam/` (built by `build.py home`, in the sitemap via seo.py). The
  Cantos stay top-level texts.json entries with their OWN addresses (notes, tracker, links unchanged); only their
  index-page back link points to the folder (`top_crumb`). A new Canto on the site: add its slug to `members`.
- `ramayana/` — redirect-only stubs (one per page) sending old `/ramayana/...` links to
  `/thestoryofhanuman/...` (renamed 2026-11-01). Not built by `build.py`; if pages are added under
  `thestoryofhanuman/`, no stub is needed.
- `build.py` — `page`, `set-work` (`--note file.html` adds a preamble), `set-parent`,
  `work-index`, `parent-index`, `home`.
- **`import-drive.py <download.json>`** — the standard way to (re-)upload one chapter from Drive:
  works out the target from the doc title (Dashaka N / Sundarakanda Sarga N / KK - Sarga N /
  Yuddhakanda - Sarga N; since 2026-12-27 the owner names them "SK - N <description>", "KK - N <description>",
  "YK - N <description>" - both styles are accepted), replaces the old page, refreshes the name (Narayaneeyam: the dashaka name from the doc
  title, shown under the "Dashaka N" heading) and description from the doc, rebuilds indexes, home, SEO and sitemap. `--dry-run` shows
  what would change. Refuses withheld dashakas (release first) and unknown docs. Keep scratch
  files (diffs, staging) OUT of the repo — `*.diff` is gitignored after strays got published.
- **Google Docs are the master copy.** Each page made from a doc records it in texts.json (`doc` =
  Doc id, `synced` = UTC time the page was last made from it); `build.py home` (`doc_meta`) writes
  `<meta name="ss-doc">` into the page and account.js shows the owner (only) an "↗ Edit in Google Doc"
  link in the study bar. Docs are shared with named people only, so the ids are harmless in public.
  **"Update everything"**: list the docs (Drive folders, `search_files` parentId + modifiedTime ->
  JSON), `python sync-status.py <listing.json>` prints the pages whose doc changed since `synced`;
  re-import each. ALWAYS put the doc's `"id"` in the download JSON you hand to import-drive.py (it
  passes `--doc`, which refreshes `synced`); for pages built by hand use `build.py page ... --doc <id>`.
  import-drive.py handles Narayaneeyam, Sundarakanda, KK, Yuddhakanda ("Yuddhakanda - Sarga N [...]"; old spelling Yudhdhakanda also matches),
  Bhagavatam and Bhagavad Geeta ("BG-N <yoga>"); NEW chapters of every one of these are allowed
  (within each work's number range, NEW_CHAPTERS_OK). Raghuvamsha (new sargas too: update-website.py),
  the Kavyakusumanjali (eclectic-collection) sarga and Ganapati are rebuilt by hand; "KK-Sarga N" (no space before the
  hyphen, the Kavyakusumanjali copies) is refused unless N = 28, so it never lands in Kishkindhakanda.
  A brand-new TEXT or kanda (new folder) is not automatic yet - the owner tells Claude.
- **`update-website.py` — the owner's one-click updater** (desktop shortcut "Update website" runs it with
  pythonw): she downloads a doc via File -> Download -> Web page (.html, zipped), picks the zip(s) in the
  window; the doc is recognised by the FILE NAME (= doc title, " (1)" suffixes ignored) and routed to
  import-drive.py, or by hand-coded rules for Raghuvamsha sargas, the Eclectic KK Sarga 28, Ganapati,
  "Geeta Themes", any Kavyakusumanjali piece whose doc title = its page title (texts.json eclectic-collection chapter `title`; updates only, a NEW piece is added by Claude) and "Disclaimer and Credits" (converter reproduces `_disclaimer_body.html` exactly);
  then `build.py home`, git pull/commit/push. Refuses to start if the folder has uncommitted changes;
  on any error it resets the folder (nothing published). **So never leave uncommitted work in the site folder
  at the end of a turn** (it blocked her button once, 2026-12): publish it, or keep long work on a branch / in the scratchpad;
  the refusal lists the files. CLI: `python update-website.py FILE... --no-publish`.
  The browser zip has no doc id: import-drive.py then keeps the chapter's known `doc` (synced refreshed).
  Keep it working when adding texts/patterns. Her plain-English guide is the Google Doc
  "How to update the website without Claude".
- **Phone button "Update website"** (`.github/workflows/update-website.yml`, run from the GitHub app: Actions ->
  Update website -> Run workflow; tick "Only show which docs changed" for a check without publishing):
  `drive-update.py` signs in to Drive as a Google service account (JSON key in the repo secret
  `GDRIVE_SA_KEY`; the owner shares her Drive folders with that account's email as Viewer), lists every doc
  it can see, re-imports each one edited since `drive-sync.json` (doc id -> modifiedTime handled) or, for
  chapters, since texts.json `synced`, through update-website.py's `update_one` (same routing as the laptop
  button; the doc id is passed in), skips docs it doesn't recognise, runs `build.py home`; the workflow
  commits (no attribution), pushes and requests a Pages build. It publishes EVERY doc edited since its page
  was made. NEW chapters only with the tick-box "Also add new chapters" (env SS_ALLOW_NEW; otherwise it sets
  SS_NO_NEW_CHAPTERS, which import-drive.py and update-website.py's Raghuvamsha rule obey), never from a
  doc without any ॥ (empty BG-N docs; Google's export may write it as `&#2405;`, so the check unescapes),
  study docs of other Bhagavatam Cantos ("SB-N.M ...", N != 10, and "SB-Mahatmya.N ...", folder "Shrimad Bhagavatam Cantos 1 - 12") are ignored entirely (OTHER_CANTO),
  and only from a Drive folder that already holds a page's doc (notes and stray copies elsewhere never
  become chapters; the check lists these as "Possible NEW chapters").
  Skipped docs are not recorded, so they are checked again next time. Keep drive-sync.json committed.
- Shri Ganapati Atharvashirsha (standalone text, not handled by import-drive.py): Drive doc
  "Shri Ganapati Atharvashirsha" in folder "Shri Ganapati Collection". Update with
  `gdoc_to_body.py <json> <tmp-media>` then `build.py page --slug ganapati-atharvashirsha --title
  "Shri Ganapati Atharvashirsha" --title-sa "श्री गणपतिः अथर्वशीर्षः" --subtitle "" --body <file>`, then `build.py home`.
- Drive downloads sometimes arrive as a raw .html file instead of the usual JSON: wrap it as
  {"content": base64(html), "mimeType": "text/html", "title": "<doc title>"} before importing.
- `gdoc_to_body.py` — converts a Drive `download_file_content` (text/html export) result JSON
  into a page body, keeping colours, alignment, sizes.
- **Lists in docs are kept** (fixed 2026-12-25): gdoc_to_body.py used to skip bulleted/numbered list items (only p/h*/hr
  were read), so e.g. Narayaneeyam 93.3-93.8's numbered teachers never reached the page; 27 docs were re-imported. Items
  now become <ul>/<ol>; quiz.py appends a list that follows a Simple Meaning to that meaning.
- **No doc page headers/footers on the site**: gdoc_to_body.py skips Google's header/footer
  (the `<div>`s directly under `<body>` in the HTML export); they stay in the docs.
- **Doc comments never reach the site**: the export puts comment text in those same end `<div>`s
  (skipped) and a "[a]" link (`href="#cmnt1"`) in the text; gdoc_to_body.py, themes.py and the
  disclaimer converter drop those links. The owner may comment freely in her docs.
- **Invisible characters are removed** (owner's request 2026-12-18): build.py `strip_invisible` drops zero-width spaces,
  BOMs and word joiners everywhere, soft hyphens next to Devanagari, and zero-width (non-)joiners except right after a
  virama (there they choose how a conjunct is drawn). Applied to every new body (`clean_body`) and to all chapter pages on
  every `build.py home` (`strip_invisible_pages`, before quiz/verses read them). The docs still contain them; that's fine.
- **Plain English spelling, no diacritics** (owner's style): `plain_english.py` turns IAST letters into
  plain spelling (Raghuvaṃśa → Raghuvamsha, Kālidāsa → Kalidasa, Śrīla → Shrila; ś/ṣ → sh, ṛ → ri).
  gdoc_to_body.py applies it to every upload; `python plain_english.py` fixes the whole site.
- **No pictures anywhere on the site** (owner's decision 2026-11-09): `gdoc_to_body.py` drops every
  picture in a doc (`KEEP_IMAGES = False`), texts.json has no `image` fields, home/collection tiles
  show ॐ. If a doc has a picture that is really part of a sentence (e.g. a number pasted as an
  image), type it into the page as text. The only image file is `og-image.png` (SS monogram link preview since 2026-12-31, was ॐ; bump `?v=` in seo.py when it changes
  used by every page via seo.py — not shown on the site).
- `import-chapter.sh`, `import-all.sh`, `import-ramayana.sh`, `convert.sh` — importers.
- `import-narayaneeyam.sh <download-dir>` — imports all 100 dashakas. Re-running it republishes
  all 100 — run `release.py hold narayaneeyam --after <n>` afterwards.
- Previous / Next buttons at the bottom of every chapter page: `build.py home` (`chapter_nav`)
  rewrites a `<!-- chapter-nav -->` block after `</main>` on each chapter, in texts.json order,
  running on across a parent's works (Kishkindhakanda → Sundarakanda → Yuddhakanda; Book 1 →
  Book 2). Automatic for new/re-imported chapters; stable on re-runs.
  script.js builds from that block: fixed side arrows ‹ › (screens ≥1000px, hover label), a
  ‹ Previous · All · Next › row under the heading (narrower screens), and the ← / → keys.
- "Go to shloka" header link (script.js): Text → (Kanda/Book) → Chapter → Shloka dropdowns, from `verses.json`
  plus a Kanda/Book level for The Story of Hanuman and the Bhagavatam; chapters listed by number only
  (written by `build.py home` → `verse_index`: each chapter's printed shloka numbers ॥5.13.41॥;
  fetched only when opened, cache-busted by script.js `VERSES_VERSION`). Every shloka has a
  shareable link `<chapter>/#shloka-5.13.41` (opens there, briefly highlighted).
- Chapter descriptions: `build.py page` reads each chapter's subject line from its doc (the
  English line under the "Sundarakanda Sarga N" heading, e.g. "Hanuman crosses the ocean,
  reaches Lanka"), stores it as the chapter's `subject` in texts.json, and shows it under the
  page title and on the chapter card — always IN FULL (the user wants complete descriptions;
  never shorten them). A heading typed over two lines in the doc is joined. Narayaneeyam dashakas are titled
  "Dashaka N" with the doc title's name as the subject (import-drive passes `--subject`). Editing the line in the doc + re-importing updates it.
- `seo.py` — search metadata: descriptive `<title>`/description (work, chapter no., subject line
  from the page, Sanskrit name), canonical URL and link-preview tags in a `<!-- seo -->` block,
  plus `sitemap.xml` of all published pages. Runs automatically at the end of `build.py home`
  (so every build/release keeps it current); safe to run by hand. Sitemap URL for Google
  Search Console: https://samskritasvadhyaya.github.io/SamskritaSvadhyaya/sitemap.xml
- Sitemap `<lastmod>` = the day a page's own text (its `<main>`) last changed, kept in
  `sitemap-dates.json` (commit it) - design/version-stamp changes don't bump it, so Google keeps
  trusting the dates. `404.html` (noindex, absolute links) makes missing addresses return 404, not
  GitHub's 503 server error (which made Google slow its crawling).
- `googleeeb64c879486498d.html` — Google Search Console ownership file (property: URL prefix
  https://samskritasvadhyaya.github.io/SamskritaSvadhyaya/). Never delete or edit it; Google
  re-checks it periodically.
- Downloading many Drive docs in parallel: tool-result files finishing in the same millisecond
  overwrite each other — copy each result out right after download and verify none is missing.

## Themes (across texts)

`themes.py`: shlokas on one idea gathered across chapters AND texts (public pages at `themes/`;
the first address `bhagavad-geeta/themes/…` is rebuilt as redirect stubs). Source = the owner's
Google Doc "Geeta Themes" in the Bhagavad Geeta Drive folder: each theme is a heading (or a bold
line), optional intro lines and "This teaches:" bullets, then "Shlokas: …" (a list may run onto the
next line). Each number may carry a text label: BG (default; a bare number = Geeta), N (Narayaneeyam
32.4), SB (10.11.5 or 11.5), SK/KK/YK (YK = Yuddhakanda) (5.38.33 or 38.33; KK 28.x = the Kavyakusumanjali (eclectic-collection) sarga),
VR (any full Ramayana number), RV (Raghuvamsha), GA (Ganapati); an unlabelled number takes the
label before it on the same line; ranges "9.26-27". Update with `python themes.py import
<download.json>` (-> `themes.json`, commit it; prints "!" lines for unknown labels/odd numbers) then
`python build.py home` (verse_index runs first: themes find chapters through verses.json by the
printed-number prefix). Pages show each shloka + its "Simple meaning" paragraph, grouped by text,
linked to the chapter; shlokas of unpublished chapters are left out. Chapter pages of any text get
`<script id="shloka-themes">` (script.js shows "Theme: …", links via the header's home-link base).
"Themes" link: only the header button (every page); the home-page and Geeta-page links were removed at the owner's request.
The update button (update-website.py) accepts a doc titled "Geeta Themes" or "Themes".
No themes.json = no theme pages.
**Owner + study members only for now (owner's choice 2026-11-20; she may open it to everyone later)**: themes.py
`OWNER_ONLY = True` makes theme pages noindex + `<html class="owner-only-page">` and keeps them out of the
sitemap; script.js `THEMES_OWNER_ONLY = true` puts `ss-themes` on `<html>` only for the signed-in owner and
the study members (same list as the tracker: localStorage `ss-owner`/`ss-study`, markOwner/markStudy), and
style.css hides the header "Themes" button, the "Themes" links and the "Theme: …" lines (and blanks theme
pages: "This page is not available.") for everyone else. Soft hiding only — the files are still in the
public repo. To make Themes public: set both flags to false, `python build.py home`, commit.
**"+ Theme" button (site owner only)**: account.js `themeAdders` puts "+ Theme" under every numbered shloka
for the owner; it reads the Themes doc through the Google Docs API (token: a second Firebase app instance
"docs" + signInWithPopup with the documents scope, cached 50 min in sessionStorage `ss-docs-token`; the
reader sign-in is untouched) and appends "LABEL num" to the chosen theme's Shlokas line, or adds a new
numbered bold heading (+ optional quote) with a Shlokas line at the end of the doc (writeControl revision
guard). The doc stays the master copy; publishing is still "update themes" / the update button. Needs the
Google Docs API enabled in Google Cloud project samskrita-svadhyaya. THEMES_DOC id is in account.js.

## Work in progress note

`build.py home` → `progress_notes()`: works listed in `WORK_TOTALS` (`bhagavad-geeta`: 18, `shrimad-bhagavatam-canto-1`: 19) get
"N of TOTAL chapters so far — more are added as the study continues." above their chapter list (owner's
wording choice: no "soon"); it disappears once all chapters are on the site. Owner chose the Geeta, then added Canto 1 (2026-12-10).

## Chanting player (owner + study members only, 2026-12-12)

`chant.js` (loaded by script.js only on chapter pages for signed-in owner/study members, stamped `CHANT_JS_VERSION`)
adds a "♪ Chant" button where `audio/manifest.json` lists recordings for the page: plays each clip
`audio/<chapter path>/<clip>.mp3` (clip = `<ch>.dhyana` opening prayer, `<ch>.title` title lines, `<ch>.<n>` shloka incl.
its "… उवाच" line, `<ch>.end` colophon), highlights the shloka, then reads its "Simple meaning" with the device's
English voice (speechSynthesis; settings in localStorage `ss-chant`). `build.py home` (`audio_manifest`) writes the
manifest from the mp3s present. Recordings: Vāgdhenu (Prof. Prathosh A P, IISc, Apache-2.0; credit shown in the
player) via the owner's free Colab notebook (local copy `Documents/Chanting/Geeta_chanting_Vagdhenu.ipynb`, built
from the site's Geeta pages; output in her Drive "Chanting/bhagavad-geeta/ch-N"). Her laptop has no NVIDIA GPU, so
Vāgdhenu can't run locally; she pays for nothing (no Segmind). After a shloka is corrected: re-import the chapter,
rebuild the notebook data, she deletes that mp3 in Drive and re-runs, then copy the new mp3 into `audio/`.
The mp3s are public files in the repo (player hidden from others) - owner informed.
Player UI: two start buttons "♪ Chant" (chant only) / "♪ Chant + meaning"; ⚙ has Chant speed (audio playbackRate,
pitch kept) and Meaning speed (restarts the sentence); an Indian English device voice is preferred. While a shloka
plays, a faint underline follows the word being chanted, from `audio/<chapter>/timings.json` written by
`chant_timings.py <chant-text.json>` (pauses in the recording = line ends, syllable lengths inside a line; needs
numpy + soundfile, e.g. scratch kvenv; chant text = owner's `Documents/Chanting/geeta_chant_text.json`, the list the
notebook chanted). **Adding a chapter's recordings**: the owner zips the Drive "ch-N" folder to Downloads; check the
clip count against the chant text, copy the mp3s to `audio/bhagavad-geeta/ch-N/`, run chant_timings.py, then
`build.py home`, commit, push. Then record its English meanings: `python meaning_audio.py audio/bhagavad-geeta/ch-N`
(scratch kvenv; Kokoro voice hf_alpha = Indian woman, owner's choice 2026-12-12; writes `<clip>.en.mp3` +
`meanings.json`; re-run after a meaning is edited - only changed ones are re-recorded). The player plays the
recorded meaning ("Recorded Indian voice (all devices)", default under ⚙; works on iPhone, where the device voice
was silent) while the page text still matches meanings.json, else the device voice. build.py's manifest and
chant_timings.py skip `*.en.mp3`.
Meanings can be recorded BEFORE a chapter's chants (give the folder explicitly; every page meaning is recorded as
clip `<ch>.<n>`): Geeta ch 5-18 were recorded this way 2026-12-13 while Colab credits were out. A folder with only
`.en.mp3` files shows no player (the manifest lists chants only) until the chants are added.
**All 18 Geeta chapters chanted (2026-12-14).** Ch 8-18 + new ch 1-7 titles/endings were made on AMD Developer Cloud
(owner's credits; MI300X GPU Droplet, Quick Start Jupyter) with `Documents/Chanting/Geeta_chanting_Vagdhenu_AMD.ipynb`
(no git/torch on that image: downloads repos as zips, installs ROCm PyTorch, saves to chanting/, cell 7 zips per chapter,
then she downloads one all_chants.zip; settings EXTRA_IDS / REDO). Prose lines (meter "gadya": titles, colophons) get
`sps=0.34` (GADYA_SPS) - Vagdhenu's 0.26 swallowed syllables; colophons are split into 7 short padas ending with
"सर्वं श्रीकृष्णार्पणमस्तु" (on every page as its own centred line; chant.js `extra` highlights it with the colophon).
Keep geeta_chant_text.json in step with the notebook's data (chant_timings.py uses its padas). Destroy the Droplet after.
**Automatic re-recording** (owner's request 2026-12-13, she keeps revising meanings): `.github/workflows/record-meanings.yml`
runs after every push that changes a page (laptop button) and after every "Update website" run (phone button,
workflow_run, since GITHUB_TOKEN pushes trigger nothing): `meaning_audio.py --check` (no voice needed; output todo=N),
and only if N > 0 installs the voice on GitHub, records the changed meanings, commits
`audio/` (no attribution) and requests a Pages build. Until it finishes the player uses the device voice
for the edited shlokas. Mary on GitHub's CPU is ~3-5 min a meaning, so a run stops after MAX_MINUTES=240,
publishes what it did (Publish runs `if: always()`), and starts the next run itself if it made progress.

**English meanings: Geeta ONLY (owner's choice 2026-12-16).** Narayaneeyam, Sundarakanda and the Bhagavatam are
chanted in Sanskrit only: chant.js `MEANING_TEXTS` / meaning_audio.py `MEANING_TEXTS` = ['bhagavad-geeta'] (player
shows only "♪ Chant" elsewhere; their meanings.json/voice.txt were removed; the N/S .en.mp3 made 2026-12-15 stay unused on
Hugging Face - owner said KEEP them, never delete).
**Narayaneeyam + Sundarakanda, Hugging Face, voice "Mary" (2026-12-15).** All English meanings (Geeta too) are now
AI4Bharat Indic Parler-TTS voice "Mary" (owner's choice; gated model, her HF account accepted its terms), replacing
Kokoro. Made on AMD with `Documents/Chanting/Chanting_AMD_HuggingFace.ipynb` (generator `tools/make_hf_nb.py`; chant
texts `tools/extract_chants.py` -> `narayaneeyam_chant_text.json` / `sundarakanda_chant_text.json`, metre detected per
verse; parler runs in its own venv with transformers 4.46.1, batched bf16, phrases <=120 chars - long ones drop
syllables). Narayaneeyam/Sundarakanda mp3s (~1 GB) live in the public HF dataset `SamskritaSvadhyaya/chanting`
(same paths as the site); the repo keeps only `audio/<chapter>/remote.json` ({base, clips}), timings.json,
meanings.json, voice.txt. build.py turns remote.json into a manifest entry {base, clips}; chant.js plays from base.
Geeta .en.mp3 stay in the repo. meaning_audio.py records with Parler (voice.txt "parler-mary-2"; a folder in an older
voice is re-recorded) and uploads remote chapters' .en.mp3 to HF; the workflow needs repo secret `HF_TOKEN` (owner's
HF write token; never ask her to paste it to Claude). Clip ids may be dotted ("5.1.12", "5.1.dhyana"): use the last
segment. **Renumbered shlokas (text unchanged) need no re-chant**: remote.json may carry `"files": {clip id: mp3 stem}`
(build.py passes it into the manifest, chant.js plays that file) and timings.json keys are renamed - done for Sundarakanda
5.64.34-39 (2026-12-18; the old page skipped 34, recordings are 5.64.35-40). Drop the map if that sarga is ever re-chanted.
A shloka number typed oddly on a page ("॥ 4 ॥", "15. 3") makes the extractor join it to the next shloka
(happened for N 3.4, 15.3, 16.4, 16.5): fix the doc number.

## Quiz (owner + study members only, built 2026-12-16)

`quiz/` page (build_static_pages; noindex, `owner-only-page` like Themes, not in the sitemap) + header "Quiz" button
(script.js, shown with the Tracker button). `quiz.py` (run by `build.py home` before build_static_pages) reads the
published pages of The Story of Hanuman, Narayaneeyam, the Bhagavad Geeta (added 2026-12-17) and the Bhagavatam (Mahatmya, Canto 1, Canto 10 Books 1-2)
and writes `quiz/data/<text>-<n>.json` per part (shloka number + lines, Simple Meaning, word-by-word pairs) and
`index.json` (embedded in the page as `#quiz-index`, with a hash per file for cache-busting). `quiz.js` (loaded by
script.js on the quiz page, `QUIZ_JS_VERSION` stamped) makes the questions in the browser. **The reader picks ONLY
the text** (owner's choice 2026-12-16; an earlier version with part/chapter range/type/count settings was replaced):
questions then come one after another from the whole text, no repeats, each a random kind - "What does this word
mean in this shloka?" (distractors of similar length) or "Which is the meaning of this shloka?" (wrong answers from
the same chapter first), or the other way round (owner's request 2026-12-17, all texts): "Which word in this shloka
means '...'?" - an English meaning from the word-by-word, the four choices are Sanskrit words of that same shloka. The owner REMOVED "Which chapter is this shloka from?" (focus on meanings). About one question in four
comes from the owner's **Ashtadhyayi notes** (owner's request 2026-12-16): the small-print lines in a shloka's section
that name a source ("दीदिवि दी/दिवि mn. boiled rice, food, src. Kosha, Ashtadhyayi"; ~300, quiz.py `dict_note`: headword =
first Devanagari word, its repeat dropped, "src..." cut): "What does X mean?" (meaning notes) or "What is the
grammatical form of X?" (grammar notes, asked as the terms only - "कर्तरि, लट्लकारः, परस्मैपदम्, ..." - so the stem doesn't
give it away), tagged "From your Ashtadhyayi notes"; every answer on a shloka with notes shows them ("Your notes on
this shloka"). Other small print (Anvaya, literal meaning of the anvaya, remarks without "src") is not used - until "End quiz" (score + shlokas to read again); each answer links to `#shloka-N`. Recent
scores are kept in localStorage `ss-quiz` only. The owner ruled OUT "fill in the missing word" (focus is meaning,
not memorising). Planned: scores on the Account page. (Story questions were started and then dropped at the owner's
request, 2026-12-18 - don't bring them back unless she asks.) A new text: add it to quiz.py `TEXTS`.
**Narayaneeyam word plays (owner's request 2026-12-17)**: "match the following" questions (about one in four for the
Narayaneeyam): the shloka, then each word of the play with a dropdown - match it to its meaning in this shloka, or (half the
time, when every word has one) to its other meaning; "Check" scores the whole set; the answer shows the play's table + note.
Source = ONLY the owner's Google Doc "Narayaneeyam Word Plays" (Narayaneeyam Drive folder, id
`1xL82zePF5USFyseycRbBvgjF-8S_mNnk6WTs629XeU0`; first drafted by Claude, she checks it): entries "61.4 — title", then lines
"word = meaning in this shloka | other meaning" ("| ..." left out for a yamaka), "Note: ...", and "Check: ..." reminders
(ignored). `python wordplays.py import <download.json>` -> `quiz/wordplays.json` (commit it; prints "!" problems), then
`build.py home` (quiz.py attaches them as `p`). The update buttons accept the doc too. No wordplays.json = no word-play questions.
**Word plays page** (owner's request 2026-12-18, "like the similes list"): `build.py home` -> wordplays.build makes `wordplays/`
(noindex, owner-only-page like Similes, not in the sitemap): each play's table (word / meaning in this shloka / other meaning),
note and folded shloka, grouped by kind (wordplays.py KINDS, from the entry title: Yamaka, Shlesha, Virodhabhasa, names, other)
and by ten dashakas; plus an owner-only "Word plays" link above the Narayaneeyam dashaka list. Same doc, same import.

## Similes (Sundarakanda, owner + study members only, 2026-12-17)

`similes.py`: Valmiki's similes, from the owner's Google Doc "Sundarakanda Similes" (in the Sundarakanda Drive folder, id
`12dX5auOxhZ_6lgd23p7qAlO02uzF4x_K_lrvjzFQqss`). Claude drafts it a few sargas at a time (Sargas 1-10 first, owner's
choice) and she checks it; the site uses only the doc. Format: the shloka number on its own line ("5.1.5"), then one line per
simile "subject (detail) = what it is compared to | shared quality | Sanskrit words" (detail, quality, Sanskrit optional; keep the
subject names consistent - the page groups by them), optional "Note:", "Check:" reminders and "Sarga N" headings ignored.
`python similes.py import <download.json>` -> `similes.json` (commit it), then `build.py home`, which builds `similes/` (noindex,
owner-only-page, not in the sitemap; groups by subject and by kind of image - similes.py KINDS keyword lists), an owner-only link
above the Sundarakanda chapter list, and (quiz.py) `sim` on the Sundarakanda shlokas: quiz.js asks about one question in five in
The Story of Hanuman as a simile - "what does the poet compare X to?", "what does the poet compare to Y?", or match-the-following
for a shloka with several similes (only when their subjects read differently). The update buttons accept the doc. No similes.json
= no page, no link, no questions. **Later batches = their own doc** (owner's choice 2026-12-18; the Drive tool can't edit a doc's
text): Claude drafts "Sundarakanda Similes – draft Sargas N-M" in the Sundarakanda folder (the updaters ignore drafts), she checks it,
then Claude renames it "Sundarakanda Similes Sargas N-M" (update_file title) and imports it; each import replaces only that doc's
entries (`doc` field). **All 68 sargas done (2026-12-18).** Doc ids: Sargas 11-20 `1TgxifLXQar_a_Ir8PdNudpAqvP8D3DOrt9b2_1Go5Gg`,
21-30 `18uQXhzQyuAIGw2cGXBQbtNjVDudXu_FWToBNd5Oywts`, 31-40 `1Mz6h7E0Xpqi7kQvDxh7CPemiqdQ-GvVk_B6TI28dlTw`, 41-50
`1VcL7-TjXu7C3oHpYIRdBUhaBNxZFvdRhy2RvGkKKCRA`, 51-60 `1-OtEmk8x6hsa2eyd9G_zQ3Dr3WOOP9vSsyAzrZk26rQ`, 61-68
`19pKYzGNemaF8A_8L5LB3-RW6S7AqzfJxunb2UzHWI6U`. What the owner removed when checking (so leave out in any redraft): "as if"
idioms, plain sameness ("like Kubera", "like Indra"), comparisons of situations, doubtful grammar.

## Copyright and licence

Owner's choice (2026-11-20), named "Samskrita Svadhyaya" (not her own name): script.js adds a footer line
on every page, "© 2025–<year> Samskrita Svadhyaya. Free to use for personal study, with credit. CC BY-NC-SA 4.0"
(year updates itself); `LICENSE.md` in the repo states the same licence.

## Disclaimer and Credits

`disclaimer/` page, built by `build.py home` (`build_static_pages`) from `_disclaimer_body.html`,
which reproduces the owner's Drive doc "Disclaimer and Credits" (id
`1biGLjg1QIBtBIhn-Y9okwwvoSImMBaP8EFWUU8F4Hf8`) word for word. script.js adds the
"Disclaimer and Credits" link to every page's footer line. To update: re-read the doc,
rewrite `_disclaimer_body.html`, `python build.py home`.

## Reader accounts (optional sign-in)

Reading stays open to everyone; signing in adds bookmarks, "studied" marks, continue-reading and
private notes, plus an announcements opt-in. Firebase project `samskrita-svadhyaya` (owner's Google
account; Authentication: Email/Password + Google; Firestore, lite SDK 11.10.0 from gstatic).

- `account.js` — all Firebase code (config values are public by design). `script.js` adds the
  "Sign in"/"Account" header link, the bar above chapter text and the footer Privacy link on every
  page, and imports `account.js` only on `account/` or when localStorage `ss-signed-in` is set.
- `account/` and `privacy/` pages are generated by `build.py home` (`build_static_pages`); privacy
  text is `_privacy_body.html` (update its date when edited).
- Data: `users/{uid}` (profile, `lastPage`), `users/{uid}/pages/{path with / -> |}`
  (bookmarked/studied/note, plus `verses: {n: {t: first 40 chars of the shloka, note}}` — per-shloka
  notes, matched back by `t` (opening words), then `num` (printed shloka number), then position —
  so notes/ribbons follow shlokas that are moved or reworded on re-import, and are re-filed under
  the new position (verses map rewritten with updateDoc, so no duplicates); a shloka = centred Devanagari block followed by a
  left-aligned meaning paragraph; `mark: {n, t}` = the shloka the reader ribboned as "I stopped
  here" + `markAt`, also copied into `lastPage.mark`; home + Account list the latest mark per
  top-level text ("Where I stopped", links `#mark`); the home-page box (continue / where I stopped /
  bookmarks link, account.js `homeContinue`) is switched OFF at the owner's request - the Account page is enough), `subscribers/{uid}` (announcements list;
  the site owner gets a CSV download button on the Account page).
  Announcement emails are sent by hand: Admin box -> "Email the readers about new pages…" (account.js `mailComposer`)
  lists Geeta + Kavyakusumanjali pages ADDED in the last 7 days by `pages-added.json` (seo.py: day each page first went on the site, from git history; edits don't count - commit it), she ticks the new ones, it opens a Gmail draft
  (subscribers in BCC, links in the body) and she presses Send. Emailed pages are cleared from the list: Firestore `config/announced {urls}` (owner-only rule) + localStorage `ss-announced`.
- Progress box shows only bars per text ("N of TOTAL studied" / "completed"); the earlier
  reading-cycles and past-readings features were removed at the owner's request (Nov 2026).
  For study members, a text in their tracker counts only the tracker's LATEST cycle everywhere: Account bars
  and heading total, and the index pages' "Your progress: N of M studied · Cycle C" line + card ✓ (account.js
  markIndex, trackerSlot); others (and texts not in the tracker) use the all-time `studied` flags.
  `favs: {n: {t, num}}` = ♥ favourite shlokas (heart under each ribbon; matched back like the
  ribbon; listed on the Account page under "♥ Favourite shlokas", ♥ on chapter cards).
  Page docs are AT the rules' 12-field limit (12 used incl. favs) — raise it in firestore.rules
  (and republish the rules in the Firebase console) before adding any new page-doc field.
- "✎ Add doc comments to my notes" (site owner only, chapter study bar next to "Edit in Google Doc"): account.js
  `commentsToNotes` reads the chapter doc's comments (Drive API comments.list; token from docsToken, which asks for
  documents + drive.readonly; cached in sessionStorage `ss-gtoken`), finds each comment's highlighted text in a
  shloka block (shloka + its meanings) and appends the comment (+ replies) to that shloka's note; anything else goes
  to the page note. Already-present text is skipped, so it can be pressed again. Needs the Drive API enabled in
  project samskrita-svadhyaya. The doc itself is not changed.
- Notes are formatted (bold / italics / underline / highlight): account.js `noteEditor` (toolbar +
  contenteditable), stored as `<!--rich-->` + HTML cleaned by `cleanNote` (only b, i, u, mark, br);
  older plain-text notes still display/edit (no marker). Paste is plain text only.
- Owner's study tracker: `tracker/` (built by build_static_pages with row data from texts.json +
  shloka counts from the pages; noindex). account.js `trackerPage` shows it only if the signed-in
  account can list `subscribers` (= site owner); data in `users/{uid}.tracker[text].{cycles,cells}`.
  Tabs: The Story of Hanuman (KK/SK/YK), Narayaneeyam, Shrimad Bhagavatam, Bhagavad Geeta (tracker-only
  rows from tracker_tag; chapters link once on the site). The Geeta tab shows "Bhagavad Gita: The
  Essence" (folded) from `_tracker_geeta_essence.html` = Drive PDF "Bhagavad_Gita_Essence_Summary.pdf"
  word for word. Note: anything in tracker/index.html is readable in the public repo.
  The Shrimad Bhagavatam tab covers the WHOLE Bhagavatam (2026-12-10, owner's request) as SEPARATE trackers, one
  per part, each with its own cycles, shown as sub-tabs (Mahatmya, Canto 1 … 12; texts entries share `tab`; opens
  on the last-used one, localStorage `ss-tracker-sub-<tab>`). Keys: `sb-mahatmya`, `sb-1`…`sb-12` (tracker-only rows,
  ids `sb/<canto>.<ch>`, canto 0 = Mahatmya, no link, from `_tracker_bhagavatam.json` = [canto, ch, title,
  shlokas] = the new own-wording chapter titles from the Bhagavata project study_docs/meanings/B.C.json "title", 2026-12-11); Canto 10 keeps key `bhagavatam` and page-path ids
  (rows "10.N"). If another Canto goes on the site, switch its rows to page paths (move the saved `sb/..` cells)
  and add it to trackerSlot. Chapters of other Cantos that ARE on the site (`shrimad-bhagavatam-canto-N/ch-M`) keep their
  `sb/N.M` row ids: tracker_tag links them (name = page subject), trackerSlot maps the page to key `sb-N`, and the
  Account page maps `sb/N.M` cells back to the page path.
  The header "Tracker" button shows only in the owner's browser (localStorage `ss-owner`).
  **Study members**: the tracker, its header button and the cycle-aware "Mark as studied" are for
  the owner AND the study members the owner lists on the Account page ("Study members" box under
  the Site owner box; stored in `config/members {emails}`, readable/writable by the site owner
  only; firestore.rules `isStudyMember()` checks it). account.js `checkStudier()` = can read
  `config/study` (or is the site owner); each member has their own tracker in their own
  `users/{uid}`. firestore.rules has NO comments on purpose: comments broke when pasted into the
  console (line breaks lost) - copy it with PowerShell `Get-Content -Raw firestore.rules | Set-Clipboard`. Owner-only stays owner-only: the Site owner box and "Edit in Google Doc".
  Account page: the owner's boxes (Announcements CSV + Study members) sit in one folded `<details class="acct-admin-panel">`
  "Admin" at the end (account.js adminPanel; open/closed remembered in localStorage `ss-admin-open`), so the page shows her own reading first.
  For study members (owner included), a chapter's "Mark as studied" button is tied to the tracker (account.js
  readingPage `slot`/`trk`): it shows "○ Mark as studied · Cycle N" / "✓ Studied <date> · Cycle N"
  for the tab's latest cycle and writes today's date into that cell (click again to undo); a new
  cycle starts every chapter fresh. Raghuvamsha/Ganapati/Eclectic and other readers keep the plain button.
- Cache-busting: `build.py home` (`stamp_assets`) adds `?v=<content hash>` to every page's
  style.css / script.js link and sets script.js's `ACCOUNT_JS_VERSION` from account.js's hash —
  so after editing any of those three files, run `python build.py home` before committing.
- Security rules: `firestore.rules` (gitignored — names the owner's email); paste into Firebase
  console → Firestore → Rules → Publish after any change.

## Weekly release (Narayaneeyam)

The user releases **10 dashakas per week**. Withheld chapters live in `_unreleased/`
(gitignored, NOT in the repo — must be copied between machines by hand).

```
./release.py status narayaneeyam
./release.py next narayaneeyam          # moves next 10 in, rebuilds index + home
git add narayaneeyam texts.json index.html
git commit -m "Release Narayaneeyam dashakas X-Y"
env -u GITHUB_TOKEN git push
```

Then verify the Pages deploy (`env -u GITHUB_TOKEN gh run list -L 1`) and that the last
released dashaka returns 200 and the next one 404.

History: 1–10 live 2026-10-22; 11–20 released 2026-11-01, then 16–20 withheld again the same
day; 16–17 re-released 2026-11-01, 18 on 11-01, 19 on 11-02, 20 on 11-03; **21–100 all released
2026-11-04** (from their Drive docs). All 100 are live; `_unreleased/narayaneeyam/` is empty, so
the weekly-release steps above no longer apply — update a dashaka with `import-drive.py`.
Lately the user releases one or two at a time, each from its latest Drive revision: after
`release.py next`, rebuild the page from the downloaded Drive doc (gdoc_to_body + build.py page
with the manifest's title), then `work-index`, `home`.

## Hidden texts (work in progress)

`python release.py hide-text <slug>` / `show-text <slug>` move a whole top-level text (folder +
texts.json entry, at its old position) into / out of `_unreleased/texts/` (gitignored, this machine
only) and rebuild home, sitemap and the shloka menu. **Bhagavad Geeta** (`bhagavad-geeta`, work,
chapters `ch-N` "Chapter N" + `--subject` the yoga name, title-sa "अध्यायः N"; Drive folder
"Bhagavad Geeta" id `1PqO2eeVDx5QnjBG-F83eXfZ8ZoXWsIeh`, docs "BG-N <name>") was kept hidden this
way, then PUBLISHED 2026-11-12 with Chapter 1 (owner's request). Add/update a chapter with gdoc_to_body
+ `build.py page --work bhagavad-geeta --slug ch-N --n N --title "Chapter N" --title-sa "अध्यायः N"
--subject "<yoga>"`, `work-index`, `home` (the tracker's Geeta tab links each chapter once its page
exists). For a hidden text: show-text, build, hide-text - DON'T commit in between; afterwards
`git checkout -- sitemap.xml sitemap-dates.json` (the brief show bumps the home page's date).

## Windows (PowerShell)

The commands above are for Linux/bash. On Windows:

- Run scripts with `python`, not `./`: `python release.py status narayaneeyam`,
  `python release.py next narayaneeyam`, `python build.py home`.
- Push with plain `git push` (GitHub sign-in via `gh auth login` + `gh auth setup-git`).
  If `GITHUB_TOKEN` is ever set, clear it first: `Remove-Item Env:GITHUB_TOKEN`.
- The `.sh` importers need Git Bash (`C:\Program Files\Git\bin\bash.exe`).
- Saved permissions in `.claude/settings.local.json` are bash patterns and won't match
  PowerShell commands.

Note: all 100 dashakas are still visible in git history (commit `8177731`) since the repo is
public; the user has not asked to rewrite history.
