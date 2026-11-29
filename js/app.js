import { Orb } from './orb.js';
import * as S from './store.js';
import { fmtWhen, fmtLeft, clock, toLocalInput, fromLocalInput, dayKey, sameDay } from './dates.js';
import { tidy, polish, engineLabel } from './tidy.js';
import { Voice, preloadWhisper } from './voice.js';

/* ---------- helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const ICON = {
  tick: '<svg class="tick" viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  small: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  focus: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M14 6l4 4"/></svg>',
  chev: '<svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  copy: '<svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h8"/></svg>',
  spark: '<svg viewBox="0 0 24 24"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/></svg>',
};

let state = S.load();
let tab = 'today';
const openCards = new Set();
const save = () => S.save(state);
const settings = () => state.settings;

/* ---------- look ---------- */
function applyLook() {
  const s = settings();
  document.documentElement.style.setProperty('--h', s.hue);
  if (s.theme === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = s.theme;
  [orb, micOrb, focusOrb].forEach((o) => o && o.setHue(s.hue));
}

/* ---------- orbs ---------- */
const orb = new Orb($('#orb'), { labels: $('#orbitLabels'), onLabel: (id) => openTask(id) });
const micOrb = new Orb($('#micOrb'), { points: 240, small: true });
let focusOrb = null;
applyLook();

/* ---------- task queries ---------- */
const endOfToday = () => { const d = new Date(); d.setHours(23, 59, 59, 999); return d; };
const open = () => state.tasks.filter((t) => !t.done);
const unanswered = (t) => t.questions.filter((q) => !q.a);
const byDue = (a, b) => (a.due ? +new Date(a.due) : Infinity) - (b.due ? +new Date(b.due) : Infinity) || +new Date(a.createdAt) - +new Date(b.createdAt);
function urgency(t) {
  if (!t.due || t.done) return '';
  const ms = new Date(t.due) - Date.now();
  if (ms < 0) return 'late';
  if (ms < 2 * 3600e3) return 'soon';
  if (new Date(t.due) <= endOfToday()) return 'today';
  return '';
}
function listFor(which) {
  const eod = endOfToday();
  if (which === 'today') return open().filter((t) => !t.due || new Date(t.due) <= eod).sort(byDue);
  if (which === 'soon') return open().filter((t) => t.due && new Date(t.due) > eod).sort(byDue);
  if (which === 'answers') return open().filter((t) => unanswered(t).length).sort(byDue);
  return state.tasks.filter((t) => t.done).sort((a, b) => +new Date(b.doneAt) - +new Date(a.doneAt)).slice(0, 40);
}

/* ---------- rolling digits ---------- */
function roll(el, str) {
  if (el._s === str) return;
  const shape = str.replace(/\d/g, '0');
  if (el._shape !== shape) {
    el.innerHTML = [...str].map((ch) => (/\d/.test(ch)
      ? `<span class="col"><span>${'0123456789'.split('').map((d) => `<i>${d}</i>`).join('')}</span></span>`
      : `<span class="sep">${esc(ch)}</span>`)).join('');
    el._shape = shape;
    el.setAttribute('aria-label', str);
  }
  [...str].forEach((ch, i) => {
    if (/\d/.test(ch)) el.children[i].firstElementChild.style.transform = `translateY(-${ch}em)`;
  });
  el._s = str;
}

/* ---------- hero ---------- */
function greetingWord(d = new Date()) {
  const h = d.getHours();
  return h < 5 ? 'Late night' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : h < 22 ? 'Good evening' : 'Late night';
}
let nextTask = null;
function renderHero() {
  const now = new Date();
  $('#today').textContent = now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
  $('#greet').innerHTML = `${greetingWord(now)}, <em>${esc(settings().name || 'Leo')}</em>`;
  const o = open();
  const late = o.filter((t) => urgency(t) === 'late').length;
  const today = o.filter((t) => t.due && new Date(t.due) <= endOfToday()).length;
  const qs = o.filter((t) => unanswered(t).length).length;
  const bits = [];
  if (today) bits.push(`<b>${today}</b> due today`);
  if (late) bits.push(`<b>${late}</b> overdue`);
  if (qs) bits.push(`<b>${qs}</b> waiting on your answer`);
  $('#pulseLine').innerHTML = bits.length ? bits.join(' &middot; ') : (o.length ? `${o.length} open, nothing pressing. Nice.` : 'Clear orbit. Say what is on your mind.');
  nextTask = o.filter((t) => t.due).sort(byDue)[0] || null;
  $('#nextUp').hidden = !nextTask;
  if (nextTask) $('#nextTitle').textContent = nextTask.title;
  orb.setLabels(o.sort(byDue).map((t) => ({ id: t.id, title: t.title, urgency: urgency(t) })));
  const ac = $('#answerCount');
  ac.textContent = qs ? String(qs) : '';
}

/* ---------- tabs ---------- */
function moveTabPill() {
  const btn = $(`#tabs button[data-tab="${tab}"]`);
  const pill = $('#tabPill');
  pill.style.width = btn.offsetWidth + 'px';
  pill.style.transform = `translateX(${btn.offsetLeft}px)`;
}
$('#tabs').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-tab]');
  if (!b) return;
  tab = b.dataset.tab;
  $$('#tabs button').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
  moveTabPill();
  renderList(true);
});
addEventListener('resize', moveTabPill);

