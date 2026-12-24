// Mode démo : même interface que api-supabase.js, mais les données vivent dans ce navigateur.
// Les employés (hors Noufel, Mohammed, Bilal, Ryad) sont des noms d'exemple.
import { ymd, addDays, parseYmd, canReplace, freeWindows } from "./util.js";

const KEY = "bubble-demo-v1";
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

const SITES = [
  { id: "roubaix", nom: "Bubble Ice Roubaix", email_arrets: "" },
  { id: "lille", nom: "Bubble Ice Lille", email_arrets: "" },
  { id: "lens", nom: "Bubble Ice Lens", email_arrets: "" },
];
const STAFF = {
  roubaix: ["Inès", "Yanis", "Sarah", "Adam", "Lina", "Rayan", "Chloé"],
  lille: ["Nour", "Lucas", "Amira", "Hugo", "Maëlys", "Sofiane", "Jade"],
  lens: ["Kenza", "Enzo", "Léa", "Ilyes", "Manon", "Walid"],
};
const PFX = { roubaix: "RBX", lille: "LIL", lens: "LNS" };
const SLOTS = [["11:00", "17:00"], ["14:00", "20:00"], ["17:00", "23:00"], ["12:00", "19:00"]];

function seed() {
  const people = [];
  const add = (prenom, role, site_id, code) =>
    people.push({ id: uid(), code, pin: "123456", prenom, nom: "", role, site_id, actif: true });
  add("Noufel", "patron", "roubaix", "PAT-0001");
  add("Bilal", "responsable", "roubaix", "RBX-1000");
  add("Mohammed", "responsable", "lille", "LIL-1000");
  add("Ryad", "responsable", "lens", "LNS-1000");
  for (const [s, names] of Object.entries(STAFF))
    names.forEach((n, i) => add(n, "employe", s, `${PFX[s]}-${1001 + i}`));

  const today = new Date();
  const monday = addDays(today, -((today.getDay() + 6) % 7));
  const shifts = [];
  people.filter((p) => p.role !== "patron").forEach((p, i) => {
    for (let d = -7; d < 14; d++) { // semaine dernière, celle-ci et la suivante
      const md = (x, n) => ((x % n) + n) % n;
      if (md(i + d, 7) === 2 || md(i * 3 + d, 7) === 5) continue; // 2 jours de repos
      const [debut, fin] = SLOTS[md(i + d, SLOTS.length)];
      shifts.push({ id: uid(), user_id: p.id, site_id: p.site_id, work_date: ymd(addDays(monday, d)), debut, fin, poste: d % 3 ? "Comptoir" : "Préparation" });
    }
  });

  const timesheets = [];
  const yest = ymd(addDays(today, -1));
  shifts.filter((s) => s.work_date === yest).forEach((s, i) => {
    timesheets.push({ id: uid(), user_id: s.user_id, site_id: s.site_id, work_date: yest, arrivee: s.debut, depart: s.fin,
      pauses: [{ debut: "15:30", fin: "15:45" }], plats: i % 3 === 0 ? 1 : 0, boissons: 1 + (i % 2), aliments: [], note: "", valide: i % 3 === 0 });
  });

  const by = (n) => people.find((p) => p.prenom === n);
  const messages = [], recipients = [];
  const m1 = { id: uid(), sender_id: by("Noufel").id, sender_nom: "Noufel", kind: "general", titre: "Nouvelle carte d'hiver",
    corps: "La nouvelle carte arrive lundi dans les 3 boutiques. Pensez à relire les fiches recettes avant votre service.", ref_date: null, site_id: null,
    created_at: new Date(Date.now() - 86400000).toISOString() };
  messages.push(m1);
  people.filter((p) => p.role !== "patron").forEach((p) => recipients.push({ message_id: m1.id, user_id: p.id, read_at: null, reponse: null }));

  const requests = [
    { id: uid(), user_id: by("Nour").id, site_id: "lille", categorie: "tenue", destinataire: "responsable", sujet: "T-shirt taille M",
      details: "Mon t-shirt est abîmé, j'en voudrais un nouveau en M.", statut: "ouverte", reponse: "", created_at: new Date(Date.now() - 7200000).toISOString() },
    { id: uid(), user_id: by("Inès").id, site_id: "roubaix", categorie: "materiel", destinataire: "responsable", sujet: "Scelleuse qui chauffe mal",
      details: "La scelleuse de gauche met longtemps à fermer les gobelets.", statut: "en_cours", reponse: "", created_at: new Date(Date.now() - 86400000 * 2).toISOString() },
  ];
  const absences = [
    { id: uid(), user_id: by("Lucas").id, site_id: "lille", type: "conge", date_debut: ymd(addDays(today, 10)), date_fin: ymd(addDays(today, 14)),
      motif: "Vacances en famille", statut: "en_attente", reponse: "", decided_by: null, created_at: new Date().toISOString() },
    { id: uid(), user_id: by("Kenza").id, site_id: "lens", type: "absence", date_debut: ymd(addDays(today, 3)), date_fin: ymd(addDays(today, 3)),
      motif: "Examen à la fac", statut: "en_attente", reponse: "", decided_by: null, created_at: new Date().toISOString() },
  ];
  return { sites: SITES, people, shifts, timesheets, messages, recipients, requests, absences, me: null };
}

