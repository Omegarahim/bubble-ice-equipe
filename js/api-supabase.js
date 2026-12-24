// Connexion à Supabase : même interface que api-demo.js.
// Les règles d'accès (qui voit quoi) sont appliquées par la base elle-même (schema.sql).
import { ymd, addDays, parseYmd, canReplace, freeWindows } from "./util.js";
export async function createSupabaseApi(cfg) {
  const { createClient } = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm");
  const sb = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true } });
  return new SupabaseApi(sb, cfg);
}

const ok = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

class SupabaseApi {
  constructor(sb, cfg) { this.sb = sb; this.cfg = cfg; this.demo = false; this.me = null; this.listeners = []; }

  async loadMe(userId) {
    this.me = ok(await this.sb.from("profiles").select("*").eq("id", userId).single());
    if (!this.me.actif) { await this.sb.auth.signOut(); throw new Error("Compte désactivé"); }
    this.listen();
    return this.me;
  }
  async session() {
    const { data } = await this.sb.auth.getSession();
    if (!data.session) return null;
    try { return await this.loadMe(data.session.user.id); } catch { return null; }
  }
  async login(code, pin) {
    const email = `${code.trim().toLowerCase()}@${this.cfg.loginDomain}`;
    const { data, error } = await this.sb.auth.signInWithPassword({ email, password: pin.trim() });
    if (error) throw new Error("Code ou PIN incorrect");
    return this.loadMe(data.user.id);
  }
  async logout() { await this.sb.removeAllChannels(); await this.sb.auth.signOut(); this.me = null; }
  // Tutoriel : vu une fois par compte (copie locale si le réseau manque au moment de fermer)
  async tutoSeen() { try { if (localStorage.getItem("bubble-tuto-" + this.me.id)) return true; } catch {} return !!this.me.tuto_vu; }
  async markTutoSeen() { try { localStorage.setItem("bubble-tuto-" + this.me.id, "1"); } catch {} this.me.tuto_vu = true; ok(await this.sb.rpc("tuto_vu")); }
  async surprise() {
    const { data } = await this.sb.from("profiles").select("surprise").eq("id", this.me.id).maybeSingle();
    const src = data?.surprise;
    try { if (!src || localStorage.getItem("bubble-surprise-" + this.me.id) === src) return null; } catch {}
    return src;
  }
  async markSurpriseSeen() {
    const { data } = await this.sb.from("profiles").select("surprise").eq("id", this.me.id).maybeSingle();
    try { if (data?.surprise) localStorage.setItem("bubble-surprise-" + this.me.id, data.surprise); } catch {}
    ok(await this.sb.rpc("surprise_vue"));
  }
  // Notifications push
  async pushKey() {
    const r = await fetch(`${this.cfg.supabaseUrl}/functions/v1/push?key`);
    const j = await r.json(); if (!j.key) throw new Error("Notifications indisponibles"); return j.key;
  }
  async savePush(sub) { ok(await this.sb.rpc("save_push", { p_endpoint: sub.endpoint, p_p256dh: sub.keys.p256dh, p_auth: sub.keys.auth })); }
  async removePush(endpoint) { ok(await this.sb.rpc("remove_push", { p_endpoint: endpoint })); }

