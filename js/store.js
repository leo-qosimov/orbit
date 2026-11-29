// Everything lives in this browser (localStorage). Export a backup any time.
const KEY = 'orbit.v2';

export const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);

const defaults = () => ({
  version: 2,
  tasks: [],
  days: {},           // 'YYYY-MM-DD' -> { journal, summary, wrap }
  fired: {},          // reminder keys already shown
  settings: {
    name: 'Leo',
    hue: 258,
    theme: 'system',  // system | dark | light
    ai: 'local',      // local | claude | off
    localModel: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC',
    claudeKey: '',
    claudeModel: 'claude-haiku-5-5',
    voice: 'whisper', // whisper | browser
    whisperModel: 'onnx-community/whisper-base',
    chime: true,
    remindDefault: 15,
  },
});

export function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return seed(defaults());
    const s = JSON.parse(raw);
    const d = defaults();
    return { ...d, ...s, settings: { ...d.settings, ...(s.settings || {}) } };
  } catch {
    return seed(defaults());
  }
}

let timer = null;
export function save(state, now = false) {
  clearTimeout(timer);
  const write = () => {
    try { localStorage.setItem(KEY, JSON.stringify(state)); }
    catch (e) { console.warn('Orbit could not save', e); }
  };
  if (now) write(); else timer = setTimeout(write, 120);
}

export function exportJSON(state) {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `orbit-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export async function importJSON(file) {
  const text = await file.text();
  const s = JSON.parse(text);
  if (!s || !Array.isArray(s.tasks)) throw new Error('That file is not an Orbit backup.');
  const d = defaults();
  return { ...d, ...s, settings: { ...d.settings, ...(s.settings || {}) } };
}

function seed(s) {
  const now = new Date();
  const at = (days, h, m = 0) => { const d = new Date(now); d.setDate(d.getDate() + days); d.setHours(h, m, 0, 0); return d.toISOString(); };
  const mk = (title, due, steps = [], questions = [], notes = '') => ({
    id: uid(), title, raw: '', notes, due, remind: 15, priority: 'normal', done: false, doneAt: null,
    createdAt: now.toISOString(),
    steps: steps.map((text) => ({ id: uid(), text, done: false })),
    questions: questions.map((q) => ({ id: uid(), q, a: '' })),
  });
  s.tasks = [
    mk('Try Orbit: tap the mic and say a messy thought', at(0, Math.min(23, now.getHours() + 1)),
      ['Tap the orb button at the bottom', 'Talk the way you would to a friend', 'Check the clean title Orbit writes'],
      [], 'This is a sample task. Delete it whenever you like.'),
    mk('Answer the questions Orbit asks you', at(1, 10),
      [], ['Do you want reminders 15 minutes before by default?']),
  ];
  return s;
}