export class DemoApi {
  constructor() {
    this.demo = true;
    this.listeners = [];
    try { this.db = JSON.parse(localStorage.getItem(KEY)) || seed(); } catch { this.db = seed(); }
  }
  save() { try { localStorage.setItem(KEY, JSON.stringify(this.db)); } catch {} }
  reset() { this.db = seed(); this.save(); }
  get me() { return this.db.people.find((p) => p.id === this.db.me) || null; }
  manages(site) { const m = this.me; return !!m && (m.role === "patron" || (m.role === "responsable" && m.site_id === site)); }
  managesUser(id) { const p = this.db.people.find((x) => x.id === id); return !!p && this.manages(p.site_id); }
  clean(p) { const { pin, ...rest } = p; return rest; }
  guard(ok) { if (!ok) throw new Error("Accès refusé"); }

  async session() { return this.me ? this.clean(this.me) : null; }
  async login(code, pin) {
    const p = this.db.people.find((x) => x.code === code.trim().toUpperCase() && x.pin === pin.trim() && x.actif);
    if (!p) throw new Error("Code ou PIN incorrect");
    this.db.me = p.id; this.save(); return this.clean(p);
  }
  async logout() { this.db.me = null; this.save(); }
  async tutoSeen() { return !!this.me.tuto_vu; }
  async markTutoSeen() { this.me.tuto_vu = true; const p = this.db.people.find((x) => x.id === this.me.id); if (p) p.tuto_vu = true; this.save(); }
  async surprise() { return null; }
  // Copilote autonome : pas disponible en démo.
  async copiloteOn() { return false; }
  async copiloteTutoSeen() { return true; }
  async markCopiloteTuto() {}
  async copiloteList() { return []; }
  async copiloteSend() { throw new Error("Pas disponible en démo"); }
  async markSurpriseSeen() {}
  async pushKey() { throw new Error("Les notifications marchent dans la vraie appli, pas dans la démo"); }
  async savePush() {}
  async removePush() {}
  async notifEtats() { this.guard(["patron", "admin"].includes(this.me.role)); return this.db.people.map((p, i) => ({ user_id: p.id, appareils: p.actif && i % 3 !== 2 ? 1 : 0, etat: i % 3 === 2 ? "safari" : "actif", etat_at: new Date().toISOString() })); }
  async pushEtat() {}
  async notifAlertPreview() { return false; }
  async markNotifAlertPreview() {}
  async notifActives() { this.guard(["patron", "admin"].includes(this.me.role)); return this.db.people.filter((p, i) => p.actif && i % 3 !== 2).map((p) => ({ user_id: p.id, depuis: new Date().toISOString(), appareils: 1 })); }
  onNotify(cb) { this.listeners.push(cb); }
  notify() { this.listeners.forEach((f) => f()); }