  // Notifications en direct : chaque nouveau message reçu déclenche un rafraîchissement.
  listen() {
    if (this.chan) return;
    this.chan = this.sb.channel("inbox-" + this.me.id)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "message_recipients", filter: `user_id=eq.${this.me.id}` },
        () => this.listeners.forEach((f) => f()))
      .subscribe();
  }
  onNotify(cb) { this.listeners.push(cb); }

  async sites() { return ok(await this.sb.from("sites").select("*").order("nom")); }
  // Chiffre d'affaires : la base ne le renvoie qu'aux patrons et à l'administrateur (RLS ca_read). Rien n'est gardé sur le téléphone.
  async ca(from, to) {
    const out = [];
    for (let i = 0; ; i += 1000) {
      const rows = ok(await this.sb.from("chiffre_affaires").select("*").gte("jour", from).lte("jour", to).order("jour").range(i, i + 999));
      out.push(...rows); if (rows.length < 1000) return out;
    }
  }
  async saveCa({ site_id, jour, especes, cb, note }) {
    const r = await this.sb.from("chiffre_affaires").upsert({ site_id, jour, especes, cb, note: note || null }, { onConflict: "site_id,jour" }).select("site_id");
    ok(r); if (!r.data?.length) throw new Error("Enregistrement refusé");
  }
  async removeCa(site_id, jour) { const r = await this.sb.from("chiffre_affaires").delete().eq("site_id", site_id).eq("jour", jour).select("site_id"); ok(r); if (!r.data?.length) throw new Error("Suppression refusée"); }
  // Mise à jour en direct quand un autre patron enregistre un chiffre.
  onCa(cb) {
    if (this.caChan) return;
    this.caChan = this.sb.channel("ca-" + this.me.id)
      .on("postgres_changes", { event: "*", schema: "public", table: "chiffre_affaires" }, (p) => cb(p.new && p.new.site_id ? p.new : p.old)).subscribe();
  }
  // Actualités : la base ne renvoie aux employés que celles en cours de leur boutique (RLS news_read).
  async news() { return ok(await this.sb.from("news").select("*").gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false })); }
  async saveNews(row) {
    const { id, titre, corps, site_id, expires_at } = row, cible = row.cible === "patrons" ? "patrons" : "equipe";
    const r = id ? await this.sb.from("news").update({ titre, corps, site_id, expires_at, cible }).eq("id", id).select("id")
      : await this.sb.from("news").insert({ titre, corps, site_id, expires_at, cible, author_id: this.me.id }).select("id");
    ok(r); if (!r.data?.length) throw new Error("Enregistrement refusé");
  }
  async removeNews(id) { const r = await this.sb.from("news").delete().eq("id", id).select("id"); ok(r); if (!r.data?.length) throw new Error("Suppression refusée"); }
  async updateSite(id, patch) { ok(await this.sb.from("sites").update(patch).eq("id", id)); }
  async people(site) {
    let q = this.sb.from("profiles").select("*").order("prenom");
    if (site) q = q.eq("site_id", site);
    return ok(await q);
  }

  async directory() { return ok(await this.sb.rpc("staff_directory")); }
  async notifActives() { return ok(await this.sb.rpc("notif_actives")); }
  async notifEtats() { return ok(await this.sb.rpc("notif_etats")); }
  async notifAlertPreview() { const { data } = await this.sb.from("profiles").select("alerte_notif_apercu").eq("id", this.me.id).maybeSingle(); return !!data?.alerte_notif_apercu; }
  async markNotifAlertPreview() { ok(await this.sb.rpc("alerte_notif_vue")); }
  async pushEtat(etat) { ok(await this.sb.rpc("push_etat", { p: etat })); }
  async busy(ids, from, to) { return ok(await this.sb.rpc("busy_slots", { p_users: ids, p_from: from, p_to: to })); }
  async myTimesheet(date, site) {
    return ok(await this.sb.from("timesheets").select("*").eq("user_id", this.me.id).eq("work_date", date).eq("site_id", site).maybeSingle());
  }
  async myTimesheets(from, to) {
    return ok(await this.sb.from("timesheets").select("*").eq("user_id", this.me.id).gte("work_date", from).lte("work_date", to));
  }
  async timesheets(site, from, to = from) {
    let q = this.sb.from("timesheets").select("*").gte("work_date", from).lte("work_date", to);
    if (site) q = q.eq("site_id", site);
    return ok(await q);
  }
  async saveTimesheet(row) {
    const { id, valide, ...r } = row;
    ok(await this.sb.from("timesheets").upsert({ ...r, updated_at: new Date().toISOString() }, { onConflict: "user_id,work_date,site_id" }));
  }
  // Suppression d'une feuille d'heures : patrons et administrateur seulement (règle serveur ts_remove).
  async removeTimesheet(id) { const r = await this.sb.from("timesheets").delete().eq("id", id).select("id"); ok(r); if (!r.data?.length) throw new Error("Suppression refusée"); }
  async validateTimesheet(id, valide) { ok(await this.sb.from("timesheets").update({ valide, valide_par: valide ? this.me.id : null }).eq("id", id)); }

  async myShifts(from, to) {
    return ok(await this.sb.from("shifts").select("*").eq("user_id", this.me.id).gte("work_date", from).lte("work_date", to));
  }
  async shifts(site, from, to) {
    let q = this.sb.from("shifts").select("*").gte("work_date", from).lte("work_date", to);
    if (site) q = q.eq("site_id", site);
    return ok(await q);
  }
  async saveShift(row) {
    const { id, ...r } = row;
    if (id) ok(await this.sb.from("shifts").update(r).eq("id", id));
    else ok(await this.sb.from("shifts").insert(r));
  }
  async deleteShift(id) { ok(await this.sb.from("shifts").delete().eq("id", id)); }

  async inbox() {
    const rows = ok(await this.sb.from("message_recipients").select("read_at, reponse, messages(*)").eq("user_id", this.me.id).eq("masque", false));
    return rows.filter((r) => r.messages).map((r) => ({ ...r.messages, read_at: r.read_at, reponse: r.reponse }))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }
  async markRead(id) {
    ok(await this.sb.from("message_recipients").update({ read_at: new Date().toISOString() }).eq("message_id", id).eq("user_id", this.me.id).is("read_at", null));
  }
  async hideMessage(id) {
    ok(await this.sb.from("message_recipients").update({ masque: true, read_at: new Date().toISOString() }).eq("message_id", id).eq("user_id", this.me.id));
  }
  async answerDispo(id, rep) {
    ok(await this.sb.from("message_recipients").update({ reponse: rep, read_at: new Date().toISOString() }).eq("message_id", id).eq("user_id", this.me.id));
  }
  async dispoConfirm(msg, user, site, debut, fin) { ok(await this.sb.rpc("dispo_confirm", { p_msg: msg, p_user: user, p_site: site, p_debut: debut, p_fin: fin })); }
  async sent() {
    let q = this.sb.from("messages").select("*, recipients:message_recipients(user_id, read_at, reponse)").neq("kind", "systeme")
      .order("created_at", { ascending: false }).limit(60);
    q = q.eq("sender_id", this.me.id); // chacun ne voit que ses propres envois
    const [list, hid] = [ok(await q), ok(await this.sb.from("sent_hidden").select("message_id"))];
    const h = new Set(hid.map((x) => x.message_id));
    return list.filter((m) => !h.has(m.id));
  }
  // Échanges de créneaux
  async swaps() { return ok(await this.sb.rpc("swaps")); }
  async swapOffer(shift, note) { return ok(await this.sb.rpc("swap_offer", { p_shift: shift, p_note: note || "" })); }
  async swapTake(id) { ok(await this.sb.rpc("swap_take", { p_id: id })); }
  async swapDecide(id, okk) { ok(await this.sb.rpc("swap_decide", { p_id: id, p_ok: okk })); }
  async swapCancel(id) { ok(await this.sb.rpc("swap_cancel", { p_id: id })); }
  async hideSent(id) { ok(await this.sb.from("sent_hidden").upsert({ user_id: this.me.id, message_id: id }, { ignoreDuplicates: true })); }
  async free(date, site, debut, fin) {
    const prev = ymd(addDays(parseYmd(date), -1));
    const [people, sh, ab] = await Promise.all([
      this.people(this.me.role === "responsable" ? this.me.site_id : site),
      this.sb.from("shifts").select("user_id, work_date, debut, fin").gte("work_date", prev).lte("work_date", ymd(addDays(parseYmd(date), 1))).then(ok),
      this.sb.from("absences").select("user_id").in("statut", ["acceptee", "signalee"]).lte("date_debut", date).gte("date_fin", date).then(ok),
    ]);
    const off = new Set(ab.map((x) => x.user_id));
    return people.filter((p) => p.actif && p.role === "employe" && !off.has(p.id) && canReplace(sh, p.id, date, debut, fin))
      .map((p) => ({ ...p, libre: debut && fin ? freeWindows(sh, p.id, date, debut, fin) : null }));
  }
  async contacts() { return ok(await this.sb.rpc("contacts")) || []; }
  async sendMessage({ cible, titre, corps, user, site, date, debut, fin }) {
    if (cible === "libres") return ok(await this.sb.rpc("send_replacement", { titre, corps, p_site: site || null, p_date: date, p_debut: debut || null, p_fin: fin || null }));
    return ok(await this.sb.rpc("send_message", { cible, titre, corps, p_user: user || null, p_site: site || null, p_date: date || null }));
  }

  async requests() { return ok(await this.sb.from("requests").select("*").order("created_at", { ascending: false }).limit(200)); }
  async createRequest(r) { ok(await this.sb.from("requests").insert({ ...r, user_id: this.me.id, site_id: this.me.site_id })); }
  async answerRequest(id, statut, reponse) { ok(await this.sb.rpc("answer_request", { p_id: id, p_statut: statut, p_reponse: reponse || "" })); }

  async absencesRange(from, to) { return ok(await this.sb.from("absences").select("*").in("statut", ["acceptee", "signalee"]).lte("date_debut", to).gte("date_fin", from)); }
  async absences() { return ok(await this.sb.from("absences").select("*").order("created_at", { ascending: false }).limit(200)); }
  async createAbsence(a) {
    ok(await this.sb.from("absences").insert({ ...a, user_id: this.me.id, site_id: this.me.site_id, statut: a.type === "maladie" ? "signalee" : "en_attente" }));
  }
  async decideAbsence(id, statut, reponse) { ok(await this.sb.rpc("decide_absence", { p_id: id, p_statut: statut, p_reponse: reponse || "" })); }

  async fn(body) {
    const { data, error } = await this.sb.functions.invoke("admin-users", { body });
    if (error) {
      let msg = error.message;
      try { msg = (await error.context.json()).error || msg; } catch {}
      throw new Error(msg);
    }
    if (data?.error) throw new Error(data.error);
    return data;
  }
  async createPerson(p) { return this.fn({ action: "create", ...p }); }
  async resetPin(id) { return this.fn({ action: "reset_pin", user_id: id }); }
  async setActive(id, actif) { return this.fn({ action: "set_active", user_id: id, actif }); }
  async deletePerson(id) { return this.fn({ action: "delete", user_id: id }); }
  // false seulement si le serveur dit que le compte n'est plus actif (pas en cas de réseau coupé).
  async stillActive() {
    const { data, error } = await this.sb.from("profiles").select("actif").eq("id", this.me.id).maybeSingle();
    if (error) return /JWT|session|auth/i.test(error.message) ? false : null;
    return !!data?.actif;
  }
  // Copilote autonome
  async copiloteOn() { return !!ok(await this.sb.rpc("copilote_on")); }
  async copiloteTutoSeen() { try { if (localStorage.getItem("bubble-copi-tuto-" + this.me.id)) return true; } catch {} return !!this.me.copilote_tuto; }
  async markCopiloteTuto() { try { localStorage.setItem("bubble-copi-tuto-" + this.me.id, "1"); } catch {} this.me.copilote_tuto = true; ok(await this.sb.rpc("copilote_tuto_vu")); }
  async copiloteList() { return ok(await this.sb.from("copilote").select("id, nature, titre, corps, nb_captures, statut, reponse, created_at, updated_at").eq("user_id", this.me.id).order("created_at", { ascending: false }).limit(50)); }
  async copiloteSend({ nature, titre, corps, captures = [] }) {
    const caps = captures.slice(0, 3);
    const d = ok(await this.sb.from("copilote").insert({ user_id: this.me.id, nature, titre, corps, nb_captures: caps.length }).select("id").single());
    if (caps.length) ok(await this.sb.from("copilote_captures").insert(caps.map((data, i) => ({ demande_id: d.id, n: i + 1, data }))));
    return d.id;
  }
  async bootstrap(p) { return this.fn({ action: "bootstrap", ...p }); }
  async resetPatron(secret) { return this.fn({ action: "reset_patron", secret }); }
  async adminAccount(secret) { return this.fn({ action: "admin", secret }); }
}
