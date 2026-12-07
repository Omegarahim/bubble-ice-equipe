// Fonction Supabase "admin-users" : création des comptes, codes et PIN.
// Elle seule détient la clé service ; l'appli ne l'a jamais.
// Actions : bootstrap (premier compte patron), reset_patron, admin (compte administrateur de Rahim), create, reset_pin, set_active, delete.
// verify_jwt est désactivé : la fonction vérifie elle-même la session (getUser) ou le secret d'installation.
import { createClient } from "npm:@supabase/supabase-js@2";

const URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const DOMAIN = Deno.env.get("LOGIN_DOMAIN") ?? "equipe.bubble-ice.app";
const BOOT = Deno.env.get("BOOTSTRAP_SECRET") ?? "";
const PREFIX: Record<string, string> = { roubaix: "RBX", lille: "LIL", lens: "LNS" };

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const admin = createClient(URL, SERVICE, { auth: { persistSession: false } });

function digits(n: number) {
  const a = crypto.getRandomValues(new Uint32Array(n));
  return Array.from(a, (x) => String(x % 10)).join("");
}

async function newCode(prefix: string) {
  for (let i = 0; i < 20; i++) {
    const code = `${prefix}-${digits(4)}`;
    const { data } = await admin.from("profiles").select("id").eq("code", code).maybeSingle();
    if (!data) return code;
  }
  throw new Error("Impossible de générer un code");
}

async function createAccount(p: { prenom: string; nom: string; role: string; site_id: string | null }) {
  const prefix = p.role === "admin" ? "ADM" : p.role === "patron" ? "PAT" : PREFIX[p.site_id ?? ""];
  if (!prefix) throw new Error("Boutique inconnue");
  const code = await newCode(prefix);
  const pin = digits(6);
  const { data, error } = await admin.auth.admin.createUser({
    email: `${code.toLowerCase()}@${DOMAIN}`,
    password: pin,
    email_confirm: true,
  });
  if (error) throw error;
  const { error: e2 } = await admin.from("profiles").insert({
    id: data.user.id, code, prenom: p.prenom.trim(), nom: (p.nom ?? "").trim(), role: p.role, site_id: p.site_id,
  });
  if (e2) { await admin.auth.admin.deleteUser(data.user.id); throw e2; }
  return { id: data.user.id, code, pin };
}

async function isFirstPatron(t: { id: string; role: string }) {
  if (t.role !== "patron") return false;
  const { data: first } = await admin.from("profiles").select("id").eq("role", "patron").order("created_at").limit(1).maybeSingle();
  return first?.id === t.id;
}