/* ---------- list ---------- */
function ringDash(t) {
  const total = t.steps.length;
  const done = t.steps.filter((s) => s.done).length;
  const C = 2 * Math.PI * 13;
  const frac = t.done ? 1 : total ? done / total : 0;
  return { C, off: C * (1 - frac) };
}
function cardHTML(t, enter) {
  const u = urgency(t);
  const r = ringDash(t);
  const uq = unanswered(t);
  const stepsDone = t.steps.filter((s) => s.done).length;
  const meta = [];
  if (t.done) meta.push(`Done ${fmtWhen(t.doneAt)}`);
  else if (t.due) meta.push(`<span class="${u === 'late' ? 'late' : u === 'soon' ? 'soon' : ''}">${esc(fmtWhen(t.due))} &middot; ${esc(fmtLeft(new Date(t.due) - Date.now()))}</span>`);
  else meta.push('No date');
  if (t.steps.length) meta.push(`${stepsDone}/${t.steps.length} steps`);
  if (uq.length && !t.done) meta.push(`<span class="q">${uq.length} question${uq.length > 1 ? 's' : ''}</span>`);
  return `
  <li class="card${t.done ? ' is-done' : ''}${openCards.has(t.id) ? ' open' : ''}${enter ? ' enter' : ''}" data-id="${t.id}">
    <div class="card-row">
      <button class="check" data-act="toggle" aria-label="${t.done ? 'Mark not done' : 'Mark done'}: ${esc(t.title)}">
        <svg class="ring" viewBox="0 0 30 30"><circle class="bg" cx="15" cy="15" r="13"/><circle class="fg" cx="15" cy="15" r="13" stroke-dasharray="${r.C}" stroke-dashoffset="${r.off}"/></svg>
        ${ICON.tick}
      </button>
      <button class="title-wrap" data-act="expand" aria-expanded="${openCards.has(t.id)}">
        <div class="title">${esc(t.title)}</div>
        <div class="meta">${meta.join('')}</div>
      </button>
      <div class="card-actions">
        ${t.done ? '' : `<button class="mini hide-sm" data-act="focus" aria-label="Focus on this">${ICON.focus}</button>`}
        <button class="mini" data-act="edit" aria-label="Edit">${ICON.edit}</button>
      </div>
    </div>
    <div class="expand"><div><div class="expand-in">
      ${t.notes ? `<p class="notes">${esc(t.notes)}</p>` : ''}
      ${t.steps.length ? `<ul class="steps">${t.steps.map((s) => `
        <li class="step${s.done ? ' done' : ''}" data-act="step" data-step="${s.id}" role="checkbox" aria-checked="${s.done}" tabindex="0">
          <span class="box">${ICON.small}</span><span>${esc(s.text)}</span>
        </li>`).join('')}</ul>` : ''}
      ${t.questions.length ? `<div class="qa">${t.questions.map((q) => qaHTML(q)).join('')}</div>` : ''}
    </div></div></div>
  </li>`;
}
function qaHTML(q) {
  return `<div class="qa-item${q.a ? ' answered' : ''}" data-q="${q.id}">
    <div class="qa-q">${esc(q.q)}</div>
    ${q.a ? `<div class="qa-text">${esc(q.a)}</div>` : `<form class="qa-a" data-act="answer"><input placeholder="Answer now, or leave it for later" aria-label="${esc(q.q)}"><button class="ghost-btn" type="submit">Save</button></form>`}
  </div>`;
}
let firstRender = true;
function renderList(animate = false) {
  const items = listFor(tab);
  const ul = $('#list');
  // FLIP: remember where cards were
  const before = new Map($$('.card', ul).map((el) => [el.dataset.id, el.getBoundingClientRect().top]));
  const known = new Set(before.keys());
  const focusId = document.activeElement?.closest?.('.card')?.dataset.id;
  const focusAct = document.activeElement?.dataset?.act;
  ul.innerHTML = items.map((t) => cardHTML(t, animate || firstRender || !known.has(t.id))).join('');
  if (!reduced()) {
    $$('.card', ul).forEach((el, i) => {
      if (el.classList.contains('enter')) { el.style.animationDelay = `${Math.min(i, 8) * 45}ms`; return; }
      const top = before.get(el.dataset.id);
      if (top == null) return;
      const dy = top - el.getBoundingClientRect().top;
      if (dy) el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 450, easing: 'cubic-bezier(.32,.72,0,1)' });
    });
  }
  if (focusId) $(`.card[data-id="${focusId}"] [data-act="${focusAct || 'toggle'}"]`, ul)?.focus({ preventScroll: true });
  firstRender = false;
  const empty = $('#empty');
  empty.hidden = items.length > 0;
  const copy = {
    today: ['All clear', 'Nothing due today. Say a thought into the orb below.'],
    soon: ['Open sky', 'Nothing scheduled after today.'],
    answers: ['No questions', 'Every task has what it needs.'],
    done: ['Nothing yet', 'Finished tasks land here.'],
  }[tab];
  empty.innerHTML = `<strong>${copy[0]}</strong>${copy[1]}`;
}
function render() { renderHero(); renderList(); }

$('#list').addEventListener('click', (e) => {
  const actEl = e.target.closest('[data-act]');
  if (!actEl || actEl.tagName === 'FORM') return;
  const card = e.target.closest('.card');
  const t = state.tasks.find((x) => x.id === card?.dataset.id);
  if (!t) return;
  const act = actEl.dataset.act;
  if (act === 'toggle') toggleDone(t, actEl);
  if (act === 'expand') {
    openCards.has(t.id) ? openCards.delete(t.id) : openCards.add(t.id);
    card.classList.toggle('open');
    actEl.setAttribute('aria-expanded', String(openCards.has(t.id)));
  }
  if (act === 'edit') openTask(t.id);
  if (act === 'focus') startFocus(t.id);
  if (act === 'step') toggleStep(t, actEl.dataset.step, actEl);
});
$('#list').addEventListener('keydown', (e) => {
  if ((e.key === ' ' || e.key === 'Enter') && e.target.dataset.act === 'step') { e.preventDefault(); e.target.click(); }
});
$('#list').addEventListener('submit', (e) => {
  e.preventDefault();
  const form = e.target;
  const card = form.closest('.card');
  const t = state.tasks.find((x) => x.id === card?.dataset.id);
  const qid = form.closest('[data-q]').dataset.q;
  const val = form.querySelector('input').value.trim();
  if (!t || !val) return;
  t.questions.find((q) => q.id === qid).a = val;
  save(); render();
  toast('Answer saved', unanswered(t).length ? `${unanswered(t).length} left on this task` : 'This task has everything it needs');
});

function toggleDone(t, el) {
  t.done = !t.done;
  t.doneAt = t.done ? new Date().toISOString() : null;
  if (t.done) {
    sparks(el);
    orb.burst();
    chime(true);
    toast('Done', t.title, { label: 'Undo', run: () => { t.done = false; t.doneAt = null; save(); render(); } });
  }
  save();
  const card = el.closest('.card');
  if (card && t.done && tab !== 'done') {
    card.classList.add('is-done');
    setTimeout(() => { card.classList.add('leaving'); setTimeout(render, 280); }, 420);
    renderHero();
  } else render();
}
function toggleStep(t, sid, el) {
  const s = t.steps.find((x) => x.id === sid);
  s.done = !s.done;
  if (s.done) { orb.kick(0.5); if (t.steps.every((x) => x.done)) toast('All steps done', 'Mark the task done when you are ready.'); }
  save();
  el.classList.toggle('done', s.done);
  el.setAttribute('aria-checked', String(s.done));
  const card = el.closest('.card');
  if (card) {
    const r = ringDash(t);
    $('.ring .fg', card).style.strokeDashoffset = r.off;
    const metaSteps = $$('.meta', card)[0];
    if (metaSteps) metaSteps.innerHTML = metaSteps.innerHTML.replace(/\d+\/\d+ steps/, `${t.steps.filter((x) => x.done).length}/${t.steps.length} steps`);
  }
  if ($('#focus').hidden === false) renderFocus();
}

