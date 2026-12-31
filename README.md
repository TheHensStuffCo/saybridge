# Saybridge

Saybridge is a local Windows 11 desktop app for adults who know what they want to say but have trouble speaking. The person enters or presses a few words, chooses a sentence, and the PC speaks it with a local Windows voice.

**Not a medical device. Do not rely on it to call for help in an emergency.**

## Status

Saybridge is an early trial version. The Windows download is on the [GitHub Releases page](https://github.com/TheHensStuffCo/saybridge/releases).

The app and installer are code-signed with a Certum open source certificate. Windows may still show a warning at first, because the app is new. The publisher shown there starts with "Open Source Developer". `SHA256SUMS.txt` is on the release page to check the download.

The About line includes `Trial version 0.4.0`, read from `package.json`. The app name, publisher, and contact are defined in `src/brand.js`. Publisher: The HensStuff Co · devrequest@thekacklinghens.com.

## How it works

- Always-visible quick buttons: Yes, No, Help, Pain, Wait. Pressing one speaks it immediately.
- A large text box and eight tabs help build a sentence: each tab has the same 12 core words and 12 words for that activity. **My exact words** is always the first choice, and exact words and quick buttons work without AI.
- Settings has **Change word buttons** for personal words on each tab. An empty box removes that button; the 12 core words, tab names, and quick buttons cannot be changed.
- With AI on, up to three checked local suggestions appear alongside the exact words. AI suggestions are optional.
- Large Stop and Say again buttons, and a very large text area that shows the whole sentence being spoken.
- Works by mouse, touch, or keyboard. Enter in the text box makes sentences and never speaks. The app speaks only after a sentence, quick button, or Say again is pressed.
- Settings for local Windows voice, speed, volume, text size, high contrast, AI on/off, and the repeated-press guard.

## What it needs

- Windows 11.
- A local Windows voice for speech. Voices installed in Windows are used; if no local voice exists, the app says so on screen and still shows the sentence in large text.
- For AI suggestions: about 3 GB of free disk space, the internet once, and a PC with 8 GB of memory or more. The AI engine is part of Saybridge. The first time Saybridge opens, it downloads its AI model (about 2.5 GB) by itself and shows the progress. The download can be paused, and it carries on from where it stopped after a lost connection or a restart. Quick buttons, exact words, and local speech work the whole time.

## Privacy

- What the person types in the main box is not saved or sent over the internet.
- Nothing typed in the main box or said is saved or logged. Settings are stored in `%APPDATA%\Saybridge\settings.json`. Custom word buttons are stored in `%APPDATA%\Saybridge\words.json`; that file holds only the words changed for each tab.
- The internet is used only to download the AI model, once, from `huggingface.co`. Like any download, that shows the site the PC's internet address. There is no cloud AI, accounts, telemetry, update checks, microphone, or saved history.

## Limits

- AI suggestions are best-effort local rewrites. Suggestions can be wrong or can change the meaning. Always read a sentence before choosing it.
- The checks cannot catch every change of meaning, such as who did what to whom. Read a sentence before choosing it.
- Speech depends on voices installed in Windows. The app does not install voices.
- No microphone, cloned voices, picture symbols, eye tracking, phone version, saved history, network or cloud AI, or control of other apps.
- Suggestions are slower on older PCs. The AI model uses about 3.5 GB of memory while Saybridge is open; turn AI off in Settings to free it.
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

Electron is pinned to `45.8.2` as a development dependency. `electron-builder` is pinned to `26.18.0` for the Windows installer. There are no runtime packages.

To use AI in a copy that runs from source, first run `npm run get:engine`. It downloads fixed versions of the AI engine files into `vendor\engine` and checks each download with SHA-256.

### Windows installer

```powershell
npm run dist:win
```

`npm run dist:win` makes an unsigned build at `dist\Saybridge-Setup-0.4.0.exe` with the pinned `electron-builder` version. It gets the AI engine first. The result is an x64 one-click NSIS installer for the current user: it asks no questions, does not need administrator rights, creates Start menu and desktop shortcuts, opens Saybridge when it finishes, and includes a normal uninstaller. The installer and app use the original speech-bubble-with-bridge icon; the same icon is used for the installed app and shortcuts.

The signed release is built locally into `dist-signed` with `scripts\electron-builder.signed.js`, which requires signing to succeed. `scripts\sign-release.ps1` checks the local certificate, builds the signed app, AI engine, uninstaller, and installer, verifies their signatures, and writes `SHA256SUMS.txt`.

The AI engine is in `resources\engine`, with its licenses. The packaged `app.asar` contains only `src`, `data`, `package.json`, `LICENSE`, and the bundled word-list license. Tests, scripts, `.git`, README drafts, screenshots, the icon build folder, and other external files are not packaged. Settings stay in `%APPDATA%\Saybridge`.

The installer and uninstaller delete only the unused updater copy at `%LOCALAPPDATA%\saybridge-updater\installer.exe` and remove that folder only when it is empty. Uninstalling Saybridge also removes the downloaded AI model. It keeps `settings.json` and `words.json` in `%APPDATA%\Saybridge`. Installing a newer version keeps the AI model too. The app has no auto-update, tracking, or crash reporting.

### Layout and behavior

- Four fixed choice positions: My exact words first, then up to three checked AI sentences. All four buttons share one fixed height measured from a normal 12-word sentence at the current window width and text size, so nothing moves when results arrive. AI sentences never scroll inside their buttons; if an AI sentence still does not fit at 28 px, that position shows “No suggestion.” and is disabled so it cannot be spoken. This is checked again when the window or text size changes, and the sentence returns if it fits. If the longer My exact words text cannot fit at 28 px, that one button scrolls so no words are lost. At 1480 × 940 with 22 px text, all four buttons are visible without scrolling. **Thinking...** appears in empty AI positions only while a request is running.
- The Speaking panel has a fixed height for each window and text size; the sentence shrinks as needed but never below 28 px. If a very long exact sentence still does not fit at 28 px, only the spoken sentence scrolls; Stop and Say again stay fixed and fully visible.
- Stop, Say again, the spoken sentence, and the quick buttons stay fixed while the middle area scrolls, including at 1120 × 720 and at every text size. In small windows, hint lines are hidden and headings are shortened so the text box and at least one whole choice stay visible; each heading keeps its full accessible name for screen readers, and Settings stays at least 64 px tall.

### Local speech

Speech uses Electron's `speechSynthesis` with voices installed in Windows. Only voices with `localService === true` are listed and used. If no local voice exists, the app says so on screen and still shows the sentence in large text.

### Local AI and checks

- The engine is `llama-server` from [llama.cpp](https://github.com/ggml-org/llama.cpp), build b13874. The model is `Qwen3-4B-Q4_K_M.gguf`, published by Qwen under the Apache License 2.0.
- The main process starts the engine without a window. It listens only on `127.0.0.1`, on a free port, and answers only requests that carry a random key made for that start. It runs in offline mode, without its web page and without logs. It stops when Saybridge closes, also after a crash.
- The engine uses the graphics chip when it can. If that fails, Saybridge starts it again on the processor.
- The model comes from one fixed address and version over HTTPS. Redirects are followed only to `huggingface.co` and `hf.co`. The file is used only after its size and SHA-256 match. It is stored in `%LOCALAPPDATA%\Saybridge\models`.
- A download with no data for 30 seconds is started again from the same place. After several failures the panel says what is wrong and Saybridge tries again every minute. **Pause** stops the download until **Download** is pressed, also after a restart.
- Starting may take up to 180 seconds. Words entered while the AI starts wait for it. A sentence request stops after 30 seconds and shows: “No suggestions. You can still use your own words.”
- Requests ask for schema-shaped JSON, and every reply is checked.
- Missing apostrophes such as `cant`, `im`, `ive`, `id`, `youre`, and `thats` are understood. `ill` and `well` are left as ordinary words.
- The AI text is rendered as plain text with `textContent`, never as HTML.

### Sentence checks

Each suggestion is checked in ordinary code. It is discarded if it adds or loses a negative or moves what the negative applies to; turns “not breathe” or “not swallow” into anything other than not being able to; discards “no” followed directly by I, you, he, she, we, they, it, or please; puts a comma or more than small words, people words, or the allowed want/need/like/go/have/take/get/feel helpers between a negative and its word (except in “No, thank you.”); adds on, off, up, down, before, after, over, or under that the person did not enter, except that an added “on” is allowed right before a day name (Sunday to Saturday, with or without -s), weekend, weekends, or the weekend; adds or loses a question word, or adds or loses all, both, each, every, or, if, or because; adds or loses here, there, this, that, but, above, below, through, or around; drops an entered did, was, were, will, can, could, should, or must; changes a number, its order, or the main word after it; drops a main or direction/time word; drops or reorders people (with “thank you” not counting as “you”); adds a main word outside the fixed helper list; turns all or every into some; changes a word ending outside direct -s/-es/-ed/-ing, -y to -ies/-ied, doubled letters, or dropped final e, or turns a past form into a present one; repeats another choice; is over 12 words; is longer than 65 characters (reason: “too long to show”); or is not one plain sentence.

### Privacy and security

- Nothing typed in the main box or said is saved or logged. Settings are stored in `%APPDATA%\Saybridge\settings.json`, and custom word buttons are stored in `%APPDATA%\Saybridge\words.json`; that file holds only the words changed for each tab.
- No cloud, accounts, telemetry, update checks, microphone, or saved history.
- Electron runs with context isolation, sandbox, Node off in the window, strict CSP (`connect-src 'none'`), sender checks on all IPC, denied navigation/new windows, denied permission requests, no spellchecker, and the AI engine reachable only on this PC with a random key.

### Tests

```powershell
npm test
npm run check:model
```

`npm test` uses a fake voice (no sound), a fake engine, and a small local download server. The suite covers sentence examples, including 106 additional made-up examples, no speech without a press, quick buttons and exact words without AI, stale AI answers after text changes, every discard rule, the engine address and key, starting again on the processor, timeout and cancel after a reply starts, resumed, damaged, and refused downloads, settings privacy, layout structure, packaging metadata, and icon sizes.

`npm run check:model` needs the engine and the downloaded model. It sends 21 sample phrases to the real AI and prints a no-speech table of every raw sentence, kept/discarded status, reason, and seconds taken. It writes no files.

### Word list source

`data/english-words.txt` was downloaded from:

`https://raw.githubusercontent.com/dwyl/english-words/master/words_alpha.txt`

Downloaded on 2026-12-23. The list is from the `dwyl/english-words` project and is dedicated to the public domain (Unlicense). Its license text is in `data/english-words-LICENSE.txt`. The bundled list is used only to make the one-letter typo allowance safe: a real word is never “fixed” into another real word.

### License

Saybridge is licensed under the GNU Affero General Public License version 3 only (`AGPL-3.0-only`). The full text is in `LICENSE`.

The AI engine files are separate programs with their own licenses, which are in `third-party` and are installed with the engine. The installer also includes unchanged Microsoft Visual C++ runtime files.
