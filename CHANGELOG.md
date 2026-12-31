# Changelog

## 0.4.0

Saybridge is an early trial version for Windows 11.

- The AI is now built into Saybridge. There is no other program to install.
- One-click installer: no questions, and Saybridge opens when it finishes.
- The first time it opens, Saybridge downloads its AI model by itself (about 2.5 GB, once) and shows the progress. The download can be paused, and it carries on after a lost connection or a restart. Quick buttons and exact words work the whole time.
- "not breathe" now offers "I cannot breathe."
- The AI model choice in Settings is gone, because the AI is always the one that was tested with Saybridge.
- Uninstalling also removes the AI model. It keeps settings.json and words.json.
- If you used an earlier version, Saybridge no longer uses Ollama. You can uninstall Ollama if nothing else needs it.

## 0.3.0

Saybridge is an early trial version for Windows 11.

- Adds eight word tabs: Everyday, Breakfast, Lunch, Dinner, Hygiene, Living room, Office and Medical. Every tab shows the same 12 core words in the same places, plus 12 words for that activity. Changing tabs never clears the text, never speaks, and saves nothing; the app always opens on Everyday.
- Settings has **Change word buttons** for personal words on each tab. Empty boxes remove a button; the 12 shaded core words, tab names, and quick buttons stay fixed. Changes save to words.json beside settings.json, and uninstalling keeps both files.
- Undo last word, Clear and Make sentences stay in view when the window is short.
- Adds a sentence check so "not breathe" and "not swallow" cannot become "I do not want to breathe" or "I do not want to swallow".

## 0.2.2

Saybridge is an early trial version for Windows 11.

- The Windows download is on the [GitHub Releases page](https://github.com/TheHensStuffCo/saybridge/releases).
- The app and installer are code-signed with a Certum open source certificate. Windows may still show a warning at first, because the app is new. The publisher shown there starts with "Open Source Developer".
- `SHA256SUMS.txt` is on the release page to check the download.
- Installing and uninstalling remove the unused updater copy and remove its folder only when it is empty.
- Keeps local Windows speech, quick buttons and exact words without AI, optional local AI suggestions, and in-app setup.

## 0.2.1

Saybridge is an early trial version for Windows 11.

- Enter or press a few words, choose a sentence, and speak it with a local Windows voice.
- Use quick buttons and exact words without AI.
- Optionally get up to three checked local sentence suggestions from Ollama and the `qwen3:4b` model.
- Set up Ollama and the AI model inside the app without a terminal.