  async sites() { return this.db.sites; }
  // Chiffre d'affaires (démo) : chiffres inventés, patrons et administrateur seulement.
  caSeed() {
    if (this.db.ca) return this.db.ca;
    const rows = [], base = { lille: 1450, roubaix: 1100, lens: 820 }, wk = [1.35, 0.7, 0.75, 0.8, 0.95, 1.3, 1.5];
    const season = [0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.35, 1.3, 1.05, 0.95, 0.85, 0.95];
    for (let d = 420; d >= 1; d--) {
      const dt = addDays(new Date(), -d), j = ymd(dt);
      for (const s of ["lille", "roubaix", "lens"]) {
        const t = base[s] * wk[dt.getDay()] * season[dt.getMonth()] * (0.85 + ((d * 7 + s.length * 13) % 30) / 100);
        const cb = Math.round(t * 0.72 * 100) / 100;
        rows.push({ site_id: s, jour: j, especes: Math.round((t - cb) * 100) / 100, cb, note: null, saisi_nom: "Noufel", updated_at: dt.toISOString() });
      }
    }
    this.db.ca = rows; this.save(); return rows;
  }
  caOk(site) { const m = this.me; return ["patron", "admin"].includes(m.role) || (m.role === "responsable" && (!site || site === m.site_id)); }
  async ca(from, to) { this.guard(this.caOk()); const m = this.me, own = m.role === "responsable" ? m.site_id : null;
    return this.caSeed().filter((r) => r.jour >= from && r.jour <= to && (!own || r.site_id === own)).sort((a, b) => a.jour.localeCompare(b.jour)); }
  async saveCa({ site_id, jour, especes, cb, note }) {
    this.guard(this.caOk(site_id));
    const rows = this.caSeed(), r = rows.find((x) => x.site_id === site_id && x.jour === jour), v = { especes, cb, note: note || null, saisi_nom: this.me.prenom, updated_at: new Date().toISOString() };
    if (r) Object.assign(r, v); else rows.push({ site_id, jour, ...v });
    this.save();
  }
  async removeCa(site_id, jour) { this.guard(this.caOk(site_id)); this.db.ca = this.caSeed().filter((x) => !(x.site_id === site_id && x.jour === jour)); this.save(); }
  onCa() {}
  async news() {
    const m = this.me, now = new Date().toISOString(), boss = ["patron", "admin"].includes(m.role);
    return (this.db.news || []).filter((n) => n.expires_at > now && (boss || (n.cible !== "patrons" && (!n.site_id || n.site_id === m.site_id))))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }
  async saveNews(row) {
    this.guard(["patron", "admin"].includes(this.me.role));
    this.db.news = this.db.news || [];
    const { titre, corps, site_id, expires_at } = row, now = new Date().toISOString(), cible = row.cible === "patrons" ? "patrons" : "equipe";
    this.guard(cible === "equipe" || this.me.role === "admin");
    const n = row.id && this.db.news.find((x) => x.id === row.id);
    if (n) { this.guard(n.cible !== "patrons" || n.author_id === this.me.id); Object.assign(n, { titre, corps, site_id, expires_at, cible, updated_at: now }); }
    else this.db.news.push({ id: uid(), author_id: this.me.id, author_nom: this.me.prenom, titre, corps, site_id, expires_at, cible, created_at: now, updated_at: now });
    this.save();
  }
  async removeNews(id) { this.guard(["patron", "admin"].includes(this.me.role)); const n = (this.db.news || []).find((x) => x.id === id); this.guard(!n || n.cible !== "patrons" || n.author_id === this.me.id); this.db.news = (this.db.news || []).filter((x) => x.id !== id); this.save(); }
  async updateSite(id, patch) { this.guard(["patron", "admin"].includes(this.me?.role)); Object.assign(this.db.sites.find((s) => s.id === id), patch); this.save(); }
  async people(site) {
    return this.db.people.filter((p) => (p.id === this.me.id || this.manages(p.site_id)) && (!site || p.site_id === site)).map((p) => this.clean(p));
  }

  async directory() { return this.me.role === "employe" ? [] : this.db.people.filter((p) => p.actif && p.role === "employe").map((p) => this.clean(p)); }
  async busy(ids, from, to) {
    this.guard(this.me.role !== "employe");
    return this.db.shifts.filter((s) => ids.includes(s.user_id) && s.work_date >= from && s.work_date <= to).map(({ id, user_id, site_id, work_date, debut, fin }) => ({ id, user_id, site_id, work_date, debut, fin }));
  }
  isEmployee(id) { const p = this.db.people.find((x) => x.id === id); return !!p && p.actif && p.role === "employe"; }

