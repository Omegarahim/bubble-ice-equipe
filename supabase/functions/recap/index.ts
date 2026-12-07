// Fonction Supabase "recap" : récapitulatif hebdomadaire des 3 boutiques envoyé par mail (Brevo).
// Appelée par pg_cron le dimanche (05:00 et 06:00 UTC) : n'envoie que s'il est 7 h à Paris (heure d'été / d'hiver).
// Authentification : en-tête x-hook-secret = push_config.hook_secret (comme la fonction push).
// Corps : {} (envoi planifié) | {force:true} (envoyer maintenant) | {preview:true} (renvoie le HTML sans envoyer).
// Secret : BREVO_API_KEY. Adresses dans push_config : recap_to (destinataires, séparés par des virgules), recap_from (expéditeur vérifié chez Brevo).
import { createClient } from "npm:@supabase/supabase-js@2";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

const SITES = [["lille", "Lille"], ["roubaix", "Roubaix"], ["lens", "Lens"]] as const;
const TYPE: Record<string, string> = { conge: "Congé", absence: "Absence", maladie: "Arrêt maladie" };
const STAT: Record<string, string> = { en_attente: "en attente", acceptee: "acceptée", refusee: "refusée", signalee: "signalée" };
const JOURS = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const addDays = (s: string, n: number) => { const d = new Date(s + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return ymd(d); };
const fr = (s: string) => s.split("-").reverse().slice(0, 2).join("/");
const jour = (s: string) => `${JOURS[new Date(s + "T12:00:00Z").getUTCDay()]} ${fr(s)}`;
const hm = (t: string | null) => (t ? String(t).slice(0, 5) : "");
const toMin = (t: string) => { const [h, m] = hm(t).split(":").map(Number); return h * 60 + m; };
const span = (a?: string | null, b?: string | null) => { if (!a || !b) return 0; let d = toMin(b) - toMin(a); if (d < 0) d += 1440; return d; };
type P = { debut?: string; fin?: string };
const sum = (l: P[] = []) => l.reduce((s, p) => s + span(p.debut, p.fin), 0);
type TS = { user_id: string; site_id: string; work_date: string; arrivee: string | null; depart: string | null; pauses: P[]; coupures?: P[]; plats: number; boissons: number };
const worked = (t: TS) => (t.arrivee && t.depart ? Math.max(0, span(t.arrivee, t.depart) - sum(t.coupures) - sum(t.pauses)) : 0);
const dur = (m: number) => `${Math.floor(m / 60)} h ${pad(m % 60)}`;

// Heure et date à Paris
function paris(now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hour12: false })
    .formatToParts(now).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) % 24 };
}