// Déconnecte tout de suite : bloque la reconnexion, coupe les sessions ouvertes, arrête les notifications.
async function cut(id: string) {
  await admin.auth.admin.updateUserById(id, { ban_duration: "876000h" });
  await admin.rpc("kill_sessions", { u: id });
  await admin.from("push_subscriptions").delete().eq("user_id", id);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const body = await req.json();

    // Premier lancement : crée le compte patron, une seule fois.
    if (body.action === "bootstrap") {
      if (!BOOT || body.secret !== BOOT) return json({ error: "Code d'installation incorrect" }, 403);
      const { count } = await admin.from("profiles").select("id", { count: "exact", head: true }).eq("role", "patron");
      if ((count ?? 0) > 0) return json({ error: "Le compte patron existe déjà" }, 409);
      if (!body.prenom?.trim()) return json({ error: "Prénom manquant" }, 400);
      return json(await createAccount({ prenom: body.prenom, nom: body.nom ?? "", role: "patron", site_id: body.site_id ?? null }));
    }

    // PIN du patron perdu : un nouveau PIN avec la phrase d'installation.
    if (body.action === "reset_patron") {
      if (!BOOT || body.secret !== BOOT) return json({ error: "Code d'installation incorrect" }, 403);
      const { data: p } = await admin.from("profiles").select("*").eq("role", "patron").order("created_at").limit(1).maybeSingle();
      if (!p) return json({ error: "Aucun compte patron" }, 404);
      const pin = digits(6);
      const { error } = await admin.auth.admin.updateUserById(p.id, { password: pin, ban_duration: "none" });
      if (error) throw error;
      await admin.from("profiles").update({ actif: true }).eq("id", p.id);
      return json({ code: p.code, pin });
    }

    // Compte administrateur (Rahim) : caché de l'équipe et du planning, reçoit les réponses aux messages de mise à jour.
    // Avec la phrase d'installation : crée le compte, ou donne un nouveau PIN s'il existe déjà.
    if (body.action === "admin") {
      if (!BOOT || body.secret !== BOOT) return json({ error: "Code d'installation incorrect" }, 403);
      const { data: a } = await admin.from("profiles").select("*").eq("role", "admin").order("created_at").limit(1).maybeSingle();
      if (a) {
        const pin = digits(6);
        const { error } = await admin.auth.admin.updateUserById(a.id, { password: pin, ban_duration: "none" });
        if (error) throw error;
        await admin.from("profiles").update({ actif: true, supprime: false }).eq("id", a.id);
        return json({ code: a.code, pin, existing: true });
      }
      const prenom = (body.prenom ?? "").trim() || "Rahim (Administrateur)";
      return json(await createAccount({ prenom, nom: "", role: "admin", site_id: null }));
    }

    // Toutes les autres actions : l'appelant doit être connecté, patron, responsable ou administrateur.
    const token = (req.headers.get("Authorization") ?? "").replace("Bearer ", "");
    const { data: who } = await admin.auth.getUser(token);
    if (!who?.user) return json({ error: "Non connecté" }, 401);
    const { data: me } = await admin.from("profiles").select("*").eq("id", who.user.id).single();
    if (!me?.actif || !["patron", "responsable", "admin"].includes(me.role)) return json({ error: "Accès refusé" }, 403);
    // L'administrateur (Rahim) a les mêmes droits qu'un patron sur les comptes.
    const boss = me.role === "patron" || me.role === "admin";
    const canSite = (s: string | null) => boss || (s !== null && s === me.site_id);

    async function target(id: string) {
      const { data: t } = await admin.from("profiles").select("*").eq("id", id).single();
      if (!t || t.id === me.id || t.role === "admin" || !canSite(t.site_id) || (!boss && t.role !== "employe")) throw new Error("Accès refusé");
      return t;
    }

    if (body.action === "create") {
      const role = boss ? body.role : "employe";
      // Un patron peut créer un autre patron (mêmes droits que lui : les 3 boutiques).
      if (!["patron", "responsable", "employe"].includes(role)) return json({ error: "Rôle invalide" }, 400);
      if (!canSite(body.site_id)) return json({ error: "Accès refusé" }, 403);
      if (!body.prenom?.trim()) return json({ error: "Prénom manquant" }, 400);
      return json(await createAccount({ prenom: body.prenom, nom: body.nom ?? "", role, site_id: body.site_id }));
    }

    if (body.action === "reset_pin") {
      const t = await target(body.user_id);
      const pin = digits(6);
      const { error } = await admin.auth.admin.updateUserById(t.id, { password: pin });
      if (error) throw error;
      return json({ code: t.code, pin });
    }

    if (body.action === "set_active") {
      const t = await target(body.user_id);
      // Le compte patron principal (le premier créé) ne peut pas être désactivé : c'est lui que reset_patron récupère.
      if (!body.actif && await isFirstPatron(t)) return json({ error: "Le compte patron principal ne peut pas être désactivé" }, 403);
      await admin.from("profiles").update({ actif: !!body.actif }).eq("id", t.id);
      if (body.actif) await admin.auth.admin.updateUserById(t.id, { ban_duration: "none" });
      else await cut(t.id);
      return json({ ok: true });
    }

    // Supprimer : plus de connexion, disparaît de l'Équipe et du planning à venir ;
    // ses heures passées restent (paie). Le compte n'est pas effacé de la base.
    if (body.action === "delete") {
      const t = await target(body.user_id);
      if (await isFirstPatron(t)) return json({ error: "Le compte patron principal ne peut pas être supprimé" }, 403);
      await admin.from("profiles").update({ actif: false, supprime: true }).eq("id", t.id);
      await cut(t.id);
      await admin.from("shifts").delete().eq("user_id", t.id).gte("work_date", new Date().toISOString().slice(0, 10));
      return json({ ok: true });
    }

    return json({ error: "Action inconnue" }, 400);
  } catch (e) {
    return json({ error: (e as Error).message }, 400);
  }
});
