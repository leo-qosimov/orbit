// Natural-language dates ("tomorrow at 5", "next friday", "in 2 hours") with chrono-node.
let chrono = null;
const ready = import('https://cdn.jsdelivr.net/npm/chrono-node@2.10.3/+esm')
  .then((m) => { chrono = m; })
  .catch(() => { chrono = null; });

export async function parseWhen(text, ref = new Date()) {
  await ready;
  if (!chrono || !text) return null;
  const results = chrono.parse(text, ref, { forwardDate: true });
  if (!results.length) return null;
  const r = results[0];
  const d = r.start.date();
  // A date with no time means end of the working day.
  if (!r.start.isCertain('hour')) d.setHours(17, 0, 0, 0);
  // "at 5" with no am/pm almost always means the afternoon.
  else if (!r.start.isCertain('meridiem') && d.getHours() >= 1 && d.getHours() <= 7) d.setHours(d.getHours() + 12);
  if (d < ref) d.setDate(d.getDate() + 1);
  return { date: d, text: r.text, index: r.index };
}

export const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function fmtWhen(iso) {
  if (!iso) return '';
  const d = new Date(iso), now = new Date();
  const tm = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const tmr = new Date(now); tmr.setDate(now.getDate() + 1);
  const yst = new Date(now); yst.setDate(now.getDate() - 1);
  if (sameDay(d, now)) return `Today ${tm}`;
  if (sameDay(d, tmr)) return `Tomorrow ${tm}`;
  if (sameDay(d, yst)) return `Yesterday ${tm}`;
  const diff = (d - now) / 86400000;
  if (diff > 0 && diff < 6) return `${d.toLocaleDateString([], { weekday: 'long' })} ${tm}`;
  return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${tm}`;
}

export function fmtLeft(ms) {
  const late = ms < 0; ms = Math.abs(ms);
  const m = Math.round(ms / 60000);
  let s;
  if (m < 1) s = 'now';
  else if (m < 60) s = `${m}m`;
  else if (m < 60 * 24) s = `${Math.floor(m / 60)}h ${m % 60}m`;
  else s = `${Math.floor(m / 1440)}d ${Math.floor((m % 1440) / 60)}h`;
  if (s === 'now') return late ? 'just now' : 'now';
  return late ? `${s} late` : `in ${s}`;
}

// "02:14:09" style string, or "3d 04:10" for far away
export function clock(ms) {
  const neg = ms < 0; ms = Math.abs(ms);
  const sec = Math.floor(ms / 1000);
  const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  const p = (n) => String(n).padStart(2, '0');
  const body = d > 0 ? `${d}d ${p(h)}:${p(m)}:${p(s)}` : `${p(h)}:${p(m)}:${p(s)}`;
  return (neg ? '-' : '') + body;
}

export function toLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
export const fromLocalInput = (v) => (v ? new Date(v).toISOString() : null);