  // Feuilles d'heures
  async myTimesheet(date, site) { return this.db.timesheets.find((t) => t.user_id === this.me.id && t.work_date === date && t.site_id === site) || null; }
  async myTimesheets(from, to) { return this.db.timesheets.filter((t) => t.user_id === this.me.id && t.work_date >= from && t.work_date <= to); }
  async timesheets(site, from, to = from) {
    return this.db.timesheets.filter((t) => this.manages(t.site_id) && (!site || t.site_id === site) && t.work_date >= from && t.work_date <= to);
  }
  async saveTimesheet(row) {
    const ex = this.db.timesheets.find((t) => t.user_id === row.user_id && t.work_date === row.work_date && t.site_id === row.site_id);
    const mine = row.user_id === this.me.id && !(ex && ex.valide)
      && (row.site_id === this.me.site_id || this.db.shifts.some((s) => s.user_id === row.user_id && s.work_date === row.work_date && s.site_id === row.site_id));
    this.guard(mine || this.manages(row.site_id));
    if (ex) Object.assign(ex, row); else this.db.timesheets.push({ id: uid(), valide: false, ...row });
    this.save();
  }
  async removeTimesheet(id) { this.guard(["patron", "admin"].includes(this.me.role)); this.db.timesheets = this.db.timesheets.filter((x) => x.id !== id); this.save(); }
  async validateTimesheet(id, valide) { const t = this.db.timesheets.find((x) => x.id === id); this.guard(this.manages(t.site_id)); t.valide = valide; this.save(); }

  // Planning
  async myShifts(from, to) { return this.db.shifts.filter((s) => s.user_id === this.me.id && s.work_date >= from && s.work_date <= to); }
  async shifts(site, from, to) { return this.db.shifts.filter((s) => this.manages(s.site_id) && (!site || s.site_id === site) && s.work_date >= from && s.work_date <= to); }
  async saveShift(row) {
    this.guard(this.manages(row.site_id) && (this.managesUser(row.user_id) || this.isEmployee(row.user_id)));
    const ex = row.id && this.db.shifts.find((s) => s.id === row.id);
    if (ex) Object.assign(ex, row); else this.db.shifts.push({ ...row, id: uid() });
    this.save();
  }
  async deleteShift(id) { const s = this.db.shifts.find((x) => x.id === id); this.guard(s && this.manages(s.site_id)); this.db.shifts = this.db.shifts.filter((x) => x.id !== id); this.save(); }

