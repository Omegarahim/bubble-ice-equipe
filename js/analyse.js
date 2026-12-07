// Fiche analytique d'un employé : calculs purs (aucun accès réseau, aucun stockage).
// Le badge est calculé à l'affichage, chez les patrons et l'administrateur seulement : il n'est enregistré nulle part.
import { ymd, parseYmd, hm, workedMinutes, pauseMinutes, presenceMinutes } from "./util.js";

const toMin = (t) => { const s = hm(t); return +s.slice(0, 2) * 60 + +s.slice(3, 5); };
export const JOURS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];

// Les 3 derniers mois : le mois en cours et les deux précédents.
export function window3(now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth() - 2, 1);
  const endMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  const months = [0, 1, 2].map((i) => ymd(new Date(now.getFullYear(), now.getMonth() - 2 + i, 1)).slice(0, 7));
  return { from: ymd(start), to: ymd(endMonth), today: ymd(now), months };
}

// Écart d'arrivée de chaque journée : arrivée réelle − début prévu (premier créneau du jour dans cette boutique).
// Positif = retard, négatif = avance. Seulement les jours passés avec un créneau ET une arrivée pointée.
export function arrivals(shifts, sheets, uid, todayStr) {
  const out = [];
  const first = new Map();
  for (const s of shifts) {
    if (s.user_id !== uid || s.work_date > todayStr) continue;
    const k = s.work_date + "|" + s.site_id;
    if (!first.has(k) || s.debut < first.get(k).debut) first.set(k, s);
  }
  for (const [k, s] of first) {
    const t = sheets.find((x) => x.user_id === uid && x.work_date === s.work_date && x.site_id === s.site_id);
    out.push({ date: s.work_date, site_id: s.site_id, debut: hm(s.debut), fin: hm(s.fin), arrivee: t?.arrivee ? hm(t.arrivee) : null,
      ecart: t?.arrivee ? toMin(t.arrivee) - toMin(s.debut) : null });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.debut.localeCompare(b.debut));
}

export function punctuality(rows) {
  const r = rows.filter((x) => x.ecart !== null);
  if (!r.length) return { days: 0, lateDays: 0, latePct: 0, avg: null, recurrent: null };
  const late = r.filter((x) => x.ecart > 0);
  const avg = r.reduce((s, x) => s + x.ecart, 0) / r.length;
  // Jour qui revient : au moins 2 retards ce jour-là, en retard au moins une fois sur deux ce jour-là, et plus que les autres jours.
  const byDay = Array.from({ length: 7 }, () => ({ n: 0, late: 0 }));
  for (const x of r) { const d = parseYmd(x.date).getDay(); byDay[d].n++; if (x.ecart > 0) byDay[d].late++; }
  let recurrent = null;
  const best = Math.max(...byDay.map((d) => d.late));
  const top = byDay.map((d, i) => ({ ...d, i })).filter((d) => d.late === best);
  if (best >= 2 && top.length === 1 && top[0].late / top[0].n >= 0.5) recurrent = { jour: JOURS[top[0].i], late: top[0].late, n: top[0].n };
  return { days: r.length, lateDays: late.length, latePct: (late.length / r.length) * 100, avg, recurrent };
}

export const BADGES = [
  { max: 1, label: "Employé Parfait", color: "#00b894", ink: "#fff" },
  { max: 5, label: "Employé ponctuel", color: "#008000", ink: "#fff" },
  { max: 10, label: "Employé légèrement retardataire", color: "#ffb129", ink: "#3a2600" },
  { max: 15, label: "Employé à reprendre", color: "#ff7f11", ink: "#fff" },
  { max: Infinity, label: "Employé à convoquer", color: "#E53935", ink: "#fff" },
];
// Retard moyen (minutes, négatif = avance) → badge. ≤ 1 min : Parfait ; ]1;5] ponctuel ; ]5;10] léger ; ]10;15] à reprendre ; > 15 à convoquer.
export const badgeFor = (avg) => (avg === null ? null : BADGES.find((b) => avg <= b.max));

// Heures par mois puis par boutique, et total des 3 boutiques.
export function hoursByMonth(sheets, uid, months) {
  return months.map((m) => {
    const ts = sheets.filter((t) => t.user_id === uid && t.work_date.startsWith(m) && t.depart);
    const bySite = {};
    for (const t of ts) {
      const s = (bySite[t.site_id] ||= { jours: 0, pres: 0, pause: 0, work: 0, plats: 0, boissons: 0 });
      s.jours++; s.pres += presenceMinutes(t); s.pause += pauseMinutes(t.pauses); s.work += workedMinutes(t); s.plats += t.plats || 0; s.boissons += t.boissons || 0;
    }
    const total = Object.values(bySite).reduce((a, s) => ({ jours: a.jours + s.jours, pres: a.pres + s.pres, pause: a.pause + s.pause, work: a.work + s.work, plats: a.plats + s.plats, boissons: a.boissons + s.boissons }),
      { jours: 0, pres: 0, pause: 0, work: 0, plats: 0, boissons: 0 });
    return { month: m, bySite, total };
  });
}

// Repas : plats et boissons pour 10 h de travail effectif.
export function meals(sheets, uids) {
  const ts = sheets.filter((t) => uids.has(t.user_id) && t.depart);
  const work = ts.reduce((s, t) => s + workedMinutes(t), 0);
  const plats = ts.reduce((s, t) => s + (t.plats || 0), 0), boissons = ts.reduce((s, t) => s + (t.boissons || 0), 0);
  return { work, plats, boissons, platsPer10h: work ? (plats * 600) / work : null, boissonsPer10h: work ? (boissons * 600) / work : null };
}

// Tout le calcul de la fiche : l'employé et la moyenne de l'équipe (employés et responsables).
export function analyse({ uid, staffIds, shifts, sheets, now = new Date() }) {
  const w = window3(now);
  const rows = arrivals(shifts, sheets, uid, w.today);
  const p = punctuality(rows);
  const team = punctuality([...staffIds].flatMap((id) => arrivals(shifts, sheets, id, w.today)));
  const monthsWithData = new Set(sheets.filter((t) => t.user_id === uid && t.arrivee).map((t) => t.work_date.slice(0, 7))).size;
  return {
    w, rows, p, team,
    badge: badgeFor(p.avg),
    temporary: monthsWithData < 3,
    hours: hoursByMonth(sheets, uid, w.months),
    meals: meals(sheets, new Set([uid])),
    teamMeals: meals(sheets, staffIds),
  };
}