async function build() {
  const today = paris().date;
  // Semaine écoulée : les 7 jours avant aujourd'hui (le dimanche : du dimanche précédent au samedi).
  const from = addDays(today, -7), to = addDays(today, -1);
  const nFrom = today, nTo = addDays(today, 6);

  const [{ data: people }, { data: ts }, { data: abs }, { data: reqNew }, { data: reqOpen }, { data: shifts }, { data: dispo }] = await Promise.all([
    admin.from("profiles").select("id, prenom, nom, role, site_id, actif"),
    admin.from("timesheets").select("*").gte("work_date", from).lte("work_date", to),
    admin.from("absences").select("*").lte("date_debut", nTo).gte("date_fin", from).neq("statut", "refusee").order("date_debut"),
    admin.from("requests").select("*").gte("created_at", from + "T00:00:00+01:00").lt("created_at", today + "T00:00:00+01:00").order("created_at"),
    admin.from("requests").select("*").neq("statut", "traitee").order("created_at"),
    admin.from("shifts").select("user_id, site_id, work_date, debut, fin").gte("work_date", nFrom).lte("work_date", nTo),
    admin.from("messages").select("id, site_id, ref_date, message_recipients(reponse)").eq("kind", "dispo").gte("created_at", from + "T00:00:00+01:00"),
  ]);
  const who = (id: string) => { const p = (people ?? []).find((x) => x.id === id); return p ? `${p.prenom}${p.nom ? " " + p.nom : ""}` : "—"; };

  const th = (l: string[]) => `<tr>${l.map((x, i) => `<th style="text-align:${i ? "right" : "left"};padding:6px 8px;border-bottom:2px solid #002147;font-size:13px">${x}</th>`).join("")}</tr>`;
  const td = (l: (string | number)[], bold = false) => `<tr>${l.map((x, i) => `<td style="text-align:${i ? "right" : "left"};padding:6px 8px;border-bottom:1px solid #e3e6ee;font-size:14px${bold ? ";font-weight:700" : ""}">${x}</td>`).join("")}</tr>`;
  const table = (head: string[], rows: string) => `<table style="border-collapse:collapse;width:100%;margin:6px 0 14px">${th(head)}${rows}</table>`;
  const list = (l: string[], empty: string) => l.length ? `<ul style="margin:4px 0 14px;padding-left:20px;font-size:14px">${l.map((x) => `<li style="margin:3px 0">${x}</li>`).join("")}</ul>` : `<p style="color:#667;font-size:14px;margin:4px 0 14px">${empty}</p>`;
  const h3 = (s: string) => `<h3 style="font-size:15px;margin:14px 0 4px;color:#002147">${s}</h3>`;

  let total = 0, totalP = 0, totalB = 0;
  const summary: string[] = [];
  const sections = SITES.map(([sid, name]) => {
    const rows = (ts ?? []).filter((t: TS) => t.site_id === sid) as TS[];
    const by = new Map<string, { m: number; d: Set<string>; p: number; b: number }>();
    for (const t of rows) {
      const e = by.get(t.user_id) ?? { m: 0, d: new Set(), p: 0, b: 0 };
      e.m += worked(t); e.d.add(t.work_date); e.p += t.plats || 0; e.b += t.boissons || 0; by.set(t.user_id, e);
    }
    const emp = [...by.entries()].sort((a, b) => b[1].m - a[1].m);
    const m = emp.reduce((s, [, e]) => s + e.m, 0), pl = emp.reduce((s, [, e]) => s + e.p, 0), bo = emp.reduce((s, [, e]) => s + e.b, 0);
    total += m; totalP += pl; totalB += bo;
    summary.push(td([name, dur(m), emp.length, pl, bo]));
    const open = rows.filter((t) => t.arrivee && !t.depart && t.work_date < today);
    const ab = (abs ?? []).filter((a) => a.site_id === sid);
    const rq = (reqNew ?? []).filter((r) => r.site_id === sid), rqo = (reqOpen ?? []).filter((r) => r.site_id === sid);
    const sh = (shifts ?? []).filter((s) => s.site_id === sid);
    const empty: string[] = [];
    for (let i = 0; i < 7; i++) { const d = addDays(nFrom, i); if (!sh.some((s) => s.work_date === d)) empty.push(jour(d)); }
    const planned = sh.reduce((s, x) => s + span(x.debut, x.fin), 0);
    const dp = (dispo ?? []).filter((x) => x.site_id === sid);
    const dpOk = dp.filter((x) => (x.message_recipients ?? []).some((r: { reponse: string | null }) => r.reponse === "oui")).length;
    const fmtAbs = (a: Record<string, string>) => `${esc(who(a.user_id))} : ${TYPE[a.type] ?? a.type} du ${fr(a.date_debut)} au ${fr(a.date_fin)} (${STAT[a.statut] ?? a.statut})`;
    return `<div style="margin:22px 0 8px;padding:14px 16px;border:1px solid #e3e6ee;border-radius:12px">
      <h2 style="margin:0 0 6px;font-size:19px;color:#002147">${name} <span style="font-weight:400;color:#667;font-size:15px">· ${dur(m)} travaillées</span></h2>
      ${h3("Heures par employé")}
      ${emp.length ? table(["Employé", "Jours", "Heures", "Plats", "Boissons"], emp.map(([id, e]) => td([esc(who(id)), e.d.size, dur(e.m), e.p, e.b])).join("") + td(["Total boutique", "", dur(m), pl, bo], true)) : `<p style="color:#667;font-size:14px">Aucune heure saisie cette semaine.</p>`}
      ${open.length ? `<p style="color:#b4235a;font-size:14px;margin:0 0 10px">⚠️ Départ non pointé : ${open.map((t) => `${esc(who(t.user_id))} le ${jour(t.work_date)}`).join(", ")}</p>` : ""}
      ${h3("Absences et congés (semaine écoulée et à venir)")}
      ${list(ab.map(fmtAbs), "Aucune.")}
      ${h3(`Demandes · ${rq.length} nouvelle${rq.length > 1 ? "s" : ""}, ${rqo.length} encore ouverte${rqo.length > 1 ? "s" : ""}`)}
      ${list(rqo.map((r) => `${esc(r.sujet)} <span style="color:#667">(${esc(who(r.user_id))}, ${fr(r.created_at.slice(0, 10))}${r.statut === "en_cours" ? ", en cours" : ""})</span>`), "Aucune demande en attente.")}
      ${dp.length ? `<p style="font-size:14px;margin:0 0 10px">Remplacements demandés : ${dp.length} (${dpOk} avec au moins un « oui »).</p>` : ""}
      ${h3("Semaine qui commence")}
      <p style="font-size:14px;margin:4px 0">${dur(planned)} prévues au planning.${empty.length ? ` <b style="color:#b4235a">Personne de prévu : ${empty.join(", ")}.</b>` : " Tous les jours ont quelqu'un."}</p>
    </div>`;
  }).join("");

  const subject = `Bubble Ice · récap de la semaine du ${fr(from)} au ${fr(to)}`;
  const html = `<!doctype html><html><body style="margin:0;background:#f4f5f9;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#14213d">
  <div style="max-width:640px;margin:0 auto;padding:20px 14px">
    <div style="background:#002147;color:#fff;border-radius:14px;padding:18px 20px">
      <div style="font-size:22px;font-weight:800">Bubble Ice · récap hebdo</div>
      <div style="opacity:.85;margin-top:4px">Du ${jour(from)} au ${jour(to)} · Lille, Roubaix, Lens</div>
    </div>
    <div style="background:#fff;border-radius:14px;padding:16px 18px;margin-top:14px">
      <h2 style="margin:0 0 6px;font-size:19px;color:#002147">Les 3 boutiques</h2>
      ${table(["Boutique", "Heures", "Employés", "Plats", "Boissons"], summary.join("") + td(["Total", dur(total), new Set((ts ?? []).map((t) => t.user_id)).size, totalP, totalB], true))}
      ${sections}
      <p style="color:#889;font-size:12px;margin-top:18px">Envoyé automatiquement chaque dimanche à 7 h par l'appli équipe Bubble Ice. Le détail jour par jour est dans l'appli, onglet Heures > Mensuel.</p>
    </div>
  </div></body></html>`;
  return { subject, html };
}

