# Saybridge

Saybridge is a local Windows 11 desktop app for adults who know what they want to say but have trouble speaking. The person enters or presses a few words, chooses a sentence, and the PC speaks it with a local Windows voice.

**Not a medical device. Do not rely on it to call for help in an emergency.**

## Status

Saybridge is an early trial version. The Windows download is on the [GitHub Releases page](https://github.com/TheHensStuffCo/saybridge/releases).

The app and installer are code-signed with a Certum open source certificate. Windows may still show a warning at first, because the app is new. The publisher shown there starts with "Open Source Developer". `SHA256SUMS.txt` is on the release page to check the download.

The About line includes `Trial version 0.3.0`, read from `package.json`. The app name, publisher, and contact are defined in `src/brand.js`. Publisher: The HensStuff Co · devrequest@thekacklinghens.com.

## How it works

- Always-visible quick buttons: Yes, No, Help, Pain, Wait. Pressing one speaks it immediately.
- A large text box and eight tabs help build a sentence: each tab has the same 12 core words and 12 words for that activity. **My exact words** is always the first choice, and exact words and quick buttons work without AI.
- Settings has **Change word buttons** for personal words on each tab. An empty box removes that button; the 12 core words, tab names, and quick buttons cannot be changed.
- With AI on, up to three checked local suggestions appear alongside the exact words. AI suggestions are optional.
- Large Stop and Say again buttons, and a very large text area that shows the whole sentence being spoken.
- Works by mouse, touch, or keyboard. Enter in the text box makes sentences and never speaks. The app speaks only after a sentence, quick button, or Say again is pressed.
- Settings for local Windows voice, speed, volume, text size, high contrast, AI on/off, AI model, and the repeated-press guard.

## What it needs

- Windows 11.
- A local Windows voice for speech. Voices installed in Windows are used; if no local voice exists, the app says so on screen and still shows the sentence in large text.
- For AI suggestions: Ollama and the `qwen3:4b` model, about 2.5 GB. A new user can set up AI inside the app without a terminal: when Ollama is not running or `qwen3:4b` is missing, **Set up AI** opens a two-step panel. The first step opens the free Ollama download page at `https://ollama.com/download/windows` in the normal browser. The second step downloads only the fixed `qwen3:4b` model (about 2.5 GB) after the person presses **Download**. If Ollama is not running or the model is missing, quick buttons, exact words, and local speech still work.

## Privacy

- What the person types in the main box is not saved or sent over the internet.
- Nothing typed in the main box or said is saved or logged. Settings are stored in `%APPDATA%\Saybridge\settings.json`. Custom word buttons are stored in `%APPDATA%\Saybridge\words.json`; that file holds only the words changed for each tab.
- The internet is used only to download Ollama and the AI model. There is no cloud AI, accounts, telemetry, update checks, microphone, or saved history.

## Limits

- AI suggestions are best-effort local rewrites. Suggestions can be wrong or can change the meaning. Always read a sentence before choosing it.
- The checks cannot catch every change of meaning, such as who did what to whom. Read a sentence before choosing it.
- Speech depends on voices installed in Windows. The app does not install voices.
- No microphone, cloned voices, picture symbols, eye tracking, phone version, saved history, network or cloud AI, or control of other apps.
- A forced process kill cannot send the unload request; normal closing does.
- This trial version is local-only.

## How to report a problem

Open an issue at `https://github.com/TheHensStuffCo/saybridge/issues`. Do not include health details or anyone's private words in an issue.

For security problems, follow `SECURITY.md` and use GitHub's private **Report a vulnerability** form instead of a public issue.

## Technical details

### Start it

From PowerShell:

```powershell
cd <this project folder>
npm install
npm start
```

Electron is pinned to `45.8.2` as a development dependency. `electron-builder` is pinned to `26.18.0` for the Windows installer. There are no runtime packages. The app uses Ollama only at `http://127.0.0.1:11434` with the default model `qwen3:4b`.

### Windows installer

```powershell
npm run dist:win
```

`npm run dist:win` makes an unsigned build at `dist\Saybridge-Setup-0.3.0.exe` with the pinned `electron-builder` version. It is an x64 NSIS installer for the current user: it does not need administrator rights, creates Start menu and desktop shortcuts, and includes a normal uninstaller. The installer and app use the original speech-bubble-with-bridge icon; the same icon is used for the installed app and shortcuts.

The signed release is built locally into `dist-signed` with `scripts\electron-builder.signed.js`, which requires signing to succeed. `scripts\sign-release.ps1` checks the local certificate, builds the signed app, uninstaller, and installer, verifies their signatures, and writes `SHA256SUMS.txt`.

The packaged `app.asar` contains only `src`, `data`, `package.json`, `LICENSE`, and the bundled word-list license. Tests, scripts, `.git`, README drafts, screenshots, the icon build folder, and other external files are not packaged. Settings stay in `%APPDATA%\Saybridge`.

The installer and uninstaller delete only the unused updater copy at `%LOCALAPPDATA%\saybridge-updater\installer.exe` and remove that folder only when it is empty. Uninstalling Saybridge leaves Ollama and its downloaded models untouched. It keeps `settings.json` and `words.json` in `%APPDATA%\Saybridge`. The app has no auto-update, tracking, or crash reporting.

### Layout and behavior

- Four fixed choice positions: My exact words first, then up to three checked AI sentences. All four buttons share one fixed height measured from a normal 12-word sentence at the current window width and text size, so nothing moves when results arrive. AI sentences never scroll inside their buttons; if an AI sentence still does not fit at 28 px, that position shows “No suggestion.” and is disabled so it cannot be spoken. This is checked again when the window or text size changes, and the sentence returns if it fits. If the longer My exact words text cannot fit at 28 px, that one button scrolls so no words are lost. At 1480 × 940 with 22 px text, all four buttons are visible without scrolling. **Thinking...** appears in empty AI positions only while a request is running.
- The Speaking panel has a fixed height for each window and text size; the sentence shrinks as needed but never below 28 px. If a very long exact sentence still does not fit at 28 px, only the spoken sentence scrolls; Stop and Say again stay fixed and fully visible.
- Stop, Say again, the spoken sentence, and the quick buttons stay fixed while the middle area scrolls, including at 1120 × 720 and at every text size. In small windows, hint lines are hidden and headings are shortened so the text box and at least one whole choice stay visible; each heading keeps its full accessible name for screen readers, and Settings stays at least 64 px tall.

### Local speech

Speech uses Electron's `speechSynthesis` with voices installed in Windows. Only voices with `localService === true` are listed and used. If no local voice exists, the app says so on screen and still shows the sentence in large text.

### Local AI and checks

- Only the main process contacts Ollama, only at `127.0.0.1:11434`; redirects are not followed.
- Cloud models are hidden and refused: any model with `remote_host` or `remote_model`, or `cloud` in its tag, is rejected, and the list is checked again before each request.
- Opening the setup panel or pressing **Check again** asks Ollama and the model list again, even after Ready or an error. If Ollama stopped or the model is missing, the matching step is shown. If the model is already warmed up, the check does not warm it up again. Setup checks Ollama every 5 seconds while the panel is open; an automatic check keeps an error message except when the error was Ollama stopped and Ollama is running again.
- Download uses only `POST /api/pull` at `127.0.0.1:11434` with the fixed model `qwen3:4b`, never sends `insecure`, blocks redirects, shows progress in the panel and AI status, keeps going when the panel is closed, cancels when the app quits, and can be resumed by pressing Download again. Prompt messages are shown for no internet, not enough disk space, Ollama stopped, and other errors.
- If the download finishes but warm-up fails or times out, the panel says the model is downloaded but did not start in time; **Try again** only repeats the warm-up and does not start another download.
- The browser is opened only by the main process and only to the fixed Ollama download address.
- Startup warm-up may wait up to 180 seconds. Pressing Make sentences during warm-up does not cancel the loading, and the status always leaves Loading when loading finishes or is cancelled. A sentence request stops after 30 seconds and shows: “No suggestions. You can still use your own words.”
- Requests ask Ollama to disable thinking and return schema-shaped JSON. Every reply is checked; if `/api/chat` ignores the schema, the client switches to `/api/generate` and still checks the reply.
- `keep_alive` is 60 minutes for warm-up and suggestion requests. The main process asks Ollama to unload the model when the app quits and cancels any active model download. The single-instance lock is released before that unload wait, so closing and immediately reopening the app opens again.
- Missing apostrophes such as `cant`, `im`, `ive`, `id`, `youre`, and `thats` are understood. `ill` and `well` are left as ordinary words.
- The AI text is rendered as plain text with `textContent`, never as HTML.

### Sentence checks

Each suggestion is checked in ordinary code. It is discarded if it adds or loses a negative or moves what the negative applies to; discards “no” followed directly by I, you, he, she, we, they, it, or please; puts a comma or more than small words, people words, or the allowed want/need/like/go/have/take/get/feel helpers between a negative and its word (except in “No, thank you.”); adds on, off, up, down, before, after, over, or under that the person did not enter, except that an added “on” is allowed right before a day name (Sunday to Saturday, with or without -s), weekend, weekends, or the weekend; adds or loses a question word, or adds or loses all, both, each, every, or, if, or because; adds or loses here, there, this, that, but, above, below, through, or around; drops an entered did, was, were, will, can, could, should, or must; changes a number, its order, or the main word after it; drops a main or direction/time word; drops or reorders people (with “thank you” not counting as “you”); adds a main word outside the fixed helper list; turns all or every into some; changes a word ending outside direct -s/-es/-ed/-ing, -y to -ies/-ied, doubled letters, or dropped final e, or turns a past form into a present one; repeats another choice; is over 12 words; is longer than 65 characters (reason: “too long to show”); or is not one plain sentence.

### Privacy and security

- Nothing typed in the main box or said is saved or logged. Settings are stored in `%APPDATA%\Saybridge\settings.json`, and custom word buttons are stored in `%APPDATA%\Saybridge\words.json`; that file holds only the words changed for each tab.
- No cloud, accounts, telemetry, update checks, microphone, or saved history.
- Electron runs with context isolation, sandbox, Node off in the window, strict CSP (`connect-src 'none'`), sender checks on all IPC, denied navigation/new windows, denied permission requests, no spellchecker, and the AI origin locked to `127.0.0.1:11434` in the main process.

### Tests

```powershell
npm test
npm run check:model
```

`npm test` uses a fake voice (no sound) and a fake local Ollama server; it never stops or changes your Ollama. The suite covers sentence examples, including 106 additional made-up examples, no speech without a press, quick buttons and exact words with Ollama unreachable on an unused port, stale AI answers after text changes, every discard rule, cloud-model refusal, the localhost-only address, redirect blocking, keep-alive/unload, timeout/cancel after a reply starts, settings privacy, layout structure, packaging metadata and icon sizes, and fake-server AI setup tests for missing Ollama, missing model, progress, success, cancel, resume, stream errors, incomplete streams, refused model names, and the fixed browser address.

`npm run check:model` sends 21 sample phrases to the real local `qwen3:4b` model and prints a no-speech table of every raw sentence, kept/discarded status, reason, and seconds taken. It writes no files.

### Word list source

`data/english-words.txt` was downloaded from:

`https://raw.githubusercontent.com/dwyl/english-words/master/words_alpha.txt`

Downloaded on 2026-12-23. The list is from the `dwyl/english-words` project and is dedicated to the public domain (Unlicense). Its license text is in `data/english-words-LICENSE.txt`. The bundled list is used only to make the one-letter typo allowance safe: a real word is never “fixed” into another real word.

### License

Saybridge is licensed under the GNU Affero General Public License version 3 only (`AGPL-3.0-only`). The full text is in `LICENSE`.
