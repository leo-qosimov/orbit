# Orbit

Say it messy. Orbit turns it into a clear task, keeps your steps, asks what is missing, reminds you, and writes your day.

A personal task tracker with a living orb at the centre. Your tasks circle it, it listens to your voice, swirls while it thinks and bursts when you finish something.

## What it does

- **Capture by voice or typing.** Talk the way you would to a friend. Orbit fixes the grammar, drops the filler words and writes a short, exact title.
- **Your steps, not invented ones.** Say "first..., then..., finally..." or use a list, and Orbit keeps your steps in order with the wording cleaned up. It never adds steps you didn't say.
- **Questions about what's missing.** If a task has no date or something is vague, Orbit asks. Answer now, or leave it in **Needs answer** and come back later.
- **Dates in plain words.** "tomorrow at 5", "next friday", "in 2 hours".
- **Reminders** with a chime, snooze and browser notifications while Orbit is open in a tab.
- **Focus mode** with a full-screen orb and a rolling countdown.
- **Today's page** writes a morning plan and an evening wrap from your tasks, and gives you a box to dump the day and press **Fix my words**.
- **Private by default.** Everything is saved in your browser. Export a backup from Settings.

## The AI parts, all optional

| Part | Default | Other options |
| --- | --- | --- |
| Word tidying | Free open model running in your browser ([WebLLM](https://github.com/mlc-ai/web-llm), Qwen 2.5 1.5B). Downloads once, then works offline. Needs WebGPU (Chrome or Edge). | Your own Anthropic API key, or **Quick rules** (instant, no download) |
| Voice | Open-source [Whisper](https://github.com/openai/whisper) running in your browser through [transformers.js](https://github.com/huggingface/transformers.js). Your voice never leaves the device. | The browser's built-in speech recognition, which shows words live |

If the on-device model can't run, Orbit falls back to quick rules automatically.

## Run it on your computer

It's a plain static site, no build step. It needs to be served over `http://` (not opened as a file) because it uses modules and a web worker.

```bash
git clone https://github.com/leo-qosimov/orbit.git
cd orbit
python3 -m http.server 8080
```

Then open http://localhost:8080.

## Put it online with GitHub Pages

1. On GitHub, open the repo and go to **Settings → Pages**.
2. Under **Build and deployment**, choose **Deploy from a branch**.
3. Pick **main** and **/ (root)**, then **Save**.
4. After a minute your link is live at `https://leo-qosimov.github.io/orbit/`.

Any push to `main` updates the site.

## Keyboard

- `/` or `Cmd/Ctrl + K`: type a task
- Hold `Space`: talk, let go to stop
- `Enter`: tidy what you typed (`Shift + Enter` for a new line)
- `Esc`: close whatever is open

## Files

```
index.html             page structure
styles.css             all styling, dark and light
js/app.js              the app: list, sheets, focus, reminders, today's page, settings
js/orb.js              the animated orb and orbiting task labels
js/tidy.js             grammar fixing, titles, steps and questions (rules + AI)
js/dates.js            natural-language dates (chrono-node)
js/voice.js            mic, live level, Whisper or browser speech
js/whisper-worker.js   Whisper running off the main thread
js/store.js            saving, export and import
```

## Notes

- Reminders only fire while Orbit is open in a browser tab. There is no server.
- Data lives in this browser's storage. Clearing site data deletes it, so export a backup now and then.
- A Claude API key, if you add one, is stored only in your browser.