/* ---------- toasts (stacked) ---------- */
const toasts = [];
function layoutToasts(expanded = false) {
  toasts.forEach((tt, i) => {
    const el = tt.el;
    const y = expanded ? i * (el.offsetHeight + 8) : i * 10;
    const sc = expanded ? 1 : 1 - i * 0.05;
    el.style.transform = `translateY(${y}px) scale(${sc})`;
    el.style.opacity = i > 2 ? '0' : String(1 - (expanded ? 0 : i * 0.18));
    el.style.zIndex = String(100 - i);
  });
}
const toaster = $('#toaster');
toaster.addEventListener('mouseenter', () => layoutToasts(true));
toaster.addEventListener('mouseleave', () => layoutToasts(false));
function toast(title, sub = '', action = null, opts = {}) {
  const el = document.createElement('li');
  el.className = 'toast' + (opts.alarm ? ' alarm' : '');
  el.innerHTML = `<span class="dot"></span><div class="t-body"><div>${esc(title)}</div>${sub ? `<div class="t-sub">${esc(sub)}</div>` : ''}</div>`;
  const acts = Array.isArray(action) ? action : action ? [action] : [];
  acts.forEach((a) => {
    const b = document.createElement('button');
    b.textContent = a.label;
    b.onclick = () => { a.run(); dismiss(); };
    el.appendChild(b);
  });
  el.style.transform = 'translateY(-120%)';
  el.style.opacity = '0';
  toaster.prepend(el);
  const tt = { el };
  toasts.unshift(tt);
  requestAnimationFrame(() => requestAnimationFrame(() => layoutToasts(toaster.matches(':hover'))));
  let timer = setTimeout(dismiss, opts.ms || (acts.length ? 6000 : 3200));
  el.addEventListener('mouseenter', () => clearTimeout(timer));
  el.addEventListener('mouseleave', () => { timer = setTimeout(dismiss, 2500); });
  function dismiss() {
    clearTimeout(timer);
    const i = toasts.indexOf(tt);
    if (i < 0) return;
    toasts.splice(i, 1);
    el.style.transform = 'translateY(-120%)';
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 450);
    layoutToasts();
  }
  return dismiss;
}

/* ---------- sparks + sound ---------- */
function sparks(el) {
  if (reduced() || !el) return;
  const r = el.getBoundingClientRect();
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  for (let i = 0; i < 16; i++) {
    const s = document.createElement('span');
    s.className = 'spark';
    const a = (i / 16) * Math.PI * 2 + Math.random() * 0.3;
    const d = 26 + Math.random() * 34;
    s.style.left = cx - 3 + 'px'; s.style.top = cy - 3 + 'px';
    s.style.background = i % 2 ? 'var(--accent)' : 'var(--accent-2)';
    document.body.appendChild(s);
    s.animate([
      { transform: 'translate(0,0) scale(1)', opacity: 1 },
      { transform: `translate(${Math.cos(a) * d}px, ${Math.sin(a) * d}px) scale(0)`, opacity: 0 },
    ], { duration: 650 + Math.random() * 250, easing: 'cubic-bezier(.2,.8,.2,1)' }).onfinish = () => s.remove();
  }
}
let actx = null;
function chime(soft = false) {
  if (!settings().chime) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const now = actx.currentTime;
    (soft ? [880, 1320] : [660, 990, 1320]).forEach((f, i) => {
      const o = actx.createOscillator(), g = actx.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0, now + i * 0.09);
      g.gain.linearRampToValueAtTime(soft ? 0.05 : 0.12, now + i * 0.09 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.09 + 0.6);
      o.connect(g).connect(actx.destination);
      o.start(now + i * 0.09); o.stop(now + i * 0.09 + 0.65);
    });
  } catch {}
}

/* ---------- sheet (Vaul-style) ---------- */
const sheet = $('#sheet'), scrim = $('#scrim');
let onSheetClose = null;
let lastFocus = null;
function openSheet(html, mount) {
  lastFocus = document.activeElement;
  $('#sheetBody').innerHTML = html;
  sheet.hidden = false; scrim.hidden = false; scrim.classList.remove('out');
  sheet.style.transform = '';
  requestAnimationFrame(() => requestAnimationFrame(() => { sheet.classList.add('show'); document.body.classList.add('sheet-open'); }));
  mount?.($('#sheetBody'));
  setTimeout(() => ($('[autofocus]', sheet) || $('input,textarea,button', $('#sheetBody')))?.focus({ preventScroll: true }), 60);
}
function closeSheet() {
  if (sheet.hidden) return;
  sheet.classList.remove('show');
  sheet.style.transform = '';
  document.body.classList.remove('sheet-open');
  scrim.classList.add('out');
  const cb = onSheetClose; onSheetClose = null;
  setTimeout(() => { sheet.hidden = true; scrim.hidden = true; cb?.(); }, 420);
  lastFocus?.focus?.({ preventScroll: true });
}
scrim.addEventListener('click', closeSheet);
(() => {
  const grip = $('#grip');
  let y0 = null, dy = 0, t0 = 0;
  grip.addEventListener('pointerdown', (e) => { y0 = e.clientY; t0 = performance.now(); dy = 0; grip.setPointerCapture(e.pointerId); sheet.style.transition = 'none'; });
  grip.addEventListener('pointermove', (e) => {
    if (y0 == null) return;
    dy = Math.max(0, e.clientY - y0);
    sheet.style.transform = `translate(-50%, ${dy}px)`;
  });
  const end = () => {
    if (y0 == null) return;
    sheet.style.transition = '';
    const v = dy / (performance.now() - t0);
    if (dy > 120 || v > 0.6) closeSheet(); else sheet.style.transform = '';
    y0 = null;
  };
  grip.addEventListener('pointerup', end);
  grip.addEventListener('pointercancel', end);
})();

