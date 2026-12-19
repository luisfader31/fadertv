// Lógica pura de la grilla: qué está al aire en un momento dado.
// La usan el reproductor (player/tv.js) y las pruebas (test/).
export const DAY = 86400;

// Día de la semana (0 = domingo) y segundos desde la medianoche en la zona del canal.
export function channelTime(timezone, date = new Date()) {
  const fmt = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, weekday: "short", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
  const p = Object.fromEntries(fmt.formatToParts(date).map(x => [x.type, x.value]));
  const wd = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[p.weekday];
  return { wd, s: +p.hour * 3600 + +p.minute * 60 + +p.second + (date.getTime() % 1000) / 1000 };
}

// Qué suena en el momento n: el ítem del día, desde qué segundo y cuánto le queda.
export function locate(G, n) {
  const items = G.days.find(d => d.weekday === n.wd).items;
  let lo = 0, hi = items.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (items[mid][0] <= n.s) lo = mid; else hi = mid - 1; }
  const [start, id] = items[lo];
  const end = lo + 1 < items.length ? items[lo + 1][0] : DAY;
  return { wd: n.wd, i: lo, id, start, end, offset: n.s - start, left: end - n.s, key: n.wd + ":" + lo };
}

// Los próximos n videos (sin cortinas), cruzando la medianoche si hace falta.
export function upcoming(G, L, n = 5) {
  const out = [];
  let wd = L.wd, i = L.i + 1, guard = 0;
  while (out.length < n && guard++ < 5000) {
    const items = G.days.find(d => d.weekday === wd).items;
    if (i >= items.length) { wd = (wd + 1) % 7; i = 0; continue; }
    const [start, id] = items[i++];
    if (!G.library[id].ident) out.push({ start, id, wd });
  }
  return out;
}

export function daypart(G, s) {
  const hm = x => { const [h, m] = x.split(":").map(Number); return h * 3600 + m * 60; };
  return G.dayparts.find(p => s >= hm(p.from) && s < hm(p.to)) || G.dayparts[0];
}

export const clock = s => { s = Math.floor(((s % DAY) + DAY) % DAY); return String(Math.floor(s / 3600)).padStart(2, "0") + ":" + String(Math.floor(s / 60) % 60).padStart(2, "0"); };
export const mmss = s => { s = Math.max(0, Math.floor(s)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
