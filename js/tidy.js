// Turns a messy thought into a clean task: a clear title, your own steps with the
// grammar fixed, and questions about what's missing. It never invents steps.
//
// Engines:
//  - local:  a small model that runs in your browser with WebGPU (free, private)
//  - claude: your own Anthropic API key (stored only in this browser)
//  - off:    rules only, instant, no download
import { parseWhen } from './dates.js';

let progressCb = null;
let engineP = null;
let engineModel = null;

export const engineLabel = (s) => (s.ai === 'claude' ? 'Claude' : s.ai === 'local' ? 'On-device model' : 'Quick rules');

/* ---------- Rules: always run, and the fallback for everything ---------- */
const FIX = [
  [/\bi\b/g, 'I'], [/\bim\b/gi, "I'm"], [/\bive\b/gi, "I've"], [/\bill\b(?= (do|be|call|send|go|get|need|have|try|make|check|fix|finish|write))/gi, "I'll"],
  [/\bdont\b/gi, "don't"], [/\bcant\b/gi, "can't"], [/\bwont\b/gi, "won't"], [/\bdoesnt\b/gi, "doesn't"], [/\bdidnt\b/gi, "didn't"],
  [/\bisnt\b/gi, "isn't"], [/\bwasnt\b/gi, "wasn't"], [/\bthats\b/gi, "that's"], [/\bwhats\b/gi, "what's"], [/\blets\b/gi, "let's"],
  [/\bu\b/gi, 'you'], [/\bur\b/gi, 'your'], [/\br\b/gi, 'are'], [/\bpls\b|\bplz\b/gi, 'please'], [/\bthx\b/gi, 'thanks'],
  [/\badn\b/gi, 'and'], [/\bteh\b/gi, 'the'], [/\bwiht\b/gi, 'with'], [/\bwnat\b/gi, 'want'], [/\bneeed\b/gi, 'need'],
  [/\bgonna\b/gi, 'going to'], [/\bwanna\b/gi, 'want to'], [/\bgotta\b/gi, 'have to'], [/\bkinda\b/gi, 'kind of'],
  [/\btmrw\b|\btmr\b|\btomorow\b|\btommorow\b/gi, 'tomorrow'], [/\btonite\b/gi, 'tonight'], [/\bw\/\b/gi, 'with'],
  [/\bintreactive\b/gi, 'interactive'], [/\bdeadine\b/gi, 'deadline'], [/\bbecuase\b|\bbcz\b|\bcuz\b/gi, 'because'],
  [/\b(a)\s+(?=[aeio]\w)/g, 'an '], [/\b(A)\s+(?=[aeio]\w)/g, 'An '],
  [/\bremainders?\b/gi, (m) => (m.endsWith('s') ? 'reminders' : 'reminder')],
];
const FILLER = [
  /\b(um+|uh+|erm+|hmm+|ah+)\b,?\s*/gi, /\byou know,?\s*/gi, /\bi mean,?\s*/gi, /\blike,\s*/gi,
  /\bbasically,?\s*/gi, /\bhonestly,?\s*/gi, /\bliterally\s*/gi, /\bactually,?\s*/gi,
  /\b(kind|sort) of\s+/gi, /\bso yeah,?\s*/gi, /^(so|okay|ok|alright|yeah|hey|well),?\s+/i, /\bor whatever\b/gi,
  /\bif you would be honest,?\s*/gi, /\bjust\s+(?=\w)/gi,
];

export function cleanText(s) {
  let t = ' ' + String(s || '').replace(/\s+/g, ' ').trim() + ' ';
  for (const re of FILLER) t = t.replace(re, ' ');
  for (const [re, to] of FIX) t = t.replace(re, to);
  t = t.replace(/\s+([,.!?;:])/g, '$1').replace(/([,.!?;:])(?=[^\s\d])/g, '$1 ').replace(/\s{2,}/g, ' ').replace(/,\s*,/g, ',').trim();
  t = t.replace(/(^|[.!?]\s+)([a-z])/g, (m, a, b) => a + b.toUpperCase());
  if (t && !/[.!?]$/.test(t)) t += '.';
  return t;
}

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const stripEnd = (s) => s.replace(/[\s,.;:!]+$/, '').replace(/\s+(and|then|or|but|so)$/i, '').replace(/[\s,.;:!]+$/, '').trim();