  // Messages
  async inbox() {
    return this.db.recipients.filter((r) => r.user_id === this.me.id && !r.masque)
      .map((r) => ({ ...this.db.messages.find((m) => m.id === r.message_id), read_at: r.read_at, reponse: r.reponse }))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }
  rec(id) { return this.db.recipients.find((r) => r.message_id === id && r.user_id === this.me.id); }
  async markRead(id) { const r = this.rec(id); if (r && !r.read_at) { r.read_at = new Date().toISOString(); this.save(); } }
  async hideMessage(id) { const r = this.rec(id); if (r) { r.masque = true; r.read_at ||= new Date().toISOString(); this.save(); } }
  async answerDispo(id, rep) { const r = this.rec(id); r.reponse = rep; r.read_at ||= new Date().toISOString(); this.save(); if (rep === "non") this.extend(id); }
  // Comme dispo_extend dans schema.sql : tout Lille dit Non -> la demande part à Roubaix (et inversement), une seule fois.
  extend(id) {
    const m = this.db.messages.find((x) => x.id === id);
    if (!m || m.kind !== "dispo" || m.extended || m.parent_id || !["lille", "roubaix"].includes(m.dispo_site)) return;
    if (this.db.recipients.some((r) => r.message_id === id && r.reponse !== "non")) return;
    m.extended = true;
    const other = m.dispo_site === "lille" ? "roubaix" : "lille";
    const ids = this.db.people.filter((p) => p.actif && p.role === "employe" && p.site_id === other && p.id !== m.sender_id
      && canReplace(this.db.shifts, p.id, m.ref_date, m.slot_debut, m.slot_fin)).map((p) => p.id);
    if (ids.length) {
      const c = { ...m, id: uid(), titre: `${m.titre} (renfort ${m.dispo_site === "lille" ? "Lille" : "Roubaix"})`, site_id: other, dispo_site: other, parent_id: m.id, extended: true, created_at: new Date().toISOString() };
      this.db.messages.push(c);
      ids.forEach((u) => this.db.recipients.push({ message_id: c.id, user_id: u, read_at: null, reponse: null }));
    }
    this.save();
  }
  // Comme dispo_confirm dans schema.sql : créneau ajouté, demande (et renfort) marquée pourvue, la personne est prévenue.
  async dispoConfirm(msg, user, site, debut, fin) {
    this.guard(["patron", "responsable", "admin"].includes(this.me.role) && this.manages(site) || this.me.role === "admin");
    const m = this.db.messages.find((x) => x.id === msg); const root = m.parent_id || m.id;
    const fam = this.db.messages.filter((x) => x.id === root || x.parent_id === root);
    if (fam.some((x) => x.pourvu_par)) throw new Error("Ce remplacement est déjà pourvu");
    if (!this.db.recipients.some((r) => fam.some((x) => x.id === r.message_id) && r.user_id === user && r.reponse === "oui")) throw new Error("Cette personne n'a pas répondu Oui");
    this.db.shifts.push({ id: uid(), user_id: user, site_id: site, work_date: m.ref_date, debut, fin, poste: "Remplacement" });
    fam.forEach((x) => { x.pourvu_par = user; x.pourvu_at = new Date().toISOString(); });
    this.post("systeme", "Remplacement confirmé", `C'est confirmé : tu remplaces le ${m.ref_date.split("-").reverse().slice(0, 2).join("/")} de ${debut} à ${fin}. Le créneau est ajouté à ton planning. Merci !`, [user], m.ref_date, site);
  }
  // Échanges de créneaux (mêmes règles que la base)
  async swaps() {
    const me = this.me, t = new Date().toISOString().slice(0, 10), nom = (id) => this.db.people.find((p) => p.id === id)?.prenom || null;
    return (this.db.swaps ||= []).map((w) => { const s = this.db.shifts.find((x) => x.id === w.shift_id); return s && { ...w, work_date: s.work_date, debut: s.debut, fin: s.fin, poste: s.poste, from_nom: nom(w.from_user), to_nom: nom(w.to_user) }; })
      .filter((w) => w && w.work_date >= t && (w.from_user === me.id || w.to_user === me.id || this.manages(w.site_id)
        || (w.statut === "ouvert" && me.role === "employe" && me.site_id === w.site_id && !this.db.shifts.some((o) => o.user_id === me.id && o.work_date === w.work_date))))
      .filter((w) => ["ouvert", "accepte"].includes(w.statut) || Date.now() - Date.parse(w.created_at) < 7 * 864e5)
      .sort((a, b) => (a.work_date + a.debut).localeCompare(b.work_date + b.debut));
  }
  async swapOffer(shiftId, note) {
    const s = this.db.shifts.find((x) => x.id === shiftId); this.guard(s && s.user_id === this.me.id);
    if ((this.db.swaps ||= []).some((w) => w.shift_id === shiftId && ["ouvert", "accepte"].includes(w.statut))) throw new Error("Ce créneau est déjà proposé");
    this.db.swaps.push({ id: uid(), shift_id: shiftId, site_id: s.site_id, from_user: this.me.id, to_user: null, note: note || "", statut: "ouvert", created_at: new Date().toISOString() }); this.save();
  }
  async swapTake(id) {
    const w = (this.db.swaps ||= []).find((x) => x.id === id); if (!w || w.statut !== "ouvert") throw new Error("Ce créneau n'est plus disponible");
    const s = this.db.shifts.find((x) => x.id === w.shift_id); this.guard(this.me.role === "employe" && this.me.site_id === w.site_id && this.me.id !== w.from_user);
    if (this.db.shifts.some((o) => o.user_id === this.me.id && o.work_date === s.work_date)) throw new Error("Tu travailles déjà ce jour-là");
    w.to_user = this.me.id; w.statut = "accepte"; this.save();
  }
  async swapDecide(id, ok) {
    const w = (this.db.swaps ||= []).find((x) => x.id === id); this.guard(w && this.manages(w.site_id));
    if (w.statut !== "accepte") throw new Error("Personne n'a encore repris ce créneau");
    if (ok) { const s = this.db.shifts.find((x) => x.id === w.shift_id); if (this.db.shifts.some((o) => o.user_id === w.to_user && o.work_date === s.work_date)) throw new Error("Cette personne a déjà un créneau ce jour-là"); s.user_id = w.to_user; }
    w.statut = ok ? "valide" : "refuse"; this.save();
  }
  async swapCancel(id) {
    const w = (this.db.swaps ||= []).find((x) => x.id === id); this.guard(w && ["ouvert", "accepte"].includes(w.statut) && (w.from_user === this.me.id || this.manages(w.site_id)));
    w.statut = "annule"; this.save();
  }
  async hideSent(id) { (this.db.sentHidden ||= []).push(this.me.id + ":" + id); this.save(); }
  async sent() {
    const mine = this.db.messages.filter((m) => m.sender_id === this.me.id);
    return mine.map((m) => ({ ...m, recipients: this.db.recipients.filter((r) => r.message_id === m.id) }))
      .filter((m) => m.kind !== "systeme" && !(this.db.sentHidden || []).includes(this.me.id + ":" + m.id)).sort((a, b) => b.created_at.localeCompare(a.created_at));
  }
  freeOn(date, site, debut, fin) {
    return this.db.people.filter((p) => p.actif && p.role === "employe" && this.manages(p.site_id) && (!site || p.site_id === site)
      && canReplace(this.db.shifts, p.id, date, debut, fin)
      && !this.db.absences.some((a) => a.user_id === p.id && ["acceptee", "signalee"].includes(a.statut) && date >= a.date_debut && date <= a.date_fin));
  }
  async free(date, site, debut, fin) {
    return this.freeOn(date, this.me.role === "responsable" ? this.me.site_id : site, debut, fin)
      .map((p) => ({ ...this.clean(p), libre: debut && fin ? freeWindows(this.db.shifts, p.id, date, debut, fin) : null }));
  }
  post(kind, titre, corps, ids, ref_date = null, site_id = null) {
    const m = { id: uid(), sender_id: this.me.id, sender_nom: this.me.prenom, kind, titre, corps, ref_date, site_id, created_at: new Date().toISOString() };
    this.db.messages.push(m);
    ids.forEach((u) => this.db.recipients.push({ message_id: m.id, user_id: u, read_at: null, reponse: null }));
    this.save(); this.notify(); return ids.length;
  }
  // Mêmes règles que public.can_message dans schema.sql
  canMessage(p) {
    const me = this.me;
    if (!p || !p.actif || p.id === me.id) return false;
    if (me.role === "patron" || p.role === "patron") return true;
    if (me.role === "responsable" && p.site_id === me.site_id) return true;
    if (me.role === "employe" && p.role === "responsable" && p.site_id === me.site_id) return true;
    return this.db.messages.some((m) => m.sender_id === p.id && this.db.recipients.some((r) => r.message_id === m.id && r.user_id === me.id));
  }
  async contacts() {
    const order = { patron: 0, responsable: 1, employe: 2 };
    return this.db.people.filter((p) => this.canMessage(p)).map((p) => this.clean(p))
      .sort((a, b) => (order[a.role] ?? 0) - (order[b.role] ?? 0) || (a.site_id || "").localeCompare(b.site_id || "") || a.prenom.localeCompare(b.prenom));
  }
  async sendMessage({ cible, titre, corps, user, site, date, debut, fin }) {
    const me = this.me;
    if (me.role === "employe") this.guard(["un", "responsable", "patron"].includes(cible));
    if (me.role !== "patron") site = me.site_id;
    const act = this.db.people.filter((p) => p.actif && p.id !== me.id);
    let ids;
    if (cible === "un") { this.guard(this.canMessage(this.db.people.find((p) => p.id === user))); ids = [user]; }
    else if (cible === "patron") ids = act.filter((p) => p.role === "patron").map((p) => p.id);
    else if (cible === "responsable") {
      ids = act.filter((p) => p.role === "responsable" && p.site_id === me.site_id).map((p) => p.id);
      if (!ids.length) ids = act.filter((p) => p.role === "patron").map((p) => p.id);
    } else if (cible === "libres") { this.guard(["patron", "responsable"].includes(me.role)); ids = this.freeOn(date, site, debut, fin).map((p) => p.id); }
    else ids = act.filter((p) => p.role !== "patron" && this.manages(p.site_id) && (!site || p.site_id === site)).map((p) => p.id);
    if (!ids.length) throw new Error("Aucun destinataire");
    const kind = cible === "libres" ? "dispo" : ["site", "tous"].includes(cible) ? "general" : "individuel";
    const n = this.post(kind, titre, corps, ids, date || null, site || me.site_id);
    if (cible === "libres") { Object.assign(this.db.messages[this.db.messages.length - 1], { slot_debut: debut || null, slot_fin: fin || null, dispo_site: site || null }); this.save(); }
    return n;
  }

