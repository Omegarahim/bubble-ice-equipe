// Petites aides partagées.
export const pad = (n) => String(n).padStart(2, "0");
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseYmd = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
export const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
export const today = () => ymd(new Date());
export const mondayOf = (d) => addDays(d, -((d.getDay() + 6) % 7));
// Pointage arrondi à 5 minutes près (demande de Séphora via le Copilote #6) : 20:01-20:02 → 20:00, 20:03-20:04 → 20:05.
export const nowHM5 = () => { const d = new Date(), t = Math.round((d.getHours() * 60 + d.getMinutes()) / 5) * 5 % 1440; return `${pad(Math.floor(t / 60))}:${pad(t % 60)}`; };
export const nowHM = () => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export const hm = (t) => (t ? String(t).slice(0, 5) : "");

const toMin = (t) => { const [h, m] = hm(t).split(":").map(Number); return h * 60 + m; };
const span = (a, b) => { if (!a || !b) return 0; let d = toMin(b) - toMin(a); if (d < 0) d += 1440; return d; };
export const pauseMinutes = (pauses = []) => pauses.reduce((s, p) => s + span(p.debut, p.fin), 0);
// Coupure = temps entre deux services le même jour : ni travail, ni pause.
export const coupureMinutes = (c = []) => c.reduce((s, p) => s + span(p.debut, p.fin), 0);
export const presenceMinutes = (t) => (t && t.arrivee && t.depart ? Math.max(0, span(t.arrivee, t.depart) - coupureMinutes(t.coupures)) : 0);
export const workedMinutes = (t) => Math.max(0, presenceMinutes(t) - (t && t.arrivee && t.depart ? pauseMinutes(t.pauses) : 0));
// Services de la journée : [[arrivée, départ], ...] en coupant aux coupures.
export const services = (t) => {
  if (!t?.arrivee) return [];
  const c = [...(t.coupures || [])].filter((x) => x.debut).sort((a, b) => toMin(a.debut) - toMin(b.debut));
  const arr = [hm(t.arrivee), ...c.map((x) => hm(x.fin))], dep = [...c.map((x) => hm(x.debut)), hm(t.depart)];
  return arr.map((a, i) => [a, dep[i] || ""]);
};
export const shiftMinutes = (s) => span(s.debut, s.fin);
export const dur = (min) => `${Math.floor(min / 60)} h ${pad(min % 60)}`;

export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const DF = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long" });
const DS = new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short" });
const DN = new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" });
export const longDate = (s) => DF.format(parseYmd(s));
export const shortDate = (s) => DS.format(parseYmd(s));
export const numDate = (s) => DN.format(parseYmd(s));
export const ago = (iso) => {
  const m = Math.round((Date.now() - new Date(iso)) / 60000);
  if (m < 1) return "à l'instant";
  if (m < 60) return `il y a ${m} min`;
  if (m < 1440) return `il y a ${Math.round(m / 60)} h`;
  return new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
};


// Remplacements (mêmes règles que free_span / can_replace dans schema.sql).
// Plages libres d'une personne dans le créneau demandé : services du jour, de la veille (après minuit) et du lendemain.
const slotMin = (t) => { const [h, m] = String(t).split(":").map(Number); return h * 60 + (m || 0); };
const fmtMin = (m) => { m = ((m % 1440) + 1440) % 1440; return pad(Math.floor(m / 60)) + ":" + pad(m % 60); };
export const REPLACE_MIN = 120; // au moins 2 h libres d'affilée sur le créneau
export function freeWindows(shifts, user, date, debut, fin) {
  const x = slotMin(debut), y0 = slotMin(fin), y = y0 <= x ? y0 + 1440 : y0;
  const base = parseYmd(date).getTime();
  const busy = shifts.filter((s) => s.user_id === user).map((s) => {
    const off = Math.round((parseYmd(s.work_date).getTime() - base) / 86400000) * 1440;
    const a = slotMin(s.debut), b0 = slotMin(s.fin);
    return [a + off, (b0 <= a ? b0 + 1440 : b0) + off];
  }).filter(([a, b]) => b > x && a < y).sort((p, q) => p[0] - q[0]);
  const out = []; let cur = x;
  for (const [a, b] of busy) { if (a > cur) out.push([cur, a]); cur = Math.max(cur, b); }
  if (y > cur) out.push([cur, y]);
  return { windows: out.map(([a, b]) => ({ de: fmtMin(a), a: fmtMin(b), min: b - a })), slot: y - x };
}
// Proposer le remplacement ? Sans horaire : aucun service ce jour-là. Avec horaire : 2 h libres d'affilée (ou tout le créneau s'il est plus court).
export function canReplace(shifts, user, date, debut, fin) {
  if (!debut || !fin) return !shifts.some((s) => s.user_id === user && s.work_date === date);
  const { windows, slot } = freeWindows(shifts, user, date, debut, fin);
  return windows.some((w) => w.min >= Math.min(REPLACE_MIN, slot));
}