/* ---------- task form (used for review and edit) ---------- */
const REMINDS = [[null, 'None'], [0, 'At time'], [15, '15 min'], [60, '1 hour'], [1440, '1 day']];
function taskForm(d, mode) {
  return `
  <h2 id="sheetTitle">${mode === 'review' ? 'Here is your task' : 'Edit task'}</h2>
  <p class="sub">${mode === 'review' ? `Cleaned up by <span class="engine-tag"><i></i>${esc(d.engineName)}</span>. Change anything you like.` : 'Changes save when you press Save.'}</p>
  ${d.warning ? `<p class="diff"><b>Heads up</b>${esc(d.warning)} I used quick rules instead.</p>` : ''}
  <label class="f"><span>Title</span><input class="title-in" name="title" value="${esc(d.title)}" autofocus></label>
  <div class="row2">
    <label class="f"><span>When${d.dueText ? ` &middot; heard "${esc(d.dueText)}"` : ''}</span><input type="datetime-local" name="due" value="${esc(toLocalInput(d.due))}"></label>
    <div class="f"><span>Remind me</span><div class="seg" data-seg="remind">${REMINDS.map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${String(d.remind ?? null) === String(v)}">${l}</button>`).join('')}</div></div>
  </div>
  <div class="f"><span>Steps (yours, in order)</span>
    <ol class="edit-steps" id="editSteps">${d.steps.map((s, i) => stepRow(s, i)).join('')}</ol>
    <button type="button" class="add-line" id="addStep">${ICON.plus} Add a step</button>
  </div>
  <label class="f"><span>Notes</span><textarea name="notes" rows="2" placeholder="Anything else worth keeping">${esc(d.notes)}</textarea></label>
  ${d.questions.length || mode === 'edit' ? `<div class="f"><span>Questions for you${mode === 'review' ? ' &middot; answer now or later' : ''}</span>
    <div class="qa" id="editQs">${d.questions.map((q) => `<div class="qa-item${q.a ? ' answered' : ''}"><div class="qa-q">${esc(q.q)}</div><div class="qa-a"><input data-qid="${q.id}" value="${esc(q.a)}" placeholder="Later is fine"></div></div>`).join('')}</div>
    ${mode === 'edit' ? `<button type="button" class="add-line" id="addQ">${ICON.plus} Add a question to come back to</button>` : ''}
  </div>` : ''}
  ${d.raw ? `<details class="diff"><summary><b style="display:inline">What you said</b></summary>${esc(d.raw)}</details>` : ''}
  <div class="sheet-foot">
    ${mode === 'edit' ? '<button type="button" class="danger-link" id="del">Delete task</button>' : '<button type="button" class="secondary" id="retry">Write it again</button>'}
    <div style="display:flex;gap:8px;margin-left:auto">
      <button type="button" class="secondary" id="cancel">Cancel</button>
      <button type="button" class="primary accent" id="saveTask">${mode === 'review' ? 'Add to orbit' : 'Save'}</button>
    </div>
  </div>`;
}
const stepRow = (s, i) => `<li><span class="n">${i + 1}</span><input value="${esc(s.text)}" data-sid="${s.id}" aria-label="Step ${i + 1}"><button type="button" class="mini" data-rm aria-label="Remove step">${ICON.x}</button></li>`;

function mountForm(root, d, mode, onSave) {
  let remind = d.remind ?? null;
  root.querySelector('[data-seg="remind"]').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    remind = b.dataset.v === 'null' ? null : +b.dataset.v;
    $$('button', b.parentElement).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  });
  const list = $('#editSteps', root);
  const renumber = () => $$('li', list).forEach((li, i) => { li.querySelector('.n').textContent = i + 1; });
  $('#addStep', root).onclick = () => {
    list.insertAdjacentHTML('beforeend', stepRow({ id: S.uid(), text: '' }, list.children.length));
    list.lastElementChild.querySelector('input').focus();
  };
  list.addEventListener('click', (e) => { if (e.target.closest('[data-rm]')) { e.target.closest('li').remove(); renumber(); } });
  list.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); $('#addStep', root).click(); }
    if (e.key === 'Backspace' && !e.target.value && list.children.length) { e.preventDefault(); const li = e.target.closest('li'); const prev = li.previousElementSibling; li.remove(); renumber(); prev?.querySelector('input').focus(); }
  });
  $('#addQ', root)?.addEventListener('click', () => {
    const q = prompt('What do you still need to find out?');
    if (!q) return;
    $('#editQs', root).insertAdjacentHTML('beforeend', `<div class="qa-item"><div class="qa-q">${esc(q)}</div><div class="qa-a"><input data-qid="new" data-q="${esc(q)}" placeholder="Later is fine"></div></div>`);
  });
  $('#cancel', root).onclick = closeSheet;
  $('#saveTask', root).onclick = () => {
    const title = root.querySelector('[name=title]').value.trim();
    if (!title) { root.querySelector('[name=title]').focus(); return; }
    const oldSteps = new Map((d.steps || []).map((s) => [s.id, s]));
    const steps = $$('input', list).map((i) => ({ id: i.dataset.sid, text: i.value.trim(), done: oldSteps.get(i.dataset.sid)?.done || false })).filter((s) => s.text);
    const qs = $$('#editQs input', root).map((i) => {
      if (i.dataset.qid === 'new') return { id: S.uid(), q: i.dataset.q, a: i.value.trim() };
      const q = d.questions.find((x) => x.id === i.dataset.qid);
      return { ...q, a: i.value.trim() };
    });
    onSave({
      title,
      due: fromLocalInput(root.querySelector('[name=due]').value),
      remind,
      notes: root.querySelector('[name=notes]').value.trim(),
      steps,
      questions: qs.length ? qs : (mode === 'edit' ? [] : d.questions),
    });
    closeSheet();
  };
}

function openTask(id) {
  const t = state.tasks.find((x) => x.id === id);
  if (!t) return;
  openSheet(taskForm({ ...t, engineName: '' }, 'edit'), (root) => {
    mountForm(root, t, 'edit', (v) => {
      const dueChanged = v.due !== t.due || v.remind !== t.remind;
      Object.assign(t, v);
      if (dueChanged) t.snoozeUntil = null;
      save(); render();
      toast('Saved', t.title);
    });
    $('#del', root).onclick = () => {
      const i = state.tasks.indexOf(t);
      state.tasks.splice(i, 1);
      save(); closeSheet(); render();
      toast('Deleted', t.title, { label: 'Undo', run: () => { state.tasks.splice(i, 0, t); save(); render(); } });
    };
  });
}

/* ---------- capture: say it messy, get a clean task ---------- */
const capture = $('#capture');
const sendBtn = $('#send');
function autosize() { capture.style.height = 'auto'; capture.style.height = Math.min(160, capture.scrollHeight) + 'px'; sendBtn.disabled = !capture.value.trim(); }
capture.addEventListener('input', autosize);
capture.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('#dock').requestSubmit(); }
  if (e.key === 'Escape') capture.blur();
});
autosize();
$('#dock').addEventListener('submit', (e) => { e.preventDefault(); const raw = capture.value.trim(); if (raw) runTidy(raw); });

function thinkingHTML(msg) {
  return `<div class="thinking"><canvas id="thinkOrb"></canvas><p id="thinkMsg">${esc(msg)}</p><div class="bar" id="thinkBar" hidden><i></i></div><p class="small" id="thinkSub"></p></div>`;
}
let thinkOrb = null;
async function runTidy(raw, keepSheet = false) {
  const s = settings();
  orb.setMode('thinking');
  micOrb.setMode('thinking');
  const show = (root) => { thinkOrb = new Orb($('#thinkOrb', root), { points: 500, small: true }); thinkOrb.setHue(s.hue); thinkOrb.setMode('thinking'); };
  if (keepSheet && !sheet.hidden) { $('#sheetBody').innerHTML = thinkingHTML('Rewriting...'); show($('#sheetBody')); }
  else openSheet(thinkingHTML(s.ai === 'local' ? 'Tidying your words on this device...' : 'Tidying your words...'), show);
  const onProgress = (p, text) => {
    const bar = $('#thinkBar'); if (!bar) return;
    bar.hidden = false; bar.firstElementChild.style.width = Math.round(p * 100) + '%';
    $('#thinkMsg').textContent = p < 1 ? 'Downloading the free on-device model (first time only)' : 'Model ready. Tidying...';
    $('#thinkSub').textContent = text ? text.replace(/\[.*?\]\s*/g, '').slice(0, 90) : '';
  };
  const out = await tidy(raw, s, { onProgress });
  orb.setMode('idle'); micOrb.setMode('idle');
  const draft = {
    raw,
    title: out.title,
    notes: out.notes,
    due: out.due,
    dueText: out.dueText,
    remind: out.due ? s.remindDefault : null,
    steps: out.steps.map((text) => ({ id: S.uid(), text, done: false })),
    questions: out.questions.map((q) => ({ id: S.uid(), q, a: '' })),
    engineName: out.engine === 'rules' ? 'Quick rules' : engineLabel(s),
    warning: out.warning,
  };
  if (sheet.hidden) return; // closed while thinking
  $('#sheetBody').innerHTML = taskForm(draft, 'review');
  const root = $('#sheetBody');
  $('[name=title]', root).focus({ preventScroll: true });
  $('[name=title]', root).select();
  mountForm(root, draft, 'review', (v) => {
    const t = { id: S.uid(), raw, priority: 'normal', done: false, doneAt: null, createdAt: new Date().toISOString(), ...v };
    state.tasks.push(t);
    save();
    capture.value = ''; autosize();
    orb.burst();
    chime(true);
    render();
    if (v.remind != null) askNotify();
    const q = unanswered(t).length;
    toast('Added to your orbit', q ? `${q} question${q > 1 ? 's' : ''} waiting in Needs answer` : t.title, { label: 'Undo', run: () => { state.tasks = state.tasks.filter((x) => x !== t); save(); render(); } });
  });
  $('#retry', root).onclick = () => runTidy(raw, true);
}

/* ---------- voice ---------- */
let voice = null;
let voiceWasEmpty = true;
function makeVoice() {
  const s = settings();
  voice = new Voice({
    engine: s.voice,
    model: s.whisperModel,
    onPartial: (txt) => { $('#partial').textContent = txt; },
    onFinal: (txt) => {
      capture.value = (capture.value ? capture.value.trimEnd() + ' ' : '') + txt.trim();
      autosize();
      if (voiceWasEmpty) runTidy(capture.value.trim());
      else capture.focus();
    },
    onState: (st) => {
      const dock = $('#dock');
      dock.classList.toggle('listening', st === 'listening');
      const m = st === 'listening' ? 'listening' : st === 'thinking' || st === 'finishing' ? 'thinking' : 'idle';
      orb.setMode(m); micOrb.setMode(m);
      $('#mic').setAttribute('aria-label', st === 'listening' ? 'Stop listening' : 'Talk to Orbit');
      $('#dockHint').innerHTML = st === 'listening' ? 'Listening. Tap the orb or let go of <kbd>Space</kbd> when you are done.'
        : st === 'thinking' ? 'Turning your voice into words on this device...'
        : '<kbd>/</kbd> to type &middot; hold <kbd>Space</kbd> to talk';
      if (st === 'idle') $('#partial').textContent = '';
    },
    onProgress: (p) => {
      if (voice.state === 'thinking' || voice.state === 'finishing') $('#dockHint').textContent = `Downloading the free voice model (first time only) ${Math.round(p * 100)}%`;
    },
    onError: (msg) => toast('Voice', msg, null, { ms: 6000 }),
  });
  orb.setLevel(voice.level);
  micOrb.setLevel(voice.level);
}
makeVoice();
function toggleVoice() {
  if (voice.state === 'idle') { voiceWasEmpty = !capture.value.trim(); voice.start(); }
  else if (voice.state === 'listening') voice.stop();
}
$('#mic').addEventListener('click', toggleVoice);

/* ---------- focus mode ---------- */
let focusId = null;
function startFocus(id) {
  focusId = id;
  $('#focus').hidden = false;
  document.body.style.overflow = 'hidden';
  if (!focusOrb) { focusOrb = new Orb($('#focusOrb'), { points: 2200 }); }
  focusOrb.setHue(settings().hue);
  focusOrb.kick(1.2);
  renderFocus();
  $('#focusClose').focus();
}
function renderFocus() {
  const t = state.tasks.find((x) => x.id === focusId);
  if (!t) return endFocus();
  $('#focusTitle').textContent = t.title;
  $('#focusWhen').textContent = t.due ? fmtWhen(t.due) : 'No deadline, just focus';
  $('#focusSteps').innerHTML = t.steps.map((s) => `<li class="step${s.done ? ' done' : ''}" data-step="${s.id}" role="checkbox" aria-checked="${s.done}" tabindex="0"><span class="box">${ICON.small}</span><span>${esc(s.text)}</span></li>`).join('');
  $('#focusRoll').hidden = !t.due;
}
function endFocus() { $('#focus').hidden = true; focusId = null; document.body.style.overflow = ''; }
$('#focusClose').onclick = endFocus;
$('#focusSteps').addEventListener('click', (e) => {
  const li = e.target.closest('[data-step]');
  const t = state.tasks.find((x) => x.id === focusId);
  if (!li || !t) return;
  const s = t.steps.find((x) => x.id === li.dataset.step);
  s.done = !s.done; save(); focusOrb.kick(0.6); renderFocus(); renderList();
});
$('#focusSteps').addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); e.target.click(); } });
$('#focusDone').onclick = (e) => {
  const t = state.tasks.find((x) => x.id === focusId);
  if (!t) return;
  focusOrb.burst();
  sparks(e.currentTarget);
  t.done = true; t.doneAt = new Date().toISOString(); save(); chime(true);
  setTimeout(() => { endFocus(); render(); toast('Done', t.title, { label: 'Undo', run: () => { t.done = false; t.doneAt = null; save(); render(); } }); }, 700);
};
$('#nextFocus').onclick = () => nextTask && startFocus(nextTask.id);
$('#nextTitle').onclick = () => nextTask && openTask(nextTask.id);

/* ---------- reminders ---------- */
let notifyAsked = false;
function askNotify() {
  if (notifyAsked || !('Notification' in window) || Notification.permission !== 'default') return;
  notifyAsked = true;
  toast('Want reminders outside this tab?', 'Your browser will ask once.', { label: 'Allow', run: () => Notification.requestPermission() }, { ms: 9000 });
}
function fire(t, why) {
  chime();
  orb.kick(1.4);
  const sub = t.due ? `${fmtWhen(t.due)} (${fmtLeft(new Date(t.due) - Date.now())})` : '';
  toast(why === 'due' ? `Due now: ${t.title}` : `Reminder: ${t.title}`, sub, [
    { label: 'Snooze 15m', run: () => { t.snoozeUntil = new Date(Date.now() + 15 * 60e3).toISOString(); save(); } },
    { label: 'Focus', run: () => startFocus(t.id) },
  ], { alarm: true, ms: 20000 });
  if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
    try { const n = new Notification(t.title, { body: sub || 'Reminder from Orbit', icon: 'icon.svg', tag: t.id }); n.onclick = () => { focus(); openTask(t.id); }; } catch {}
  }
}
function checkReminders() {
  const now = Date.now();
  let changed = false;
  for (const t of open()) {
    if (t.snoozeUntil && now >= +new Date(t.snoozeUntil)) { t.snoozeUntil = null; changed = true; fire(t, 'snooze'); continue; }
    if (!t.due || t.remind == null) continue;
    const due = +new Date(t.due);
    const at = due - t.remind * 60e3;
    const key = `${t.id}|${t.due}|${t.remind}`;
    if (now >= at && now < due + 6 * 3600e3 && !state.fired[key]) {
      state.fired[key] = now; changed = true;
      fire(t, t.remind === 0 ? 'due' : 'remind');
    }
  }
  if (changed) save();
}

/* ---------- ticking ---------- */
let lastMinute = -1;
function tick() {
  const now = Date.now();
  if (nextTask && !$('#nextUp').hidden) {
    const ms = new Date(nextTask.due) - now;
    const el = $('#nextRoll');
    el.classList.toggle('late', ms < 0);
    roll(el, clock(ms));
  }
  if (focusId) {
    const t = state.tasks.find((x) => x.id === focusId);
    if (t?.due) { const ms = new Date(t.due) - now; $('#focusRoll').classList.toggle('late', ms < 0); roll($('#focusRoll'), clock(ms)); }
  }
  checkReminders();
  const m = Math.floor(now / 60000);
  if (m !== lastMinute) { lastMinute = m; renderHero(); if (sheet.hidden && !document.activeElement?.closest?.('#list')) renderList(); }
}
setInterval(tick, 1000);

/* ---------- Today's page: summary writer + journal ---------- */
let dayKeyShown = dayKey();
function dayData(k) { return (state.days[k] = state.days[k] || { journal: '', plan: '', wrap: '' }); }
function tasksOn(k) {
  const [y, mo, d] = k.split('-').map(Number);
  const start = new Date(y, mo - 1, d), end = new Date(y, mo - 1, d, 23, 59, 59, 999);
  const inDay = (iso) => iso && new Date(iso) >= start && new Date(iso) <= end;
  return {
    finished: state.tasks.filter((t) => t.done && inDay(t.doneAt)),
    dueOpen: state.tasks.filter((t) => !t.done && inDay(t.due)),
    late: state.tasks.filter((t) => !t.done && t.due && new Date(t.due) < start),
    noDate: state.tasks.filter((t) => !t.done && !t.due),
    questions: state.tasks.filter((t) => !t.done && unanswered(t).length),
    tomorrow: state.tasks.filter((t) => !t.done && t.due && new Date(t.due) > end && new Date(t.due) < new Date(+end + 86400000)).sort(byDue),
    start,
  };
}
const listWords = (arr, n = 3) => {
  const names = arr.slice(0, n).map((t) => t.title.replace(/\.$/, ''));
  if (arr.length > n) names.push(`${arr.length - n} more`);
  return names.length <= 1 ? names.join('') : names.slice(0, -1).join(', ') + ' and ' + names.at(-1);
};
const plural = (n, a, b) => (n === 1 ? a : b);
function writePlan(k) {
  const x = tasksOn(k);
  const name = settings().name || 'Leo';
  const isToday = k === dayKey();
  const out = [];
  out.push(`${isToday ? greetingWord(new Date(x.start.getTime() + 9 * 3600e3)) : 'Plan for the day'}, ${name}.`);
  if (x.dueOpen.length) {
    const first = [...x.dueOpen].sort(byDue)[0];
    out.push(`You have ${x.dueOpen.length} ${plural(x.dueOpen.length, 'thing', 'things')} due: ${listWords([...x.dueOpen].sort(byDue))}.`);
    out.push(`First up is ${first.title.replace(/\.$/, '')} at ${new Date(first.due).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.`);
  } else out.push('Nothing has a deadline today, so you get to choose.');
  if (x.late.length) out.push(`${x.late.length} ${plural(x.late.length, 'task is', 'tasks are')} overdue: ${listWords(x.late)}. Pick one to clear or move.`);
  if (x.questions.length) {
    const q = unanswered(x.questions[0])[0];
    out.push(`${x.questions.length} ${plural(x.questions.length, 'task needs', 'tasks need')} an answer from you. Start with "${q.q.replace(/\?$/, '')}?" for ${x.questions[0].title.replace(/\.$/, '')}.`);
  }
  if (!x.dueOpen.length && x.noDate.length) out.push(`Good candidates without a date: ${listWords(x.noDate)}.`);
  return out.join(' ');
}
function writeWrap(k) {
  const x = tasksOn(k);
  const out = [];
  if (x.finished.length) out.push(`You finished ${x.finished.length} ${plural(x.finished.length, 'task', 'tasks')}: ${listWords(x.finished, 4)}.`);
  else out.push('No tasks were marked done today, and that is fine. Rest counts too.');
  const steps = x.finished.reduce((n, t) => n + t.steps.length, 0);
  if (steps) out.push(`That was ${steps} ${plural(steps, 'step', 'steps')} of real work.`);
  if (x.dueOpen.length) out.push(`Still open from today: ${listWords(x.dueOpen)}.`);
  if (x.tomorrow.length) out.push(`Tomorrow starts with ${x.tomorrow[0].title.replace(/\.$/, '')} at ${new Date(x.tomorrow[0].due).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.`);
  if (x.questions.length) out.push(`${x.questions.length} ${plural(x.questions.length, 'question is', 'questions are')} still waiting on you.`);
  return out.join(' ');
}
function typeInto(el, text) {
  if (reduced()) { el.textContent = text; return; }
  clearInterval(el._t);
  let i = 0;
  el.innerHTML = '<span class="cursor"></span>';
  el._t = setInterval(() => {
    i += Math.max(1, Math.round(text.length / 120));
    el.textContent = text.slice(0, i);
    if (i < text.length) el.insertAdjacentHTML('beforeend', '<span class="cursor"></span>');
    else clearInterval(el._t);
  }, 16);
}
function openDay(k = dayKey()) {
  dayKeyShown = k;
  const d = dayData(k);
  const x = tasksOn(k);
  const date = new Date(x.start);
  const keys = [...new Set([dayKey(), ...Object.keys(state.days).filter((kk) => { const v = state.days[kk]; return v.journal || v.plan || v.wrap; })])].sort().reverse().slice(0, 21);
  if (!d.plan) d.plan = writePlan(k);
  if (!d.wrap) d.wrap = writeWrap(k);
  save();
  $('#dayInner').innerHTML = `
    <div class="day-top">
      <span class="eyebrow">Today's page</span>
      <button class="icon-btn" id="dayClose" aria-label="Close">${ICON.x}</button>
    </div>
    <h1>${esc(date.toLocaleDateString([], { weekday: 'long' }))}, <em>${esc(date.toLocaleDateString([], { month: 'short', day: 'numeric' }))}</em></h1>
    ${keys.length > 1 ? `<div class="history" role="group" aria-label="Past days">${keys.map((kk) => `<button data-day="${kk}" aria-pressed="${kk === k}">${kk === dayKey() ? 'Today' : new Date(kk + 'T12:00').toLocaleDateString([], { month: 'short', day: 'numeric' })}</button>`).join('')}</div><div style="height:18px"></div>` : ''}
    <div class="stats">
      <div class="stat"><b>${x.finished.length}</b><span>finished</span></div>
      <div class="stat"><b>${x.dueOpen.length}</b><span>still due</span></div>
      <div class="stat"><b>${x.late.length}</b><span>overdue</span></div>
      <div class="stat"><b>${x.questions.length}</b><span>need an answer</span></div>
    </div>
    <div class="paper">
      <h3>Morning plan <span class="engine-tag"><i></i>written from your tasks</span></h3>
      <p class="summary-text" id="planText"></p>
      <div class="paper-actions">
        <button class="ghost-btn" data-day-act="plan-redo">Write it again</button>
        <button class="ghost-btn" data-day-act="plan-polish">${ICON.spark} Make it read nicer</button>
        <button class="ghost-btn" data-day-act="plan-copy">Copy</button>
      </div>
    </div>
    <div class="paper">
      <h3>Evening wrap</h3>
      <p class="summary-text" id="wrapText"></p>
      <div class="paper-actions">
        <button class="ghost-btn" data-day-act="wrap-redo">Write it again</button>
        <button class="ghost-btn" data-day-act="wrap-polish">${ICON.spark} Make it read nicer</button>
        <button class="ghost-btn" data-day-act="wrap-copy">Copy</button>
      </div>
    </div>
    <div class="paper">
      <h3>Your words for the day <span class="small" id="jSaved"></span></h3>
      <textarea id="journal" placeholder="Dump the day here, messy is fine. Then press Fix my words.">${esc(d.journal)}</textarea>
      <div class="paper-actions">
        <button class="primary accent" data-day-act="j-fix">${ICON.spark} Fix my words</button>
        <button class="ghost-btn" data-day-act="j-copy">Copy</button>
      </div>
    </div>`;
  $('#day').hidden = false;
  document.body.style.overflow = 'hidden';
  typeInto($('#planText'), d.plan);
  setTimeout(() => typeInto($('#wrapText'), d.wrap), 350);
  $('#dayClose').focus();
}
function closeDay() { $('#day').hidden = true; document.body.style.overflow = ''; }
$('#openDay').onclick = () => openDay();
$('#day').addEventListener('click', async (e) => {
  if (e.target.closest('#dayClose')) return closeDay();
  const h = e.target.closest('[data-day]');
  if (h) return openDay(h.dataset.day);
  const b = e.target.closest('[data-day-act]');
  if (!b) return;
  const k = dayKeyShown, d = dayData(k);
  const [which, act] = b.dataset.dayAct.split('-');
  const s = settings();
  const busy = (on, label) => { b.disabled = on; if (label) b.lastChild.textContent = ' ' + label; };
  if (which === 'j') {
    const ta = $('#journal');
    if (act === 'copy') { await navigator.clipboard?.writeText(ta.value); return toast('Copied'); }
    if (!ta.value.trim()) return ta.focus();
    const before = ta.value;
    busy(true, 'Fixing...');
    const r = await polish(before, s, { onProgress: (p) => { b.lastChild.textContent = ` Downloading model ${Math.round(p * 100)}%`; } });
    busy(false, 'Fix my words');
    ta.value = r.text; d.journal = r.text; save();
    toast('Words fixed', r.warning ? `Used quick rules: ${r.warning}` : `By ${r.engine === 'rules' ? 'quick rules' : engineLabel(s)}`, { label: 'Undo', run: () => { ta.value = before; d.journal = before; save(); } });
    return;
  }
  const key = which === 'plan' ? 'plan' : 'wrap';
  const el = which === 'plan' ? $('#planText') : $('#wrapText');
  if (act === 'copy') { await navigator.clipboard?.writeText(d[key]); return toast('Copied'); }
  if (act === 'redo') { d[key] = which === 'plan' ? writePlan(k) : writeWrap(k); save(); return typeInto(el, d[key]); }
  if (act === 'polish') {
    busy(true, 'Writing...');
    el.innerHTML = '<span class="cursor"></span>';
    const r = await polish(d[key], s, { style: 'summary', onProgress: (p) => { b.lastChild.textContent = ` Downloading model ${Math.round(p * 100)}%`; } });
    busy(false, 'Make it read nicer');
    if (r.warning) toast('Kept the plain version', r.warning, null, { ms: 6000 });
    else d[key] = r.text;
    save(); typeInto(el, d[key]);
  }
});
let jTimer;
$('#day').addEventListener('input', (e) => {
  if (e.target.id !== 'journal') return;
  dayData(dayKeyShown).journal = e.target.value;
  clearTimeout(jTimer);
  jTimer = setTimeout(() => { save(); const el = $('#jSaved'); if (el) el.textContent = 'saved'; setTimeout(() => el && (el.textContent = ''), 1200); }, 400);
});

/* ---------- settings ---------- */
const HUES = [258, 220, 190, 160, 130, 40, 18, 330];
const MODELS = [
  ['Qwen2.5-1.5B-Instruct-q4f16_1-MLC', 'Qwen 2.5 1.5B (best, about 1 GB)'],
  ['Llama-3.2-1B-Instruct-q4f16_1-MLC', 'Llama 3.2 1B (about 0.9 GB)'],
  ['Qwen2.5-0.5B-Instruct-q4f16_1-MLC', 'Qwen 2.5 0.5B (lightest, about 0.4 GB)'],
];
const WHISPERS = [
  ['onnx-community/whisper-base', 'Whisper base (good, about 80 MB)'],
  ['onnx-community/whisper-tiny.en', 'Whisper tiny, English (fastest, about 40 MB)'],
  ['onnx-community/whisper-small', 'Whisper small (most accurate, about 250 MB)'],
];
function settingsHTML() {
  const s = settings();
  const seg = (name, opts, cur) => `<div class="seg" data-set="${name}">${opts.map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${String(cur) === String(v)}">${l}</button>`).join('')}</div>`;
  const notif = !('Notification' in window) ? 'Not supported here' : Notification.permission === 'granted' ? 'On' : Notification.permission === 'denied' ? 'Blocked in browser settings' : 'Off';
  return `
  <h2 id="sheetTitle">Make it yours</h2>
  <p class="sub">Everything stays in this browser. Nothing is sent anywhere unless you add a Claude key.</p>
  <label class="f"><span>Your name</span><input data-set-input="name" value="${esc(s.name)}"></label>
  <div class="f"><span>Orbit colour</span><div class="hues" data-set="hue">${HUES.map((h) => `<button type="button" data-v="${h}" aria-pressed="${s.hue === h}" style="background:hsl(${h} 90% 62%)" aria-label="Hue ${h}"></button>`).join('')}</div></div>
  <div class="f"><span>Theme</span>${seg('theme', [['system', 'Match system'], ['dark', 'Dark'], ['light', 'Light']], s.theme)}</div>

  <div class="f"><span>Word tidying</span>${seg('ai', [['local', 'On this device'], ['claude', 'Claude key'], ['off', 'Quick rules']], s.ai)}
    <p class="small" style="margin:4px 0 0">${s.ai === 'local' ? 'A free open model runs in your browser with WebGPU. It downloads once, then works offline. Best in Chrome or Edge.' : s.ai === 'claude' ? 'Uses your own Anthropic API key from this browser. Sharpest results, costs a fraction of a cent per task.' : 'Instant grammar fixes, filler-word removal and date reading. No download.'}</p>
  </div>
  ${s.ai === 'local' ? `<label class="f"><span>On-device model</span><select data-set-input="localModel">${MODELS.map(([v, l]) => `<option value="${v}"${v === s.localModel ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
    <div class="f"><button type="button" class="secondary" id="dlModel">Download it now</button><div class="bar" id="dlBar" hidden><i></i></div><span class="small" id="dlText"></span></div>` : ''}
  ${s.ai === 'claude' ? `<div class="row2"><label class="f"><span>Anthropic API key</span><input type="password" data-set-input="claudeKey" value="${esc(s.claudeKey)}" placeholder="sk-ant-..." autocomplete="off"></label>
    <label class="f"><span>Model</span><input data-set-input="claudeModel" value="${esc(s.claudeModel)}"></label></div>
    <p class="small" style="margin:-8px 0 16px">The key is saved only in this browser. Don't use Orbit on a shared computer with a key saved.</p>` : ''}

  <div class="f"><span>Voice</span>${seg('voice', [['whisper', 'Whisper on device'], ['browser', 'Browser speech']], s.voice)}
    <p class="small" style="margin:4px 0 0">${s.voice === 'whisper' ? 'Open-source Whisper runs in your browser, so your voice never leaves the device.' : 'Uses the browser\'s own speech service and shows words as you talk. In Chrome, audio goes to Google.'}</p>
  </div>
  ${s.voice === 'whisper' ? `<label class="f"><span>Whisper model</span><select data-set-input="whisperModel">${WHISPERS.map(([v, l]) => `<option value="${v}"${v === s.whisperModel ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
    <div class="f"><button type="button" class="secondary" id="dlVoice">Download voice model now</button><div class="bar" id="vBar" hidden><i></i></div></div>` : ''}

  <div class="f"><span>Default reminder</span>${seg('remindDefault', REMINDS.filter(([v]) => v !== null), s.remindDefault)}</div>
  <div class="setting-row"><div>Sound<p>A soft chime for reminders and finished tasks</p></div><button class="switch" role="switch" aria-checked="${s.chime}" data-toggle="chime" aria-label="Sound"></button></div>
  <div class="setting-row"><div>Browser notifications<p>${notif}. Reminders only fire while Orbit is open in a tab.</p></div>${'Notification' in window && Notification.permission === 'default' ? '<button class="ghost-btn" id="notifBtn">Turn on</button>' : ''}</div>
  <div class="setting-row"><div>Backup<p>Your tasks and journal live in this browser. Save a copy now and then.</p></div>
    <div style="display:flex;gap:6px"><button class="ghost-btn" id="exportBtn">Export</button><label class="ghost-btn" style="display:inline-grid;place-items:center;cursor:pointer">Import<input type="file" accept="application/json" id="importIn" hidden></label></div></div>
  <div class="sheet-foot"><span class="small">Orbit v2</span><button class="primary" id="doneSettings">Done</button></div>`;
}
function openSettings() {
  openSheet(settingsHTML(), mountSettings);
}
function mountSettings(root) {
  const s = settings();
  root.onclick = (e) => {
    const b = e.target.closest('[data-set] button');
    if (b) {
      const key = b.closest('[data-set]').dataset.set;
      let v = b.dataset.v;
      if (key === 'hue' || key === 'remindDefault') v = +v;
      s[key] = v; save(); applyLook();
      if (key === 'voice') makeVoice();
      const y = $('.sheet-body').scrollTop;
      $('#sheetBody').innerHTML = settingsHTML(); mountSettings($('#sheetBody'));
      $('.sheet-body').scrollTop = y;
      return;
    }
    const sw = e.target.closest('[data-toggle]');
    if (sw) { s[sw.dataset.toggle] = !s[sw.dataset.toggle]; sw.setAttribute('aria-checked', String(s[sw.dataset.toggle])); save(); }
  };
  $$('[data-set-input]', root).forEach((i) => i.addEventListener('change', () => {
    s[i.dataset.setInput] = i.value.trim(); save();
    if (i.dataset.setInput === 'whisperModel') makeVoice();
    render();
  }));
  $('#doneSettings', root).onclick = closeSheet;
  $('#notifBtn', root)?.addEventListener('click', async () => { await Notification.requestPermission(); $('#sheetBody').innerHTML = settingsHTML(); mountSettings($('#sheetBody')); });
  $('#exportBtn', root).onclick = () => S.exportJSON(state);
  $('#importIn', root).onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const next = await S.importJSON(f);
      const prev = state;
      state = next; save(); applyLook(); render(); closeSheet();
      toast('Backup loaded', `${state.tasks.length} tasks`, { label: 'Undo', run: () => { state = prev; save(); applyLook(); render(); } });
    } catch (err) { toast('Could not import', err.message); }
  };
  $('#dlModel', root)?.addEventListener('click', async (e) => {
    const b = e.currentTarget; b.disabled = true;
    const bar = $('#dlBar', root); bar.hidden = false;
    const r = await tidy('test the model tomorrow', { ...s }, { onProgress: (p, t) => { bar.firstElementChild.style.width = p * 100 + '%'; $('#dlText', root).textContent = t.replace(/\[.*?\]\s*/g, '').slice(0, 80); } });
    b.disabled = false;
    $('#dlText', root).textContent = r.warning ? r.warning : 'Ready. It now works offline in this browser.';
  });
  $('#dlVoice', root)?.addEventListener('click', async (e) => {
    const b = e.currentTarget; b.disabled = true; b.textContent = 'Downloading...';
    const bar = $('#vBar', root); bar.hidden = false;
    try {
      await preloadWhisper(s.whisperModel, (p) => { bar.firstElementChild.style.width = p * 100 + '%'; });
      b.textContent = 'Voice model ready';
    } catch (err) { b.disabled = false; b.textContent = 'Try again'; toast('Voice model', err.message); }
  });
}
$('#openSettings').onclick = openSettings;
$('#brand').onclick = () => scrollTo({ top: 0, behavior: reduced() ? 'auto' : 'smooth' });

/* ---------- keyboard ---------- */
const typing = (el) => el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
let spaceHeld = false;
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (!sheet.hidden) return closeSheet();
    if (!$('#day').hidden) return closeDay();
    if (focusId) return endFocus();
    if (voice.state === 'listening') return voice.cancel();
  }
  if (typing(e.target) || !sheet.hidden || !$('#day').hidden) return;
  if (e.key === '/' || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k')) { e.preventDefault(); capture.focus(); }
  if (e.code === 'Space' && !e.repeat && !focusId && (e.target === document.body || e.target === document.documentElement)) {
    e.preventDefault(); spaceHeld = true; voiceWasEmpty = !capture.value.trim(); voice.start();
  }
});
addEventListener('keyup', (e) => {
  if (e.code === 'Space' && spaceHeld) { spaceHeld = false; e.preventDefault(); if (voice.state === 'listening') voice.stop(); else setTimeout(() => voice.state === 'listening' && voice.stop(), 400); }
});
// Keep focus inside the sheet
sheet.addEventListener('keydown', (e) => {
  if (e.key !== 'Tab') return;
  const f = $$('button:not([disabled]),input,textarea,select,summary,[tabindex="0"]', sheet).filter((x) => x.offsetParent);
  if (!f.length) return;
  if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f.at(-1).focus(); }
  else if (!e.shiftKey && document.activeElement === f.at(-1)) { e.preventDefault(); f[0].focus(); }
});

/* ---------- go ---------- */
render();
requestAnimationFrame(moveTabPill);
document.fonts?.ready.then(moveTabPill);
addEventListener('storage', (e) => { if (e.key === 'orbit.v2') { state = S.load(); applyLook(); render(); } });
matchMedia('(prefers-color-scheme: light)').addEventListener?.('change', () => applyLook());