function splitSteps(raw) {
  const lines = raw.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const bullet = /^(?:[-*•]|\d+[.)]|step \d+:?)\s*/i;
  const bl = lines.filter((l) => bullet.test(l));
  if (bl.length >= 1 && lines.length > 1) {
    return { head: lines.filter((l) => !bullet.test(l)).join(' '), steps: bl.map((l) => l.replace(bullet, '')) };
  }
  const flat = raw.replace(/\s+/g, ' ');
  const stepsIdx = flat.search(/\bsteps?\s*(are|is)?\s*:/i);
  if (stepsIdx >= 0) {
    const head = flat.slice(0, stepsIdx);
    const tail = flat.slice(stepsIdx).replace(/^\bsteps?\s*(are|is)?\s*:/i, '');
    return { head, steps: tail.split(/[,;]|\bthen\b|\band then\b/i).map((x) => x.trim()).filter(Boolean) };
  }
  const MARK = /\b(first(?:ly)?|second(?:ly)?|and then|then|after that|next|finally|lastly)\b[,:]?\s*/i;
  const count = (flat.match(new RegExp(MARK.source, 'gi')) || []).length;
  if (count >= 2) {
    const parts = flat.split(new RegExp(MARK.source, 'gi'));
    const cleaned = parts
      .filter((p) => p && !/^(first(?:ly)?|second(?:ly)?|and then|then|after that|next|finally|lastly)$/i.test(p.trim()))
      .map((p) => p.replace(/^[,.\s]+|[,.\s]+$/g, '').replace(/^and\s+/i, ''))
      .filter(Boolean);
    if (cleaned.length >= 3) return { head: cleaned[0], steps: cleaned.slice(1) };
  }
  return { head: raw, steps: [] };
}

