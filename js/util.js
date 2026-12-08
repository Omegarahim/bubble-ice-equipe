// Petites aides partagées.
export const pad = (n) => String(n).padStart(2, "0");
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseYmd = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
export const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
export const today = () => ymd(new Date());
export const mondayOf = (d) => addDays(d, -((d.getDay() + 6) % 7));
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

// Remplacements : la personne a-t-elle un créneau qui chevauche l'horaire demandé ce jour-là ?
// Bords qui se touchent = pas de chevauchement (20:00–00:00 est libre pour 13:30–20:00). Sans horaire : tout créneau du jour compte.
const slotMin = (t) => { const [h, m] = String(t).split(":").map(Number); return h * 60 + (m || 0); };
export function busyOnSlot(shifts, user, date, debut, fin) {
  const prev = ymd(addDays(parseYmd(date), -1));
  return shifts.some((s) => {
    if (s.user_id !== user) return false;
    const a = slotMin(s.debut), b0 = slotMin(s.fin), b = b0 <= a ? b0 + 1440 : b0;
    if (s.work_date === date) {
      if (!debut || !fin) return true;
      const x = slotMin(debut), y0 = slotMin(fin), y = y0 <= x ? y0 + 1440 : y0;
      return a < y && x < b;
    }
    return s.work_date === prev && debut && fin && b0 < a && slotMin(debut) < b0; // service de la veille qui finit après minuit
  });
}
