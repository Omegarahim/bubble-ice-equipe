// Fonction Supabase "push" : notifications sur le téléphone (Web Push), même appli fermée.
// - GET ?key ou {action:"key"} : clé publique VAPID (créée au premier appel, gardée dans push_config).
// - Appels de la base (déclencheurs) avec l'en-tête x-hook-secret : calcule qui prévenir et envoie.
// La base n'envoie que des identifiants : la fonction relit tout elle-même avec la clé service.
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

type Cfg = { hook_secret: string; vapid_public: string | null; vapid_private: string | null };
async function config(): Promise<Cfg> {
  const { data, error } = await admin.from("push_config").select("*").eq("id", 1).single();
  if (error) throw error;
  if (!data.vapid_public) {
    const k = webpush.generateVAPIDKeys();
    await admin.from("push_config").update({ vapid_public: k.publicKey, vapid_private: k.privateKey }).eq("id", 1).is("vapid_public", null);
    const { data: d2 } = await admin.from("push_config").select("*").eq("id", 1).single();
    return d2 as Cfg;
  }
  return data as Cfg;
}

const SITES: Record<string, string> = { roubaix: "Roubaix", lille: "Lille", lens: "Lens" };
const fr = (d: string) => d ? d.split("-").reverse().join("/") : "";
const cut = (s: string, n = 140) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

type Note = { title: string; body: string; url: string; tag?: string };

// Patrons, et responsables de la boutique sauf si la demande est pour le patron uniquement.
async function managers(site: string, patronOnly: boolean, except: string) {
  const { data } = await admin.from("profiles").select("id, role, site_id").eq("actif", true).in("role", ["patron", "responsable"]);
  return (data ?? []).filter((p) => p.id !== except && (p.role === "patron" || (!patronOnly && p.site_id === site))).map((p) => p.id);
}
async function person(id: string) {
  const { data } = await admin.from("profiles").select("prenom, nom, site_id").eq("id", id).single();
  return data ?? { prenom: "Quelqu'un", nom: "", site_id: "" };
}

async function deliver(cfg: Cfg, sends: { users: string[]; note: Note }[]) {
  webpush.setVapidDetails("mailto:notifications@bubble-ice.app", cfg.vapid_public!, cfg.vapid_private!);
  let ok = 0, gone = 0;
  // Pastille sur l'icône de l'appli : messages non lus + demandes à traiter (comme dans l'appli).
  const badges = new Map<string, number>();
  const badge = async (u: string) => {
    if (!badges.has(u)) { const { data } = await admin.rpc("badge_count", { u }); badges.set(u, Number(data) || 0); }
    return badges.get(u)!;
  };
  for (const { users, note } of sends) {
    if (!users.length) continue;
    const { data: subs } = await admin.from("push_subscriptions").select("*").in("user_id", users);
    for (const s of subs ?? []) {
      try {
        const payload = JSON.stringify({ ...note, badge: await badge(s.user_id) });
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 86400, urgency: "high" });
        ok++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) { await admin.from("push_subscriptions").delete().eq("endpoint", s.endpoint); gone++; }
        else console.error("push", code, (e as Error).message);
      }
    }
  }
  return { ok, gone };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
    const cfg = await config();
    if (req.method === "GET" || body.action === "key") return json({ key: cfg.vapid_public });
    if (req.headers.get("x-hook-secret") !== cfg.hook_secret) return json({ error: "Accès refusé" }, 403);

    const sends: { users: string[]; note: Note }[] = [];

    if (body.type === "message") {
      const byMsg = new Map<string, string[]>();
      for (const it of body.items ?? []) byMsg.set(it.m, [...(byMsg.get(it.m) ?? []), it.u]);
      for (const [mid, users] of byMsg) {
        const { data: m } = await admin.from("messages").select("*").eq("id", mid).single();
        if (!m) continue;
        const title = m.kind === "dispo" ? `Remplacement : ${m.titre}` : m.titre;
        const from = m.sender_nom && m.kind !== "systeme" ? `${m.sender_nom} : ` : "";
        sends.push({ users, note: { title, body: cut(from + (m.corps || "")), url: "#messages/recus", tag: "msg-" + mid } });
      }
    }

    if (body.type === "dispo_reply") {
      for (const it of body.items ?? []) {
        const { data: m } = await admin.from("messages").select("sender_id, ref_date, kind").eq("id", it.m).single();
        if (!m?.sender_id || m.kind !== "dispo") continue;
        const p = await person(it.u);
        const oui = it.r === "oui";
        sends.push({ users: [m.sender_id], note: {
          title: oui ? `${p.prenom} est dispo` : `${p.prenom} n'est pas dispo`,
          body: `Remplacement du ${fr(m.ref_date)}${oui ? " : tu peux le mettre au planning." : "."}`, url: "#messages/envoyes", tag: "dispo-" + it.m + it.u } });
      }
    }

    if (body.type === "request") {
      const { data: r } = await admin.from("requests").select("*").eq("id", body.id).single();
      if (r) {
        const p = await person(r.user_id);
        sends.push({ users: await managers(r.site_id, r.destinataire === "patron", r.user_id), note: {
          title: `Nouvelle demande · ${p.prenom} (${SITES[r.site_id] ?? r.site_id})`, body: cut(r.sujet + (r.details ? " : " + r.details : "")), url: "#demandes/traiter", tag: "rq-" + r.id } });
      }
    }

    if (body.type === "absence") {
      const { data: a } = await admin.from("absences").select("*").eq("id", body.id).single();
      if (a) {
        const p = await person(a.user_id);
        const what = a.type === "maladie" ? "Arrêt maladie" : a.type === "conge" ? "Demande de congé" : "Demande d'absence";
        const dates = a.date_debut === a.date_fin ? `Le ${fr(a.date_debut)}` : `Du ${fr(a.date_debut)} au ${fr(a.date_fin)}`;
        sends.push({ users: await managers(a.site_id, false, a.user_id), note: {
          title: `${what} · ${p.prenom} (${SITES[a.site_id] ?? a.site_id})`, body: dates + (a.statut === "en_attente" ? " · à valider" : ""), url: "#demandes/traiter", tag: "ab-" + a.id } });
      }
    }

    // Notifications déjà rédigées par la base (rappels de pointage, échanges de créneaux).
    if (body.type === "notes") {
      for (const n of body.items ?? []) {
        if (!Array.isArray(n.users) || !n.title) continue;
        sends.push({ users: n.users, note: { title: String(n.title), body: cut(String(n.body ?? "")), url: String(n.url ?? "#accueil"), tag: n.tag } });
      }
    }

    return json(await deliver(cfg, sends));
  } catch (e) {
    console.error(e);
    return json({ error: (e as Error).message }, 400);
  }
});