function makeTitle(sentence) {
  let t = sentence.trim();
  t = t.replace(/^(so|okay|ok|alright|hey|well|yeah)[,\s]+/i, '');
  t = t.replace(/^(i|we)\s+(really\s+)?(do\s+)?(need|have|want|got|should|must|gotta)\s+((from\s+)?(you|u)\s+)?(to\s+)?/i, '');
  t = t.replace(/^(i('m| am)\s+going\s+to|i('ll| will)|remind me to|don'?t forget to|need to|have to|todo:?|task:?|i\s+do\s+need\s+(from\s+you\s+)?to)\s*/i, '');
  t = t.replace(/\b(for me|please|asap)\b/gi, '').replace(/\s{2,}/g, ' ');
  t = stripEnd(t).replace(/\s+(by|on|at|before|until|for)$/i, '');
  if (t.length > 72) { t = t.slice(0, 72); t = t.slice(0, t.lastIndexOf(' ')) || t; }
  return cap(stripEnd(t));
}

const VAGUE = /\b(stuff|things|something|somewhere|someone|that thing|the thing|etc)\b/i;

export function rulesQuestions(task, raw) {
  const q = [];
  if (!task.due) q.push('When does this need to be done?');
  if (!task.steps.length && (task.title.split(' ').length >= 7 || raw.split(/\s+/).length > 22)) q.push('What are the steps? Say "none" if it is one action.');
  const v = raw.match(VAGUE);
  if (v) q.push(`What exactly do you mean by "${v[0]}"?`);
  if (/\b(call|email|text|message|meet|ask|tell)\s+(someone|somebody|them|back)\b|\b(call|email|text|meet)\s*[.!]?$/i.test(raw)) q.push('Who is this with?');
  return q.slice(0, 3);
}

export async function tidyRules(raw) {
  const when = await parseWhen(raw);
  let src = raw;
  if (when) src = src.replace(when.text, ' ').replace(/\s+(by|on|at|before|until)\s*([,.]|$)/i, '$2');
  const { head, steps } = splitSteps(src);
  const cleanHead = cleanText(head);
  const sentences = cleanHead.match(/[^.!?]+[.!?]+/g) || [cleanHead];
  const title = makeTitle(sentences[0] || cleanHead) || 'New task';
  const notes = sentences.slice(1).join(' ').trim();
  const cleanSteps = steps.map((s) => stripEnd(cleanText(s))).filter((s) => s.length > 1).map(cap);
  const task = { title, notes, steps: cleanSteps, due: when ? when.date.toISOString() : null, dueText: when?.text || '' };
  task.questions = rulesQuestions(task, raw);
  return task;
}

/* ---------- AI engines ---------- */
const SYSTEM = (today) => `You turn one person's raw, spoken-style note into a single clean task.
Today is ${today}.
Rules:
- "title": a short, specific, imperative title (max 9 words) that says exactly what they want. No date words.
- "notes": their extra context, with grammar and wording fixed. Keep their meaning and voice. Empty string if none.
- "steps": ONLY steps the person actually said, in order, grammar fixed, each short and imperative. Never invent or add steps. Empty array if they gave none.
- "questions": up to 3 short questions about information that is missing and needed to do this task (who, what exactly, when, where, which). Do not ask about things they already said.
Reply with JSON only: {"title":"","notes":"","steps":[],"questions":[]}`;

const words = (s) => new Set(String(s).toLowerCase().match(/[a-z0-9']{3,}/g) || []);
function onlyTheirs(steps, raw) {
  const rw = words(raw);
  return steps.filter((s) => {
    const sw = [...words(s)];
    if (!sw.length) return false;
    return sw.filter((w) => rw.has(w) || rw.has(w.replace(/s$/, ''))).length / sw.length >= 0.5;
  });
}

function parseJSON(text) {
  const m = String(text).match(/\{[\s\S]*\}/);
  if (!m) throw new Error('The model did not return JSON.');
  return JSON.parse(m[0]);
}

async function localEngine(model) {
  if (!('gpu' in navigator)) throw new Error('This browser has no WebGPU, so the on-device model cannot run here. Chrome or Edge on a laptop works best.');
  if (engineP && engineModel === model) return engineP;
  engineModel = model;
  engineP = (async () => {
    const webllm = await import('https://esm.run/@mlc-ai/web-llm@0.2.89');
    return webllm.CreateMLCEngine(model, {
      initProgressCallback: (r) => progressCb && progressCb(r.progress ?? 0, r.text || ''),
    });
  })();
  engineP.catch(() => { engineP = null; engineModel = null; });
  return engineP;
}

export function localReady() { return !!engineP; }

async function askLocal(settings, system, user, json) {
  const engine = await localEngine(settings.localModel);
  const res = await engine.chat.completions.create({
    messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    temperature: 0.2,
    max_tokens: 600,
    ...(json ? { response_format: { type: 'json_object' } } : {}),
  });
  return res.choices?.[0]?.message?.content || '';
}

async function askClaude(settings, system, user) {
  if (!settings.claudeKey) throw new Error('Add your Anthropic API key in Settings first.');
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': settings.claudeKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({ model: settings.claudeModel || 'claude-haiku-5-5', max_tokens: 700, system, messages: [{ role: 'user', content: user }] }),
  });
  if (!r.ok) {
    let msg = `Claude said ${r.status}.`;
    try { const j = await r.json(); if (j?.error?.message) msg = j.error.message; } catch {}
    throw new Error(msg);
  }
  const j = await r.json();
  return (j.content || []).map((c) => c.text || '').join('');
}

async function ask(settings, system, user, json = false) {
  if (settings.ai === 'claude') return askClaude(settings, system, user);
  if (settings.ai === 'local') return askLocal(settings, system, user, json);
  throw new Error('AI is off.');
}

export async function tidy(raw, settings, { onProgress } = {}) {
  progressCb = onProgress || null;
  const base = await tidyRules(raw);
  if (settings.ai === 'off') return { ...base, engine: 'rules' };
  try {
    const today = new Date().toLocaleDateString([], { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    const out = parseJSON(await ask(settings, SYSTEM(today), raw, true));
    const steps = onlyTheirs((Array.isArray(out.steps) ? out.steps : []).map((s) => stripEnd(String(s))).filter(Boolean), raw);
    const task = {
      title: makeTitle(String(out.title || base.title)) || base.title,
      notes: String(out.notes || '').trim(),
      steps: steps.length ? steps.map(cap) : base.steps,
      due: base.due,
      dueText: base.dueText,
    };
    const qs = (Array.isArray(out.questions) ? out.questions : []).map((q) => String(q).trim()).filter(Boolean);
    if (!task.due && !qs.some((q) => /\bwhen\b|deadline|due/i.test(q))) qs.unshift('When does this need to be done?');
    task.questions = qs.slice(0, 3);
    return { ...task, engine: settings.ai };
  } catch (e) {
    return { ...base, engine: 'rules', warning: e.message };
  } finally {
    progressCb = null;
  }
}

/* ---------- Polishing free text (journal, summaries) ---------- */
export async function polish(text, settings, { onProgress, style = 'journal' } = {}) {
  progressCb = onProgress || null;
  try {
    if (settings.ai === 'off') return { text: cleanText(text), engine: 'rules' };
    const sys = style === 'summary'
      ? 'Rewrite this daily summary so it reads warm, clear and short, in second person ("you"). Keep every fact, add none. Plain text, no lists, max 90 words.'
      : 'Fix the grammar, spelling and wording of this journal entry. Keep the person\'s voice, meaning and first person. Do not add facts. Return only the corrected text.';
    const out = await ask(settings, sys, text, false);
    return { text: out.trim() || cleanText(text), engine: settings.ai };
  } catch (e) {
    return { text: cleanText(text), engine: 'rules', warning: e.message };
  } finally {
    progressCb = null;
  }
}