  // Demandes
  async requests() {
    const m = this.me;
    return this.db.requests.filter((r) => r.user_id === m.id || m.role === "patron" || (r.destinataire === "responsable" && this.manages(r.site_id)))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }
  async createRequest(r) {
    this.db.requests.push({ id: uid(), user_id: this.me.id, site_id: this.me.site_id, statut: "ouverte", reponse: "", created_at: new Date().toISOString(), ...r });
    this.save();
  }
  async answerRequest(id, statut, reponse) {
    const r = this.db.requests.find((x) => x.id === id);
    this.guard(this.me.role === "patron" || (r.destinataire === "responsable" && this.manages(r.site_id)));
    r.statut = statut; r.reponse = reponse || "";
    if (reponse) this.post("systeme", "Réponse : " + r.sujet, reponse, [r.user_id], null, r.site_id); else this.save();
  }

  // Absences
  async absencesRange(from, to) { return (await this.absences()).filter((a) => ["acceptee", "signalee"].includes(a.statut) && a.date_debut <= to && a.date_fin >= from); }
  async absences() {
    return this.db.absences.filter((a) => a.user_id === this.me.id || this.manages(a.site_id)).sort((a, b) => b.created_at.localeCompare(a.created_at));
  }
  async createAbsence(a) {
    this.db.absences.push({ id: uid(), user_id: this.me.id, site_id: this.me.site_id, statut: a.type === "maladie" ? "signalee" : "en_attente",
      reponse: "", decided_by: null, created_at: new Date().toISOString(), ...a });
    this.save();
  }
  async decideAbsence(id, statut, reponse) {
    const a = this.db.absences.find((x) => x.id === id);
    this.guard(this.manages(a.site_id));
    a.statut = statut; a.reponse = reponse || ""; a.decided_by = this.me.id;
    const f = (d) => parseYmd(d).toLocaleDateString("fr-FR");
    this.post("systeme", statut === "acceptee" ? "Absence acceptée" : "Absence refusée",
      `Du ${f(a.date_debut)} au ${f(a.date_fin)}` + (reponse ? "\n" + reponse : ""), [a.user_id], a.date_debut, a.site_id);
  }