Deno.serve(async (req) => {
  try {
    const { data: cfg } = await admin.from("push_config").select("hook_secret, recap_to, recap_from").eq("id", 1).single();
    if (!cfg || req.headers.get("x-hook-secret") !== cfg.hook_secret) return json({ error: "Accès refusé" }, 403);
    const body = await req.json().catch(() => ({}));
    if (!body.force && !body.preview && paris().hour !== 7) return json({ skipped: "pas 7 h à Paris" });
    const { subject, html } = await build();
    if (body.preview) return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
    const key = Deno.env.get("BREVO_API_KEY"), from = cfg.recap_from, to = cfg.recap_to;
    if (!key || !from || !to) return json({ error: "BREVO_API_KEY, recap_from ou recap_to manquant" }, 500);
    const r = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": key, "Content-Type": "application/json", accept: "application/json" },
      body: JSON.stringify({ sender: { name: "Bubble Ice", email: from }, to: to.split(",").map((e: string) => ({ email: e.trim() })), subject, htmlContent: html }),
    });
    const out = await r.text();
    if (!r.ok) { console.error("brevo", r.status, out); return json({ error: "Brevo " + r.status, detail: out }, 502); }
    return json({ sent: true, subject });
  } catch (e) {
    console.error(e);
    return json({ error: (e as Error).message }, 500);
  }
});