  // Comptes
  async createPerson({ prenom, nom, role, site_id }) {
    this.guard(this.manages(site_id));
    if (this.me.role !== "patron") role = "employe";
    let code;
    do code = `${role === "patron" ? "PAT" : PFX[site_id]}-${String(Math.floor(1000 + Math.random() * 9000))}`; while (this.db.people.some((p) => p.code === code));
    const pin = String(Math.floor(100000 + Math.random() * 900000));
    this.db.people.push({ id: uid(), code, pin, prenom, nom: nom || "", role, site_id, actif: true });
    this.save(); return { code, pin };
  }
  async resetPin(id) {
    const p = this.db.people.find((x) => x.id === id);
    this.guard(this.manages(p.site_id) && (this.me.role === "patron" || p.role === "employe"));
    p.pin = String(Math.floor(100000 + Math.random() * 900000)); this.save(); return { code: p.code, pin: p.pin };
  }
  async setActive(id, actif) {
    const p = this.db.people.find((x) => x.id === id);
    this.guard(this.manages(p.site_id) && (this.me.role === "patron" || p.role === "employe"));
    const first = this.db.people.find((x) => x.role === "patron");
    if (!actif && p.id === first?.id) throw new Error("Le compte patron principal ne peut pas être désactivé");
    p.actif = actif; this.save();
  }
  async deletePerson(id) {
    const p = this.db.people.find((x) => x.id === id);
    this.guard(p && p.id !== this.me.id && this.manages(p.site_id) && (this.me.role === "patron" || p.role === "employe"));
    if (p.id === this.db.people.find((x) => x.role === "patron")?.id) throw new Error("Le compte patron principal ne peut pas être supprimé");
    p.actif = false; p.supprime = true;
    const today = new Date().toISOString().slice(0, 10);
    this.db.shifts = this.db.shifts.filter((x) => !(x.user_id === id && x.work_date >= today));
    this.save();
  }
  async stillActive() { const p = this.db.people.find((x) => x.id === this.me?.id); return !!p?.actif; }
}
