import { ymd, parseYmd, addDays, today, mondayOf, nowHM, nowHM5, hm, workedMinutes, pauseMinutes, presenceMinutes, coupureMinutes, services, shiftMinutes, dur, esc,
  longDate, shortDate, numDate, ago } from "./util.js";
import { DemoApi } from "./api-demo.js";
import { createSupabaseApi } from "./api-supabase.js";
import { tutoCards, COPILOTE_CARDS } from "./tuto.js";
import { analyse, siteStats, horairesOf, JOURS, CLEAN_TOLERANCE } from "./analyse.js";
import { viewCA as caPage } from "./ca.js";

const cfg = window.BUBBLE_CONFIG || {};
const $app = document.getElementById("app");
const $sheet = document.getElementById("sheet");
const $toast = document.getElementById("toast");

let api, me, sites = [], people = [], directory = [], siteFilter = null, unread = 0, pending = 0, view = "accueil", copiOn = false;
const state = { tsSite: null, extra: {}, week: mondayOf(new Date()), tsDate: today(), tsMode: "jour", month: today().slice(0, 7), msgTab: null, dmTab: "traiter", monthEmp: null };

const ROLE = { patron: "Patron", responsable: "Responsable", employe: "Employé·e", admin: "Administrateur" };
const CAT = { materiel: "Matériel", tenue: "Tenue / t-shirt", probleme: "Problème", autre: "Autre" };
const RQS = { ouverte: ["Ouverte", "wait"], en_cours: ["En cours", "info"], traitee: ["Traitée", "ok"] };
const ABT = { conge: "Congé", absence: "Absence", maladie: "Arrêt maladie" };
const ABS = { en_attente: ["En attente", "wait"], acceptee: ["Acceptée", "ok"], refusee: ["Refusée", "no"], signalee: ["Transmis", "info"] };
const SLOTS = [["11:00", "17:00"], ["14:00", "20:00"], ["17:00", "23:00"], ["12:00", "19:00"]];

const isMgr = () => me && ["patron", "responsable", "admin"].includes(me.role);
// Patron ou administrateur : voit les 3 boutiques (l'administrateur ne fait que regarder et corriger, il n'écrit qu'aux patrons).
const isBoss = () => me && ["patron", "admin"].includes(me.role);
// Compte administrateur (Rahim) : seulement les messages, caché de l'équipe et du planning.
const isAdmin = () => me?.role === "admin";
const curSite = () => (isBoss() ? siteFilter : me.site_id);
const siteName = (id) => (sites.find((s) => s.id === id)?.nom || "").replace("Bubble Ice ", "") || "—";
const person = (id) => people.find((p) => p.id === id) || directory.find((p) => p.id === id) || (me.id === id ? me : null);
const pname = (id) => { const p = person(id); return p ? `${p.prenom}${p.nom ? " " + p.nom : ""}` : "—"; };
/* Listes de personnes : groupées par boutique (celle en cours d'abord), puis par prénom de A à Z,
   avec un champ qui filtre sur le début du prénom (demande de Rahim). */
const fold = (v) => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const siteOrder = (first) => { const ids = ["lille", "roubaix", "lens"].filter((id) => sites.some((s) => s.id === id)); sites.forEach((s) => ids.includes(s.id) || ids.push(s.id));
  return first && ids.includes(first) ? [first, ...ids.filter((i) => i !== first)] : ids; };
function peopleGroups(list, first, { bosses = "last" } = {}) {
  const byName = (a, b) => a.prenom.localeCompare(b.prenom, "fr", { sensitivity: "base" }) || (a.nom || "").localeCompare(b.nom || "", "fr");
  const isB = (p) => ["patron", "admin"].includes(p.role);
  const g = siteOrder(first).map((sid) => [siteName(sid), list.filter((p) => !isB(p) && p.site_id === sid).sort(byName)]);
  const rest = list.filter((p) => !isB(p) && !siteOrder().includes(p.site_id)).sort(byName);
  if (rest.length) g.push(["Autres", rest]);
  const adm = list.filter((p) => p.role === "admin"), pat = list.filter((p) => p.role === "patron").sort(byName);
  const top = [...(adm.length ? [["Administrateur", adm]] : []), ...(pat.length ? [["Patrons", pat]] : [])];
  return (bosses === "first" ? [...top, ...g] : [...g, ...top]).filter(([, l]) => l.length);
}
// Liste de personnes « tout-en-un » : on touche le champ, la liste de tout le personnel s'ouvre ;
// en tapant les premières lettres du prénom, elle se réduit aux noms qui correspondent.
function peopleSelect({ name = "", id = "", list, first, selected = "", placeholder = "", required = false, bosses, style = "" }) {
  const data = peopleGroups(list, first, { bosses }).map(([l, ps]) => [l, ps.map((p) => ({ v: p.id, t: `${p.prenom}${p.nom ? " " + p.nom : ""}${["patron", "admin"].includes(p.role) || !p.site_id ? "" : " · " + siteName(p.site_id)}`, k: fold(p.prenom) }))]);
  const cur = data.flatMap(([, ps]) => ps).find((p) => p.v === selected);
  return `<div class="psel" data-psel='${esc(JSON.stringify({ data }))}' ${style ? `style="${style}"` : ""}>
    <input type="text" class="pq" value="${esc(cur?.t || "")}" placeholder="Tape ou choisis un prénom…" autocomplete="off" autocapitalize="words" spellcheck="false" aria-label="Choisir une personne" role="combobox">
    <input type="hidden" ${name ? `name="${name}"` : ""} ${id ? `id="${id}"` : ""} ${required ? "data-required" : ""} value="${esc(cur?.v || "")}">
    <div class="plist" hidden role="listbox"></div></div>`;
}
function bindPeopleSearch(root) {
  root.querySelectorAll("[data-psel]").forEach((w) => {
    if (w.dataset.bound) return; w.dataset.bound = "1";
    const { data } = JSON.parse(w.dataset.psel), q = w.querySelector(".pq"), hid = w.querySelector("input[type=hidden]"), box = w.querySelector(".plist");
    const all = data.flatMap(([, ps]) => ps);
    const labelOf = (v) => all.find((p) => p.v === v)?.t || "";
    const pick = (v) => { hid.value = v; q.value = labelOf(v); box.hidden = true; hid.dispatchEvent(new Event("change", { bubbles: true })); hid.dispatchEvent(new Event("pick")); };
    const show = (filter) => {
      const f = data.map(([l, ps]) => [l, ps.filter((p) => !filter || p.k.startsWith(filter))]).filter(([, ps]) => ps.length);
      const n = f.reduce((a, [, ps]) => a + ps.length, 0);
      box.innerHTML = n ? f.map(([l, ps]) => `<div class="pgrp">${esc(l)}</div>${ps.map((p) => `<button type="button" class="popt${p.v === hid.value ? " on" : ""}" data-v="${p.v}">${esc(p.t)}</button>`).join("")}`).join("")
        : `<div class="pnone">Aucun prénom ne commence par « ${esc(q.value.trim())} »</div>`;
      box.hidden = false;
      if (filter && n === 1) { hid.value = f[0][1][0].v; hid.dispatchEvent(new Event("change", { bubbles: true })); }
    };
    q.onfocus = () => { q.select(); show(""); };
    q.oninput = () => { const v = fold(q.value.trim()); if (!v) hid.value = ""; show(v); };
    q.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); const b = box.querySelector(".popt"); if (b && box.querySelectorAll(".popt").length === 1) pick(b.dataset.v); } if (e.key === "Escape") box.hidden = true; };
    box.onpointerdown = (e) => e.preventDefault(); // garde le champ actif pendant le choix
    box.onclick = (e) => { const b = e.target.closest(".popt"); if (b) { pick(b.dataset.v); q.blur(); } };
    q.onblur = () => setTimeout(() => { box.hidden = true; q.value = labelOf(hid.value); }, 150);
    const form = w.closest("form");
    if (form && hid.hasAttribute("data-required") && !form.dataset.pselGuard) {
      form.dataset.pselGuard = "1";
      form.addEventListener("submit", (e) => { const miss = [...form.querySelectorAll("input[data-required]")].find((x) => !x.value);
        if (miss) { e.preventDefault(); e.stopImmediatePropagation(); toast("Choisis une personne dans la liste"); miss.closest(".psel").querySelector(".pq").focus(); } }, true);
    }
  });
}
const tag = ([t, c]) => `<span class="tag ${c}">${esc(t)}</span>`;

/* ---------------- Utilitaires d'interface ---------------- */
let toastT;
function toast(msg) { $toast.textContent = msg; $toast.classList.add("show"); clearTimeout(toastT); toastT = setTimeout(() => $toast.classList.remove("show"), 2600); }
async function run(fn, okMsg) {
  try { const r = await fn(); if (okMsg) toast(okMsg); return r; } catch (e) { toast(e.message || "Erreur"); throw e; }
}
function openSheet(html, bind) {
  $sheet.innerHTML = `<div class="panel" role="dialog" aria-modal="true">${html}</div>`;
  $sheet.hidden = false;
  const panel = $sheet.firstElementChild;
  panel.querySelector("input:not(.pq),select,textarea")?.focus({ preventScroll: true });
  bind?.(panel);
  bindPeopleSearch(panel);
  return panel;
}
function closeSheet() { $sheet.hidden = true; $sheet.innerHTML = ""; }
$sheet.addEventListener("click", (e) => { if (e.target === $sheet || e.target.closest("[data-close]")) closeSheet(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$sheet.hidden) closeSheet(); });
const formData = (f) => Object.fromEntries(new FormData(f).entries());
// Anti double envoi : un deuxième appui rapide sur « Envoyer » (ou tout autre bouton de formulaire) est ignoré.
document.addEventListener("submit", (e) => {
  const f = e.target;
  if (f.dataset.busy) { e.preventDefault(); e.stopImmediatePropagation(); return; }
  f.dataset.busy = "1";
  const btns = [...f.querySelectorAll("button:not([type=button])")];
  btns.forEach((b) => (b.disabled = true));
  setTimeout(() => { delete f.dataset.busy; btns.forEach((b) => (b.disabled = false)); }, 2000);
}, true);

const ICON = {
  accueil: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
  heures: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  planning: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  messages: '<path d="M4 5h16v11H9l-5 4z"/>',
  demandes: '<path d="M4 4h16v16H4z"/><path d="M8 9h8M8 13h5"/>',
  copilote: '<path d="M15 4V2M15 16v-2M8 9h2M20 9h2M17.8 11.8 19 13M17.8 6.2 19 5M3 21l9-9M12.2 6.2 11 5"/>',
  ca: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  equipe: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><circle cx="17" cy="9" r="2.5"/><path d="M17 14c2.4 0 4 1.5 4.6 4"/>',
};
ICON.settings = `<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>`;
const icon = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k]}</svg>`;
const LOGO = `<img src="icons/logo.png" alt="" width="34" height="34" style="border-radius:50%">`;

/* ---------------- Démarrage ---------------- */
async function boot() {
  try { api = cfg.supabaseUrl ? await createSupabaseApi(cfg) : new DemoApi(); }
  catch (e) { $app.innerHTML = `<div class="boot">Impossible de joindre le serveur. Vérifie ta connexion puis recharge la page.</div>`; return; }
  me = await api.session();
  if (!me) return renderLogin();
  start();
}

async function start() {
  sites = await api.sites();
  try { copiOn = await api.copiloteOn(); } catch { copiOn = false; }
  if (isMgr()) [people, directory] = await Promise.all([api.people(null), api.directory()]);
  api.onNotify(async () => { await refreshBadges(); toast("Nouveau message"); if (view === "messages") render(); });
  renderShell();
  pushChecked = pushRefresh();
  window.addEventListener("hashchange", route);
  await openFromNotification();
  await maybeSurprise();
  const tutoNow = !isAdmin() && !(await api.tutoSeen());
  if (tutoNow) openTuto(true);
  route();
  if (!tutoNow) maybeNotifAlert();
  setInterval(kickCheck, 30 * 1000);
  let hiddenAt = 0;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") { hiddenAt = Date.now(); return; }
    kickCheck(); maybeSurprise();
    // Appli rouverte après 10 min en arrière-plan = nouvelle ouverture (iPhone ne relance pas toujours l'appli).
    if (hiddenAt && Date.now() - hiddenAt > 10 * 60 * 1000) maybeNotifAlert();
  });
}

// Vidéo surprise : profiles.surprise = adresse d'une vidéo, jouée une seule fois puis effacée.
let surpriseOpen = false;
async function maybeSurprise() {
  if (surpriseOpen || !me) return;
  let src = null;
  try { src = await api.surprise(); } catch {}
  if (!src) return;
  surpriseOpen = true;
  try { await api.markSurpriseSeen(); } catch {}
  return new Promise((resolve) => {
    const box = document.createElement("div");
    box.className = "surprise"; box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true"); box.setAttribute("aria-label", "Surprise");
    box.innerHTML = `<video src="${esc(src)}" autoplay muted playsinline preload="auto"></video>
      <button class="surprise-close" data-close aria-label="Fermer">✕</button>
      <button class="btn surprise-play" data-play hidden>▶ Lancer la vidéo</button>`;
    document.body.appendChild(box);
    const v = box.querySelector("video"), play = box.querySelector("[data-play]");
    const close = () => { box.remove(); surpriseOpen = false; resolve(); };
    box.querySelector("[data-close]").onclick = close;
    v.addEventListener("ended", () => setTimeout(close, 900));
    play.onclick = () => { play.hidden = true; v.play().catch(() => {}); };
    v.play().catch(() => {});
    setTimeout(() => { if (v.paused && !v.ended && box.isConnected) play.hidden = false; }, 1500);
  });
}

// Compte désactivé ou supprimé pendant que l'appli est ouverte : déconnexion immédiate.
async function kickCheck() {
  if (!me || (await api.stillActive()) !== false) return;
  me = null;
  try { await api.logout(); } catch {}
  try { sessionStorage.setItem("bubble-kicked", "1"); } catch {}
  location.hash = ""; location.reload();
}

function tabsFor() {
  const t = isMgr()
    ? [["accueil", "Accueil"], ["planning", "Planning"], ["heures", "Heures"], ["messages", "Messages"], ["demandes", "Demandes"], ["equipe", "Équipe"]]
    : [["accueil", "Accueil"], ["heures", "Heures"], ["planning", "Planning"], ["messages", "Messages"], ["demandes", "Demandes"]];
  // Copilote autonome : pas dans la barre (7 onglets se chevauchent), bouton sur l'Accueil (demande Rahim).
  // Chiffre d'affaires : onglet réservé aux patrons et à l'administrateur (demande Rahim 2026-12-19).
  // Responsables (demande Rahim 2026-12-20) : leur boutique uniquement, sans vue globale.
  if (isBoss() || (me?.role === "responsable" && me.site_id)) t.push(["ca", "CA"]);
  return t;
}

function renderShell() {
  const switcher = isBoss()
    ? `<div class="seg" id="sites" role="group" aria-label="Boutique">${[[null, "Toutes"], ...sites.map((s) => [s.id, siteName(s.id)])]
        .map(([id, n]) => `<button data-site="${id ?? ""}" aria-pressed="${(id ?? null) === siteFilter}">${esc(n)}</button>`).join("")}</div>` : "";
  $app.innerHTML = `${api.demo ? `<div class="demo-banner">Mode démo : données d'exemple enregistrées seulement sur cet appareil.</div>` : ""}
  <div class="shell">
    <header class="top">
      <div class="brand">${LOGO}<span>Bubble Ice</span></div>
      <div class="who"><b>${esc(me.prenom)}</b>${esc(ROLE[me.role])}${["patron", "admin"].includes(me.role) ? "" : " · " + esc(siteName(me.site_id))}</div>
      <button class="iconbtn" id="settings" aria-label="Paramètres" title="Paramètres">${icon("settings")}</button>
      ${switcher ? `<div style="flex-basis:100%">${switcher}</div>` : ""}
    </header>
    <nav class="tabs${tabsFor().length > 6 ? " t7" : ""}" aria-label="Sections">${tabsFor().map(([k, l]) =>
      `<a href="#${k}" data-tab="${k}">${icon(k)}<span>${l}</span><span class="dot" data-dot="${k}" hidden></span></a>`).join("")}</nav>
    <main id="main"></main>
  </div>`;
  document.getElementById("settings").onclick = settingsSheet;
  document.getElementById("sites")?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-site]"); if (!b) return;
    siteFilter = b.dataset.site || null;
    document.querySelectorAll("#sites button").forEach((x) => x.setAttribute("aria-pressed", x === b));
    render();
  });
}

function route() {
  // "#messages/recus" : ouvre un menu sur un onglet précis (liens des notifications).
  let [h, sub] = location.hash.slice(1).split("/");
  // Fiche analytique d'un employé : patrons et administrateur seulement.
  // Copilote autonome : page ouverte depuis le bouton de l'Accueil (comptes autorisés seulement).
  if (h === "copilote") {
    if (copiOn) { view = "copilote"; document.querySelectorAll("nav.tabs a").forEach((a) => a.dataset.tab === "accueil" ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")); return render(); }
    history.replaceState(null, "", "#accueil"); h = "accueil"; sub = null;
  }
  if (h === "fiche" || h === "stats") {
    if (isBoss() && (sub || h === "stats")) { if (h === "fiche") state.ficheId = sub; view = h; document.querySelectorAll("nav.tabs a").forEach((a) => a.dataset.tab === "accueil" ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")); return render(); }
    history.replaceState(null, "", "#accueil"); h = "accueil"; sub = null;
  }
  if (sub) {
    if (h === "messages" && ["envoyer", "envoyes", "recus"].includes(sub)) state.msgTab = sub;
    if (h === "demandes" && ["traiter", "historique", "moi"].includes(sub)) state.dmTab = sub;
    // Notification « CA enregistré » : ouvre l'onglet CA sur la boutique concernée (patrons).
    if (h === "ca" && isBoss() && sites.some((x) => x.id === sub)) { siteFilter = sub; state.caSite = sub; document.querySelectorAll("#sites button").forEach((x) => x.setAttribute("aria-pressed", x.dataset.site === sub)); }
    history.replaceState(null, "", "#" + h);
  }
  view = tabsFor().some(([k]) => k === h) ? h : tabsFor()[0][0];
  document.querySelectorAll("nav.tabs a").forEach((a) => a.dataset.tab === view ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"));
  render();
}

async function refreshBadges() {
  const inbox = await api.inbox();
  unread = inbox.filter((m) => !m.read_at).length;
  // L'administrateur voit les demandes mais n'y répond pas : pas de pastille sur Demandes pour lui.
  if (isMgr() && !isAdmin()) {
    const [ab, rq] = await Promise.all([api.absences(), api.requests()]);
    pending = ab.filter((a) => a.statut === "en_attente" && a.user_id !== me.id).length + rq.filter((r) => r.statut === "ouverte" && r.user_id !== me.id).length;
  }
  const set = (k, n) => { const d = document.querySelector(`[data-dot="${k}"]`); if (d) { d.hidden = !n; d.textContent = n; } };
  set("messages", unread); set("demandes", pending);
  // Pastille sur l'icône de l'appli (écran d'accueil du téléphone), comme WhatsApp.
  try { const n = unread + pending; if (navigator.setAppBadge) n ? navigator.setAppBadge(n) : navigator.clearAppBadge(); } catch {}
}

// Sur téléphone, les tableaux .stack s'affichent en fiches : chaque case reprend le titre de sa colonne.
function labelStacks(root) {
  root.querySelectorAll("table.stack").forEach((t) => {
    const heads = [...t.querySelectorAll("thead th")].map((th) => th.textContent.trim());
    t.querySelectorAll("tbody tr").forEach((tr) => [...tr.children].forEach((td, i) => { if (heads[i] && !td.dataset.l) td.dataset.l = heads[i]; }));
  });
}

async function render() {
  const main = document.getElementById("main");
  if (!main) return;
  typing = false;
  main.onclick = null; main.onchange = null; main.oninput = null;
  try {
    await VIEWS[view](main);
    labelStacks(main);
    bindPeopleSearch(main);
  } catch (e) {
    console.error(e);
    main.innerHTML = `<div class="empty">Impossible de charger cette page : ${esc(e.message)}</div>`;
  }
  refreshBadges().catch(() => {});
}
function actions(main, map) {
  main.onclick = async (e) => {
    const b = e.target.closest("[data-act]");
    if (b && map[b.dataset.act]) { e.preventDefault(); try { await map[b.dataset.act](b); } catch (err) { console.error(err); } }
  };
}

/* ---------------- Connexion ---------------- */
function renderLogin() {
  $app.innerHTML = `<section class="login">
    <img class="cup" src="icons/logo.png" alt="Logo Bubble Ice">
    <h1>Bubble Ice</h1>
    <p class="sub">Espace équipe · Roubaix · Lille · Lens</p>
    <form id="lf" autocomplete="on">
      <label class="f">Mon code personnel<input name="code" class="code-in" placeholder="ex. LIL-4821" autocomplete="username" autocapitalize="characters" required></label>
      <label class="f">Mon PIN (6 chiffres)<input name="pin" type="password" inputmode="numeric" pattern="[0-9]*" autocomplete="current-password" required></label>
      <button class="btn" type="submit">Se connecter</button>
      <p class="mute">Code ou PIN oublié ? Demande un nouveau PIN à ton responsable.</p>
      ${api.demo || !new URLSearchParams(location.search).has("installation") ? "" : `<button type="button" class="btn ghost small" id="boot">Première installation</button>`}
    </form>
    ${api.demo ? `<div class="demo"><b>Essayer la démo (PIN 123456)</b>
      <button data-c="PAT-0001">Noufel · patron</button><button data-c="LIL-1000">Mohammed · resp. Lille</button>
      <button data-c="LIL-1001">Nour · employée Lille</button><button data-c="RBX-1001">Inès · employée Roubaix</button>
      <p style="margin-top:8px">Les employés autres que Noufel, Mohammed, Bilal et Ryad sont des noms d'exemple. <button data-reset>Remettre la démo à zéro</button></p></div>` : ""}
  </section>`;
  try { if (sessionStorage.getItem("bubble-kicked")) { sessionStorage.removeItem("bubble-kicked"); toast("Ton compte a été désactivé. Tu as été déconnecté·e."); } } catch {}
  const f = document.getElementById("lf");
  const go = async (code, pin) => {
    try { me = await api.login(code, pin); start(); } catch (e) { toast(e.message); }
  };
  f.onsubmit = (e) => { e.preventDefault(); const d = formData(f); go(d.code, d.pin); };
  document.querySelectorAll("[data-c]").forEach((b) => (b.onclick = () => go(b.dataset.c, "123456")));
  document.querySelector("[data-reset]")?.addEventListener("click", () => { api.reset(); toast("Démo remise à zéro"); });
  document.getElementById("boot")?.addEventListener("click", bootstrapSheet);
}

function bootstrapSheet() {
  openSheet(`<h2>Première installation</h2>
    <p class="mute">Crée le compte du patron. Avec le code d'installation choisi dans Supabase. Sert aussi à redonner un PIN au patron s'il l'a perdu.</p>
    <form id="bf" class="list">
      <label class="f">Code d'installation<input name="secret" type="password" required></label>
      <label class="f">Prénom du patron<input name="prenom" value="Noufel" required></label>
      <label class="f">Boutique principale<select name="site_id"><option value="roubaix">Roubaix</option><option value="lille">Lille</option><option value="lens">Lens</option></select></label>
      <button class="btn">Créer le compte patron</button>
      <button type="button" class="btn ghost" id="rp">Le patron a perdu son code ou son PIN</button>
      <button type="button" class="btn ghost" id="adm">Compte administrateur (Rahim) : créer ou nouveau PIN</button></form>`, (p) => {
    const f = p.querySelector("#bf");
    f.onsubmit = async (e) => {
      e.preventDefault();
      const r = await run(() => api.bootstrap(formData(f)));
      showCode(r, "Compte patron créé");
    };
    p.querySelector("#rp").onclick = async () => {
      if (!f.secret.value) return toast("Entre d'abord le code d'installation");
      const r = await run(() => api.resetPatron(f.secret.value));
      showCode(r, "Nouveau PIN du patron");
    };
    p.querySelector("#adm").onclick = async () => {
      if (!f.secret.value) return toast("Entre d'abord le code d'installation");
      const r = await run(() => api.adminAccount(f.secret.value));
      showCode(r, r.existing ? "Nouveau PIN du compte administrateur" : "Compte administrateur créé");
    };
  });
}

function showCode(r, title) {
  openSheet(`<h2>${esc(title)}</h2>
    <div class="codebox"><span>Code</span><b>${esc(r.code)}</b><span>PIN</span><b>${esc(r.pin)}</b></div>
    <p class="mute">Note-les maintenant ou envoie-les à la personne : le PIN ne sera plus affiché. En cas d'oubli, il suffit d'en créer un nouveau.</p>
    <div class="row"><button class="btn" id="cp">Copier</button><button class="btn ghost" data-close>Terminé</button></div>`, (p) => {
    p.querySelector("#cp").onclick = async () => {
      try { await navigator.clipboard.writeText(`Bubble Ice\nCode : ${r.code}\nPIN : ${r.pin}`); toast("Copié"); } catch { toast("Copie impossible, recopie à la main"); }
    };
  });
}

/* ---------------- Accueil ---------------- */
// Boutique où pointer maintenant : le créneau en cours ou le prochain du jour, sinon la boutique de la personne.
function punchSite(todays) {
  const now = nowHM();
  const cur = todays.find((s) => hm(s.debut) <= now && (hm(s.fin) > now || hm(s.fin) <= hm(s.debut)));
  const next = todays.find((s) => hm(s.debut) > now);
  return (cur || next || todays[todays.length - 1])?.site_id || me.site_id;
}

// Pointage rattaché au bon service (demande Rahim 2026-12-12) :
// un service de nuit (ex. 20h → 1h) reste celui de la veille au moment du départ,
// et l'arrivée n'est possible qu'1 h au plus avant le début du service prévu au planning.
const PUNCH_AVANCE = 60;
const minOf = (t) => { const [h, m] = hm(t).split(":").map(Number); return h * 60 + m; };
const endMinOf = (s) => { const a = minOf(s.debut), b = minOf(s.fin); return b <= a ? b + 1440 : b; };
const hmOf = (m) => { m = ((m % 1440) + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };
// shifts : mes créneaux de la veille et du jour ; tsY : mes feuilles de la veille.
async function punchTarget(shifts, tsY) {
  const d = today(), y = ymd(addDays(new Date(), -1)), now = minOf(nowHM());
  const byStart = (a, b) => a.debut.localeCompare(b.debut);
  const todays = shifts.filter((s) => s.work_date === d).sort(byStart);
  const yest = shifts.filter((s) => s.work_date === y).sort(byStart);
  // Tant que la fenêtre de pointage du 1er service du jour n'est pas ouverte (ou avant midi sans service), la veille passe d'abord.
  const veilleOk = todays.length ? now < minOf(todays[0].debut) - PUNCH_AVANCE : now < 12 * 60;
  const veille = (site, ts) => ({ date: y, site, ts: ts || null, shifts: yest.filter((s) => s.site_id === site) });
  if (veilleOk) {
    const open = tsY.find((t) => t.arrivee && !t.depart && !t.valide); // départ de la veille pas encore pointé
    if (open) return veille(open.site_id, open);
    const night = yest.filter((s) => endMinOf(s) > 1440 && now < endMinOf(s) - 1440 + 180).pop(); // service de nuit fini il y a moins de 3 h
    if (night) return veille(night.site_id, tsY.find((t) => t.site_id === night.site_id));
  }
  const site = punchSite(todays);
  return { date: d, site, ts: await api.myTimesheet(d, site), shifts: todays.filter((s) => s.site_id === site) };
}
// Peut-on commencer un service maintenant ? after = heure de fin du service précédent (pour « Je reprends »).
function punchWindow(tg, after) {
  const rel = minOf(nowHM()) + (tg.date === today() ? 0 : 1440);
  const cand = (after ? laterShifts(tg, after) : tg.shifts).filter((s) => endMinOf(s) > rel);
  if (!cand.length) {
    if (!tg.shifts.length && me.role !== "employe") return { ok: true };
    return { ok: false, why: tg.shifts.length ? (after ? "Aucun autre service prévu au planning ce jour-là." : "Ton service prévu est déjà terminé : remplis ta feuille d'heures.") : "Aucun service prévu au planning aujourd'hui : demande à ton responsable de t'ajouter." };
  }
  const s = cand[0], open = minOf(s.debut) - PUNCH_AVANCE;
  if (rel >= open) return { ok: true, shift: s };
  return { ok: false, shift: s, why: `Tu pourras pointer à partir de ${hmOf(open)} (1 h avant ton service de ${hm(s.debut)}).` };
}
// Créneaux qui commencent après un départ (un départ après minuit compte pour la nuit, pas pour le matin).
function laterShifts(tg, after) {
  const first = tg.shifts.length ? minOf(tg.shifts[0].debut) : 0;
  const a = minOf(after) + (minOf(after) < first ? 1440 : 0);
  return tg.shifts.filter((s) => minOf(s.debut) >= a);
}
const serviceDu = (date) => `SERVICE DU ${longDate(date).toUpperCase()}`;

async function viewAccueil(main) {
  if (isMgr()) return accueilManager(main);
  const d = today();
  const y = ymd(addDays(new Date(), -1));
  const [allSh, inbox, news, tsY] = await Promise.all([api.myShifts(y, ymd(addDays(new Date(), 14))), api.inbox(), api.news().catch(() => []), api.myTimesheets(y, y)]);
  allSh.sort((a, b) => (a.work_date + a.debut).localeCompare(b.work_date + b.debut));
  const shifts = allSh.filter((s) => s.work_date >= d);
  const todays = shifts.filter((s) => s.work_date === d);
  const next = shifts.find((s) => s.work_date > d);
  const tg = await punchTarget(allSh.filter((s) => s.work_date <= d), tsY);
  main.innerHTML = `
    <section class="card hero">
      <p>${esc(longDate(d))}</p>
      <h1>Bonjour ${esc(me.prenom)}</h1>
      ${todays.length ? todays.map((t) => `<p class="big-time">${hm(t.debut)} → ${hm(t.fin)}</p><p>${esc(t.poste || "Service")} · ${esc(siteName(t.site_id))}</p>`).join("")
            : `<p>Pas de service prévu aujourd'hui.</p>`}
      ${next ? `<p class="mute">Prochain service : ${esc(shortDate(next.work_date))}, ${hm(next.debut)} → ${hm(next.fin)}</p>` : ""}
    </section>
    ${newsCards(news)}
    ${punchCard(tg)}
    <section class="grid2">
      <button class="btn mint" data-act="rq">Faire une demande</button>
      <button class="btn mint" data-act="ab">Demander une absence</button>
      <button class="btn mint" data-act="sick">Envoyer un arrêt maladie</button>
    </section>
    ${pushCard()}${installHint()}
    <section class="list"><div class="row between"><h2>Derniers messages</h2><a href="#messages">Tout voir</a></div>
      ${inbox.slice(0, 3).map(msgItem).join("") || `<div class="empty">Aucun message pour l'instant.</div>`}</section>`;
  actions(main, { ...punchActions(tg), rq: requestSheet, ab: absenceSheet, sick: sickSheet, hideinstall: hideInstall, notif: enablePush, ...dispoActions() });
}

function punchCard(tg) {
  const ts = tg.ts, open = ts?.pauses?.find((p) => !p.fin);
  const early = (w, label) => `<p class="mute">${esc(w.why)}</p><button class="btn ghost" data-act="${label === "in" ? "in" : "again"}">${label === "in" ? "Je commence mon service" : "Je reprends un autre service"}</button>`;
  let body;
  if (ts?.valide) body = `<p>Feuille validée par ton responsable · ${dur(workedMinutes(ts))}</p>`;
  else if (!ts?.arrivee) { const w = punchWindow(tg); body = w.ok ? `<button class="btn" data-act="in">Je commence mon service</button>` : early(w, "in"); }
  else if (ts.depart) { const w = punchWindow(tg, ts.depart); body = `<p>Terminé à ${hm(ts.depart)} : <b>${dur(workedMinutes(ts))}</b> travaillées. <a href="#heures">Ajouter plats et boissons</a></p>
    ${w.ok ? `<button class="btn ghost" data-act="again">Je reprends un autre service</button>` : laterShifts(tg, ts.depart).length ? early(w, "again") : ""}`; }
  else if (open) body = `<p>En pause depuis ${hm(open.debut)}</p><button class="btn" data-act="pauseEnd">Fin de pause</button>`;
  else body = `<p>En service depuis ${services(ts).slice(-1)[0]?.[0] || hm(ts.arrivee)}</p><div class="row"><button class="btn ghost" data-act="pause">Début de pause</button><button class="btn" data-act="out">Je termine</button></div>`;
  const prevu = tg.shifts.map((s) => `${hm(s.debut)} → ${hm(s.fin)}`).join(" · ");
  return `<section class="card punch"><div class="row between"><h3>Pointage · ${esc(siteName(tg.site))}</h3><a href="#heures">Ma feuille</a></div>
    <p class="punch-day">${esc(serviceDu(tg.date))}</p>${prevu ? `<p class="mute">Prévu au planning : ${prevu}</p>` : ""}${body}</section>`;
}
function punchActions(tg) {
  const ts = tg.ts, du = ` · service du ${longDate(tg.date)}`;
  const base = () => ts || { user_id: me.id, site_id: tg.site, work_date: tg.date, arrivee: null, depart: null, pauses: [], coupures: [], aliments: [], plats: 0, boissons: 0, note: "" };
  const save = async (patch, msg) => { await run(() => api.saveTimesheet({ ...base(), ...patch }), msg + du); render(); };
  // Vérifié au moment du toucher : la page a pu rester ouverte longtemps.
  const check = (after) => { const w = punchWindow(tg, after); if (!w.ok) toast(w.why); return w.ok; };
  return {
    in: () => check() && save({ arrivee: nowHM5() }, "Arrivée enregistrée"),
    pause: () => save({ pauses: [...(ts.pauses || []), { debut: nowHM(), fin: "" }] }, "Bonne pause"),
    pauseEnd: () => save({ pauses: ts.pauses.map((p) => (p.fin ? p : { ...p, fin: nowHM() })) }, "Pause terminée"),
    out: () => save({ depart: nowHM5() }, "Départ enregistré"),
    // Deuxième service le même jour : le trou entre les deux devient une coupure (ni travail, ni pause).
    again: () => check(ts.depart) && save({ coupures: [...(ts.coupures || []), { debut: hm(ts.depart), fin: nowHM5() }], depart: null }, "Nouveau service commencé"),
  };
}
/* ---------------- Notifications push ---------------- */
// Toucher une notification : aller directement au bon menu et au bon onglet.
function goTo(hash) { if (!hash) return; if (location.hash === hash) route(); else location.hash = hash; }
if ("serviceWorker" in navigator) navigator.serviceWorker.addEventListener("message", (e) => { if (e.data?.type === "open" && me) goTo(e.data.hash); });
async function openFromNotification() {
  try {
    if (!("caches" in window)) return;
    const c = await caches.open("bubble-ice-open");
    const r = await c.match("open"); if (!r) return;
    await c.delete("open");
    const { hash, at } = await r.json();
    if (Date.now() - at < 120000) goTo(hash);
  } catch {}
}
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const standalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
let pushOn = false; // abonnement actif sur ce téléphone
// Coupé volontairement dans les Paramètres : on ne réabonne pas tout seul au démarrage.
const pushCut = { get: () => { try { return localStorage.getItem("bubble-push-off") === "1"; } catch { return false; } },
  set: (v) => { try { v ? localStorage.setItem("bubble-push-off", "1") : localStorage.removeItem("bubble-push-off"); } catch {} } };
function b64u(s) { const p = "=".repeat((4 - (s.length % 4)) % 4); const r = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(r, (c) => c.charCodeAt(0)); }
async function swReady() { return Promise.race([navigator.serviceWorker.ready, new Promise((_, no) => setTimeout(() => no(new Error("Ouvre l'appli depuis son adresse pour activer les notifications")), 8000))]); }
// Au démarrage : si les notifications sont déjà autorisées, on relie ce téléphone à la personne connectée.
// Dit au serveur ce que ce téléphone permet (patrons : raison affichée dans Équipe quand les notifs ne sont pas actives).
function pushReport(etat) { if (!api.demo) api.pushEtat(etat).catch(() => {}); }
function pushLocalState() {
  if (pushCut.get()) return "coupe";
  if (isIOS && !standalone()) return "safari";
  if (!pushSupported()) return "non_supporte";
  if (Notification.permission === "denied") return "refuse";
  if (Notification.permission !== "granted") return "pas_demande";
  return null;
}
async function pushRefresh() {
  if (api.demo) return;
  const etat = pushLocalState();
  if (etat) return pushReport(etat);
  try {
    const reg = await swReady();
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(await api.pushKey()) });
    await api.savePush(sub.toJSON()); pushOn = true; pushReport("actif");
    document.querySelectorAll("[data-pushcard]").forEach((x) => x.remove());
  } catch { pushReport("erreur"); }
}
async function enablePush() {
  if (api.demo) return toast("Les notifications marchent dans la vraie appli, pas dans la démo");
  if (isIOS && !standalone()) return toast("Sur iPhone : ajoute d'abord l'appli à l'écran d'accueil, puis ouvre-la depuis l'icône");
  if (!pushSupported()) return toast("Ce navigateur ne gère pas les notifications");
  const perm = await Notification.requestPermission();
  if (perm !== "granted") return toast(perm === "denied" ? "Notifications bloquées : autorise-les dans les réglages du téléphone" : "Notifications pas activées");
  await run(async () => {
    const reg = await swReady();
    const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(await api.pushKey()) });
    await api.savePush(sub.toJSON());
  }, "Notifications activées");
  pushCut.set(false); pushReport("actif");
  pushOn = true; render();
}
// À la déconnexion : ce téléphone ne reçoit plus les notifications de cette personne.
async function pushOff() {
  if (api.demo || !pushSupported()) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (sub) { await api.removePush(sub.endpoint).catch(() => {}); await sub.unsubscribe(); }
  } catch {}
}
function pushCard() {
  if (pushOn || pushCut.get() || (pushSupported() && Notification.permission === "granted" && !api.demo)) return "";
  const what = isMgr() ? "les nouvelles demandes, congés, arrêts maladie et réponses de remplacement" : "tes messages, les demandes de remplacement et les réponses à tes demandes";
  const ios = isIOS && !standalone() ? `<p class="mute">Sur iPhone, ajoute d'abord l'appli à l'écran d'accueil, puis ouvre-la depuis l'icône.</p>` : "";
  const denied = pushSupported() && Notification.permission === "denied" ? `<p class="mute">Elles sont bloquées sur ce téléphone : autorise-les dans Réglages → Notifications.</p>` : "";
  return `<section class="card" data-pushcard><h3>Recevoir les notifications</h3><p>Sois prévenu·e sur ton téléphone, même appli fermée : ${what}.</p>${ios}${denied}
    <button class="btn" data-act="notif">Activer les notifications</button></section>`;
}

/* ---------------- Alerte « notifications pas activées » (demande Rahim, 2026-12-12) ---------------- */
// Plein écran à CHAQUE ouverture tant que ce téléphone ne reçoit pas les notifications.
// profiles.alerte_notif_apercu = la montrer une fois quand même (aperçu pour Rahim / Noufel).
let pushChecked = null, alertOpen = false;
async function maybeNotifAlert() {
  if (alertOpen || !me || api.demo) return;
  await (pushChecked ||= pushRefresh());
  let apercu = false;
  try { apercu = await api.notifAlertPreview(); } catch {}
  if (pushOn && !apercu) return;
  if (apercu) { try { await api.markNotifAlertPreview(); } catch {} }
  openNotifAlert();
}
const SHARE_IC = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M8 7l4-4 4 4"/><path d="M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1"/></svg>`;
const ADD_IC = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8v8M8 12h8"/></svg>`;
const DOTS_IC = `<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>`;
const BELL_IC = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>`;
const WARN_IC = `<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/></svg>`;
const NA_STEPS = {
  ios: [
    ["🧭", "Ouvrez l'adresse de l'appli dans <b>Safari</b> (pas Chrome, ni depuis WhatsApp ou Instagram)."],
    [SHARE_IC, "Touchez le bouton <b>Partager</b> (carré avec une flèche), en bas de l'écran. Absent ? Touchez d'abord <b>•••</b>."],
    [ADD_IC, "Touchez <b>« Sur l'écran d'accueil »</b>, puis <b>Ajouter</b>."],
    ["🍦", "Fermez Safari et ouvrez l'appli avec la nouvelle icône <b>Bubble Ice</b>."],
    [BELL_IC, "Sur l'Accueil, touchez <b>« Activer les notifications »</b>, puis <b>Autoriser</b>."],
  ],
  android: [
    ["🌐", "Ouvrez l'adresse de l'appli dans <b>Chrome</b>."],
    [DOTS_IC, "Touchez le menu <b>⋮</b> (3 points) en haut à droite."],
    [ADD_IC, "Touchez <b>« Ajouter à l'écran d'accueil »</b> (ou <b>« Installer l'appli »</b>), puis <b>Installer</b>."],
    ["🍦", "Ouvrez l'appli avec la nouvelle icône <b>Bubble Ice</b>."],
    [BELL_IC, "Sur l'Accueil, touchez <b>« Activer les notifications »</b>, puis <b>Autoriser</b>."],
  ],
};
function openNotifAlert() {
  alertOpen = true;
  let page = 0, os = isIOS ? "ios" : "android";
  const box = document.createElement("div");
  box.className = "tuto notif-alert"; box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true"); box.setAttribute("aria-label", "À lire attentivement");
  document.body.appendChild(box);
  const done = () => { box.remove(); alertOpen = false; };
  const canEnable = () => !pushOn && pushSupported() && !(isIOS && !standalone()) && Notification.permission !== "denied";
  const draw = () => {
    const dots = `<div class="tuto-dots" aria-hidden="true">${[0, 1].map((k) => `<span class="${k === page ? "on" : ""}"></span>`).join("")}</div>`;
    const enable = canEnable() ? `<button class="btn mint" data-on>Activer les notifications</button>` : "";
    box.innerHTML = page === 0 ? `<div class="tuto-card na-p1">
      <section class="card news na-card">
      <div class="na-head"><span class="na-warn">${WARN_IC}</span><h2>À lire attentivement</h2></div>
      <div class="na-text">
        <p>Bonjour,</p>
        <p>Nous vous rappelons qu'il est <b>primordial d'activer les notifications</b> pour être au fait des modifications qui pourraient être effectuées ainsi que pour toute autre communication ou demande.</p>
        <p>Un bouton <b>« Activer les notifications »</b> est présent sur votre page d'accueil : vous pouvez cliquer dessus pour les activer.</p>
        <p>Pour ce faire, il est <b>obligatoire d'ajouter l'application à son écran d'accueil</b> (tutoriel à la page suivante).</p>
        <p>Si vous rencontrez un problème lors de l'activation des notifications, nous vous invitons à nous contacter dès que possible pour pouvoir vous aider à résoudre la situation au plus vite.</p>
        <p>Merci d'avance pour votre coopération,</p>
        <p class="na-sign">Bubble Ice.</p>
      </div></section>
      ${dots}
      <div class="tuto-nav"><span></span><button class="btn" data-next>Voir le tutoriel</button></div></div>`
    : `<div class="tuto-card">
      <div class="tuto-top"><span class="mute">2 / 2</span><span></span></div>
      <h2>Ajouter l'appli à l'écran d'accueil</h2>
      <div class="seg na-os" role="group" aria-label="Téléphone">
        <button data-os="ios" class="${os === "ios" ? "on" : ""}" aria-pressed="${os === "ios"}">📱 iPhone</button>
        <button data-os="android" class="${os === "android" ? "on" : ""}" aria-pressed="${os === "android"}">🤖 Android</button></div>
      <ol class="na-steps">${NA_STEPS[os].map(([ic, t], k) => `<li><span class="na-num">${k + 1}</span><span class="na-ic">${ic}</span><span>${t}</span></li>`).join("")}</ol>
      ${enable}
      ${dots}
      <div class="tuto-nav"><button class="btn ghost" data-prev>Précédent</button><button class="btn" data-close>J'ai compris</button></div></div>`;
    box.querySelector("[data-next]")?.addEventListener("click", () => { page = 1; draw(); box.scrollTop = 0; });
    box.querySelector("[data-prev]")?.addEventListener("click", () => { page = 0; draw(); box.scrollTop = 0; });
    box.querySelector("[data-close]")?.addEventListener("click", done);
    box.querySelectorAll("[data-os]").forEach((b) => b.addEventListener("click", () => { os = b.dataset.os; draw(); }));
    box.querySelector("[data-on]")?.addEventListener("click", async () => { await enablePush(); if (pushOn) done(); else draw(); });
  };
  draw();
}

/* ---------------- Tutoriel de prise en main ---------------- */
// S'ouvre tout seul une seule fois par compte (première connexion), puis seulement via Paramètres → Tutoriel.
function openTuto(first = false, opts = {}) {
  const cards = opts.cards || tutoCards(me.role);
  let i = 0;
  const box = document.createElement("div");
  box.className = "tuto"; box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true"); box.setAttribute("aria-label", "Tutoriel");
  document.body.appendChild(box);
  const done = async () => {
    box.remove(); document.removeEventListener("keydown", keys);
    if (first) { try { await api.markTutoSeen(); } catch {} }
    opts.onClose?.();
  };
  const keys = (e) => { if (e.key === "Escape") done(); if (e.key === "ArrowRight" && i < cards.length - 1) { i++; draw(); } if (e.key === "ArrowLeft" && i > 0) { i--; draw(); } };
  document.addEventListener("keydown", keys);
  const draw = () => {
    const c = cards[i], last = i === cards.length - 1;
    box.innerHTML = `<div class="tuto-card">
      <div class="tuto-top"><span class="mute">${i + 1} / ${cards.length}</span><button class="tuto-skip" data-skip>Ignorer</button></div>
      <div class="tuto-pic${c.emoji ? " emoji" : ""}">${c.emoji ? `<span aria-hidden="true">${c.emoji}</span>` : c.logo ? `<img src="icons/logo.png" alt="" class="tuto-logo">` : `<img src="${c.img}" alt="">`}</div>
      <h2>${esc(c.title)}</h2><p>${c.text}</p>
      ${c.notif && !api.demo && !pushOn ? `<button class="btn mint" data-tnotif>Activer les notifications</button>` : ""}
      <div class="tuto-dots" aria-hidden="true">${cards.map((_, k) => `<span class="${k === i ? "on" : ""}"></span>`).join("")}</div>
      ${last && opts.finale ? `<div class="tuto-final"><button class="btn mint" data-fin="ok">${esc(opts.finale[0])}</button><button class="btn ghost" data-fin="again">${esc(opts.finale[1])}</button></div>
        ${i ? `<div class="tuto-nav"><button class="btn ghost" data-prev>Précédent</button><span></span></div>` : ""}`
      : `<div class="tuto-nav">${i ? `<button class="btn ghost" data-prev>Précédent</button>` : "<span></span>"}
        <button class="btn" data-next>${last ? "C'est parti !" : "Suivant"}</button></div>`}</div>`;
    box.querySelector("[data-skip]").onclick = done;
    box.querySelector("[data-prev]")?.addEventListener("click", () => { i--; draw(); });
    box.querySelector("[data-next]")?.addEventListener("click", () => { if (last) done(); else { i++; draw(); } });
    box.querySelectorAll("[data-fin]").forEach((b) => b.addEventListener("click", async () => { if (b.dataset.fin === "ok") { try { await opts.onNever?.(); } catch {} } done(); }));
    box.querySelector("[data-tnotif]")?.addEventListener("click", async () => { await enablePush(); draw(); });
    (box.querySelector("[data-next]") || box.querySelector("[data-fin]")).focus({ preventScroll: true });
  };
  // Balayer l'écran pour changer de carte
  let x0 = null;
  box.addEventListener("touchstart", (e) => { x0 = e.touches[0].clientX; }, { passive: true });
  box.addEventListener("touchend", (e) => {
    if (x0 === null) return; const dx = e.changedTouches[0].clientX - x0; x0 = null;
    if (dx < -60 && i < cards.length - 1) { i++; draw(); } else if (dx > 60 && i > 0) { i--; draw(); }
  });
  draw();
}

/* ---------------- Paramètres ---------------- */
const THEMES = [["auto", "Auto"], ["light", "Clair"], ["dark", "Sombre"]];
function getTheme() { try { return localStorage.getItem("bubble-theme") || "auto"; } catch { return "auto"; } }
function setTheme(t) {
  try { localStorage.setItem("bubble-theme", t); } catch {}
  if (t === "auto") delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
}
function settingsSheet() {
  const t = getTheme();
  const granted = pushSupported() && Notification.permission === "granted";
  const notif = api.demo ? `<p class="mute">Les notifications marchent dans la vraie appli, pas dans la démo.</p>`
    : pushOn || (granted && !pushCut.get()) ? `<p>${tag(["Activées sur ce téléphone", "ok"])}</p><button class="btn ghost small" data-pushoff>Couper sur ce téléphone</button>`
    : `<p class="mute">Pour être prévenu·e même appli fermée.</p><button class="btn small" data-pushon>Activer les notifications</button>`;
  openSheet(`<div class="settings"><div class="row between"><h2>Paramètres</h2><button class="btn ghost small" data-close>Fermer</button></div>
    <div class="group"><h3>Mon compte</h3><p><b>${esc(me.prenom)}${me.nom ? " " + esc(me.nom) : ""}</b> · ${esc(ROLE[me.role])}${["patron", "admin"].includes(me.role) ? "" : " · " + esc(siteName(me.site_id))}<br>
      <span class="mute">Code : <code>${esc(me.code || "")}</code></span></p></div>
    <div class="group"><h3>Apparence</h3>
      <div class="seg" role="group" aria-label="Apparence">${THEMES.map(([k, l]) => `<button data-theme-set="${k}" aria-pressed="${k === t}">${l}</button>`).join("")}</div>
      <p class="mute">Auto suit le thème de ton téléphone (clair le jour, sombre le soir si tu l'as réglé ainsi).</p></div>
    <div class="group"><h3>Notifications</h3>${notif}</div>
    ${me.role === "patron" && !api.demo ? `<div class="group"><h3>Administrateur</h3><p class="mute">Un problème avec l'appli, une demande ou une idée ? Écris directement à Rahim.</p><button class="btn small" data-admin>Contacter l'Administrateur</button></div>` : ""}
    <div class="group"><h3>Aide</h3><p class="mute">Revoir la prise en main de l'appli, carte par carte.</p><button class="btn ghost small" data-tuto>Tutoriel</button></div>
    <button class="btn logout" data-logout>Déconnexion</button></div>`, (p) => {
    p.querySelectorAll("[data-theme-set]").forEach((b) => (b.onclick = () => {
      setTheme(b.dataset.themeSet);
      p.querySelectorAll("[data-theme-set]").forEach((x) => x.setAttribute("aria-pressed", x === b));
    }));
    p.querySelector("[data-pushon]")?.addEventListener("click", async () => { closeSheet(); await enablePush(); settingsSheet(); });
    p.querySelector("[data-pushoff]")?.addEventListener("click", async () => { await pushOff(); pushOn = false; pushCut.set(true); pushReport("coupe"); closeSheet(); toast("Notifications coupées sur ce téléphone"); render(); });
    p.querySelector("[data-admin]")?.addEventListener("click", async () => {
      const a = (await api.contacts().catch(() => [])).find((c) => c.role === "admin");
      if (!a) return toast("Le compte administrateur n'est pas encore créé");
      closeSheet(); composeSheet("un", { user: a.id, admin: true });
    });
    p.querySelector("[data-tuto]").onclick = () => { closeSheet(); openTuto(false); };
    p.querySelector("[data-logout]").onclick = async () => { try { navigator.clearAppBadge?.(); } catch {} await pushOff(); await api.logout(); location.hash = ""; location.reload(); };
  });
}

function installHint() {
  let hidden = false; try { hidden = localStorage.getItem("bubble-hide-install") === "1"; } catch {}
  if (hidden || matchMedia("(display-mode: standalone)").matches || navigator.standalone) return "";
  return `<section class="card mint"><h3>Installer l'appli sur ton téléphone</h3>
    <p><b>iPhone</b> : ouvre ce site dans Safari, touche Partager puis « Sur l'écran d'accueil ».<br><b>Android</b> : dans Chrome, menu ⋮ puis « Installer l'application ».</p>
    <button class="btn ghost small" data-act="hideinstall">C'est fait</button></section>`;
}
function hideInstall() { try { localStorage.setItem("bubble-hide-install", "1"); } catch {} render(); }

// Blocs repliables de l'Accueil (patrons et administrateur) ; l'état ouvert / fermé est gardé sur le téléphone.
function foldBlock(key, title, defOpen, inner) {
  if (!isBoss()) return inner;
  let open = defOpen; try { const v = localStorage.getItem("bubble-fold-" + key); if (v) open = v === "1"; } catch {}
  return `<details class="fold" data-fold="${key}" ${open ? "open" : ""}><summary><h2>${title}</h2><span class="chev" aria-hidden="true">▾</span></summary>${inner}</details>`;
}
function bindFolds(root) {
  root.querySelectorAll("details[data-fold]").forEach((d) => d.addEventListener("toggle", () => { try { localStorage.setItem("bubble-fold-" + d.dataset.fold, d.open ? "1" : "0"); } catch {} }));
}
/* ---------------- Actualités (publiées par les patrons et l'administrateur) ---------------- */
const NEWS_DUR = [[1, "1 jour"], [3, "3 jours"], [7, "1 semaine"], [30, "1 mois"]];
const newsEnd = (iso) => new Date(iso).toLocaleString("fr-FR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const newsFor = (n) => (n.cible === "patrons" ? "Patrons seulement" : n.site_id ? "Équipe de " + siteName(n.site_id) : "Tous les employés");
// Ce que voient les employés et responsables : les actualités en cours de leur boutique, sur fond jaune.
function newsCards(list) {
  return list.map((n) => `<section class="card news"><p class="news-k">📰 Actualité · de ${esc(n.author_nom || "la direction")}</p>
    <h2>${esc(n.titre)}</h2>${n.corps ? `<p class="pre">${esc(n.corps)}</p>` : ""}</section>`).join("");
}
// Actualités « patrons seulement » de l'Administrateur, vues par les patrons : avec un bouton pour lui répondre.
// (Jamais affiché aux employés / responsables : la base ne leur renvoie pas ces actualités.)
function newsForBosses(list) {
  // L'Administrateur voit aussi ses actualités « patrons » telles que les patrons les voient (aperçu, sans répondre à lui-même).
  if (me.role !== "patron" && !isAdmin()) return "";
  return list.filter((n) => n.cible === "patrons").map((n) => `<section class="card news"><p class="news-k">📰 Actualité pour les patrons · de ${esc(n.author_nom || "l'Administrateur")}</p>
    <h2>${esc(n.titre)}</h2>${n.corps ? `<p class="pre">${esc(n.corps)}</p>` : ""}
    ${isAdmin() ? `<p class="mute" style="margin:0">Aperçu : c'est ce que voient les patrons, avec un bouton « Répondre à Rahim ».</p>` : n.author_id ? `<button class="btn small" data-act="newsreply" data-id="${n.id}">Répondre à ${esc((n.author_nom || "l'Administrateur").replace(/\s*\(Administrateur\)/, ""))}</button>` : ""}</section>`).join("");
}
// Patrons et administrateur : bouton jaune + actualités en cours, modifiables et supprimables.
// Les actualités « patrons » de l'Administrateur ne se gèrent que depuis son compte.
function newsBoss(all) {
  if (!isBoss()) return "";
  const list = isAdmin() ? all : all.filter((n) => n.cible !== "patrons");
  return `${newsForBosses(all)}<button class="btn news-btn" data-act="newsadd">📰 Nouvelle actualité</button>
    ${list.length ? foldBlock("news", `Actualités en cours · ${list.length}`, true, `<section class="list">${list.map((n) => `<article class="item news">
      <div class="row between"><h3>${esc(n.titre)}</h3><span class="tag info">${esc(newsFor(n))}</span></div>
      ${n.corps ? `<p class="pre">${esc(n.corps)}</p>` : ""}
      <p class="meta">De ${esc(n.author_nom || "?")} · visible jusqu'au ${esc(newsEnd(n.expires_at))}</p>
      <div class="row"><button class="btn small ghost" data-act="newsedit" data-id="${n.id}">Modifier / prolonger</button>
      <button class="btn small ghost" data-act="newsdel" data-id="${n.id}">Supprimer</button></div></article>`).join("")}</section>`) : ""}`;
}
function newsSheet(n) {
  if (!isBoss()) return;
  const durs = NEWS_DUR.map(([d, l]) => `<option value="${d}">${n ? "Encore " + l + " à partir de maintenant" : l}</option>`).join("");
  openSheet(`<div class="row between"><h2>${n ? "Modifier l'actualité" : "Nouvelle actualité"}</h2><button class="btn ghost small" data-close>Fermer</button></div>
    <form id="nf" class="list">
      <label class="f">Titre<input name="titre" required maxlength="120" value="${esc(n?.titre || "")}" placeholder="ex. Nouvelle saveur cette semaine"></label>
      <label class="f">Message<textarea name="corps" maxlength="2000" placeholder="Le texte de l'actualité">${esc(n?.corps || "")}</textarea></label>
      <label class="f">Reste affichée<select name="duree">${n ? `<option value="keep">Jusqu'au ${esc(newsEnd(n.expires_at))} (inchangé)</option>` : ""}${durs}</select></label>
      <label class="f">Pour<select name="site_id">${isAdmin() ? `<option value="__patrons" ${n?.cible === "patrons" ? "selected" : ""}>Uniquement les patrons (ils pourront te répondre)</option>` : ""}<option value="" ${n && n.cible !== "patrons" && !n.site_id ? "selected" : ""}>Tous les employés (3 boutiques)</option>
        ${sites.map((x) => `<option value="${x.id}" ${n?.site_id === x.id ? "selected" : ""}>Seulement l'équipe de ${esc(siteName(x.id))}</option>`).join("")}</select></label>
      <button class="btn">${n ? "Enregistrer" : "Publier l'actualité"}</button>
      ${n ? "" : `<p class="mute">Les personnes concernées recevront une notification « Nouvelle actualité ».</p>`}</form>`, (p) => {
    const f = p.querySelector("#nf");
    f.onsubmit = async (e) => {
      e.preventDefault();
      const d = f.duree.value;
      const expires_at = d === "keep" ? n.expires_at : new Date(Date.now() + Number(d) * 86400000).toISOString();
      const pat = f.site_id.value === "__patrons";
      await run(() => api.saveNews({ id: n?.id, titre: f.titre.value.trim(), corps: f.corps.value.trim(), site_id: pat ? null : f.site_id.value || null, cible: pat ? "patrons" : "equipe", expires_at }),
        n ? "Actualité modifiée" : "Actualité publiée");
      closeSheet(); render();
    };
  });
}
function newsActions(list) {
  if (!isBoss()) return {};
  return {
    newsadd: () => newsSheet(null),
    newsedit: (b) => newsSheet(list.find((x) => x.id === b.dataset.id)),
    newsreply: (b) => { const n = list.find((x) => x.id === b.dataset.id); if (n && n.cible === "patrons" && me.role === "patron") composeSheet("un", { user: n.author_id, admin: true, titre: "Re : " + n.titre }); },
    newsdel: (b) => askSure("Supprimer cette actualité ?", "Elle disparaîtra tout de suite de la page d'accueil des personnes concernées.", "Oui, supprimer",
      async () => { await run(() => api.removeNews(b.dataset.id), "Actualité supprimée"); render(); }),
  };
}
async function accueilManager(main) {
  const site = curSite(), d = today();
  const y = ymd(addDays(new Date(), -1));
  const [sh, ts, ab, rq, mySh, tsOld, sw, shY, news] = await Promise.all([api.shifts(site, d, d), api.timesheets(site, d), api.absences(), api.requests(), api.myShifts(y, d),
    api.timesheets(site, ymd(addDays(new Date(), -31)), d), api.swaps().catch(() => []), isBoss() ? api.shifts(site, y, y) : [], api.news().catch(() => [])]);
  const inScope = (x) => !site || x.site_id === site;
  const abP = ab.filter((a) => a.statut === "en_attente" && inScope(a) && a.user_id !== me.id);
  const rqP = rq.filter((r) => r.statut !== "traitee" && inScope(r) && r.user_id !== me.id);
  const tsP = tsOld.filter((t) => !t.valide && t.depart && t.user_id !== me.id);
  const swP = sw.filter((w) => w.statut === "accepte" && inScope(w));
  const offToday = ab.filter((a) => ["acceptee", "signalee"].includes(a.statut) && inScope(a) && d >= a.date_debut && d <= a.date_fin);
  const tsOf = (s) => ts.find((t) => t.user_id === s.user_id && t.site_id === s.site_id);
  sh.sort((a, b) => a.debut.localeCompare(b.debut));
  const tg = me.role === "responsable" || mySh.length ? await punchTarget(mySh, await api.myTimesheets(y, y)) : null;
  const showPunch = tg && (me.role === "responsable" || tg.shifts.length || tg.ts);
  main.innerHTML = `
    <section class="card hero">
      <p>${esc(longDate(d))} · ${site ? esc(sites.find((s) => s.id === site)?.nom) : "Les 3 boutiques"}</p>
      <h1>Bonjour ${esc(me.prenom)}</h1>
      ${isAdmin() ? `<p class="mute">Compte administrateur : tu vois tout ; tes messages ne partent qu'aux patrons.</p>` : `<div class="row"><button class="btn" data-act="general">Message à toute l'équipe</button><button class="btn" data-act="replace">Trouver un remplaçant</button></div>`}
    </section>
    ${isBoss() ? newsBoss(news) : newsCards(news)}
    ${copiOn ? `<a class="btn abra" href="#copilote" style="justify-self:start;font-size:inherit;padding:12px 20px">✨ Copilote autonome ✨</a>` : ""}
    ${isBoss() ? `<a class="btn" href="#stats" style="justify-self:start">📊 Statistiques par site</a>` + ficheSearch() : ""}
    ${pushCard()}
    ${foldBlock("stats", `En service aujourd'hui · ${new Set(sh.map((s) => s.user_id)).size}`, true, `<section class="stats">
      <div class="stat"><b>${new Set(sh.map((s) => s.user_id)).size}</b><span>en service aujourd'hui</span></div>
      <a class="stat" href="#demandes"><b>${abP.length}</b><span>absences à valider</span></a>
      <a class="stat" href="#demandes"><b>${rqP.length}</b><span>demandes ouvertes</span></a>
      <div class="stat"><b>${offToday.length}</b><span>absent·e·s aujourd'hui</span></div>
      <a class="stat" href="#heures" data-act="tojour"><b>${tsP.length}</b><span>feuilles d'heures à valider</span></a>
      <a class="stat" href="#planning"><b>${swP.length}</b><span>échanges de créneaux à valider</span></a>
    </section>`)}
    ${foldBlock("today", `Aujourd'hui`, true, `<section class="list">${isBoss() ? "" : "<h2>Aujourd'hui</h2>"}
      ${sh.map((s) => { const t = tsOf(s);
        const st = t?.depart ? tag(["Parti·e " + hm(t.depart), "ok"]) : t?.arrivee ? tag(["Arrivé·e " + hm(t.arrivee), "info"]) : tag(["Pas encore pointé", "wait"]);
        return `<div class="shift"><span><b>${hm(s.debut)}–${hm(s.fin)}</b> ${esc(pname(s.user_id))}${site ? "" : ` · <span class="mute">${esc(siteName(s.site_id))}</span>`}</span>${st}</div>`; }).join("")
        || `<div class="empty">Personne au planning aujourd'hui.</div>`}
      ${offToday.map((a) => `<div class="shift"><span>${esc(pname(a.user_id))}</span>${tag([ABT[a.type], "no"])}</div>`).join("")}
    </section>`)}
    ${isBoss() ? foldBlock("hier", `Hier · ${esc(shortDate(y))}`, false, `<section class="list">
      ${shY.sort((a, b) => a.debut.localeCompare(b.debut)).map((s) => { const t = tsOld.find((x) => x.user_id === s.user_id && x.site_id === s.site_id && x.work_date === y);
        const st = t?.depart ? tag([`${hm(t.arrivee) || "?"} → ${hm(t.depart)}`, "ok"]) : t?.arrivee ? tag([`Arrivé·e ${hm(t.arrivee)} · départ non pointé`, "wait"]) : tag(["Pas pointé", "no"]);
        return `<div class="shift"><span><b>${hm(s.debut)}–${hm(s.fin)}</b> ${esc(pname(s.user_id))}${site ? "" : ` · <span class="mute">${esc(siteName(s.site_id))}</span>`}</span>${st}</div>`; }).join("")
        || `<div class="empty">Personne au planning hier.</div>`}
      ${ab.filter((a) => ["acceptee", "signalee"].includes(a.statut) && inScope(a) && y >= a.date_debut && y <= a.date_fin).map((a) => `<div class="shift"><span>${esc(pname(a.user_id))}</span>${tag([ABT[a.type], "no"])}</div>`).join("")}
    </section>`) : ""}
    ${showPunch ? punchCard(tg) : ""}
    ${installHint()}`;
  if (isBoss()) bindFicheSearch(main);
  bindFolds(main);
  actions(main, { tojour: () => { state.tsMode = "valider"; goTo("#heures"); },
    general: () => composeSheet("site"), replace: () => composeSheet("libres"), hideinstall: hideInstall, notif: enablePush, ...(showPunch ? punchActions(tg) : {}), ...newsActions(news) });
}

/* ---------------- Fiche analytique (patrons et administrateur seulement) ---------------- */
const staffList = () => { const o = siteOrder(curSite()); return people.filter((p) => ["employe", "responsable"].includes(p.role) && !p.supprime)
  .sort((a, b) => (o.indexOf(a.site_id) + 1 || 99) - (o.indexOf(b.site_id) + 1 || 99) || a.prenom.localeCompare(b.prenom, "fr", { sensitivity: "base" })); };
const staffLabel = (p) => `${p.prenom}${p.nom ? " " + p.nom : ""} · ${siteName(p.site_id)}`;
function ficheSearch() {
  // Rendu seulement pour les patrons et l'administrateur (isBoss) ; la page #fiche vérifie aussi isBoss.
  return `<section class="card"><h2>Rechercher la fiche analytique d'un employé</h2>
    <form id="fs" class="row" autocomplete="off" style="align-items:start">${peopleSelect({ id: "fsu", list: staffList(), first: curSite(), required: true, style: "flex:1;min-width:0" })}
    <button class="btn">Analyser</button></form></section>`;
}
function bindFicheSearch(main) {
  const f = main.querySelector("#fs"); if (!f || !isBoss()) return;
  bindPeopleSearch(f);
  f.onsubmit = (e) => { e.preventDefault(); const id = f.querySelector("#fsu").value; if (id && isBoss()) location.hash = "#fiche/" + id; };
}
const monthLabel = (m) => new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric" }).format(parseYmd(m + "-01")).replace(/^./, (c) => c.toUpperCase());
const fmtEcart = (v) => (v === null ? "—" : v > 0 ? `${Math.round(v)} min de retard` : v < 0 ? `${Math.round(-v)} min d'avance` : "à l'heure");
const fmtMin = (v) => (v === null ? "—" : (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(Math.round(v * 10) / 10).toString().replace(".", ",") + " min");
const fmt1 = (v) => (v === null ? "—" : (Math.round(v * 10) / 10).toString().replace(".", ","));
const pct = (v) => `${Math.round(v)} %`;
async function viewFiche(main) {
  if (!isBoss()) { location.hash = "#accueil"; return; }
  const p = people.find((x) => x.id === state.ficheId);
  if (!p) { main.innerHTML = `<p><a href="#accueil">← Accueil</a></p><div class="empty">Employé introuvable.</div>`; return; }
  const staff = new Set(staffList().map((x) => x.id));
  const w0 = analyse({ uid: p.id, staffIds: staff, shifts: [], sheets: [] }).w;
  const [shifts, sheets] = await Promise.all([api.shifts(null, w0.from, w0.to), api.timesheets(null, w0.from, w0.to)]);
  const a = analyse({ uid: p.id, staffIds: staff, shifts, sheets });
  const b = a.badge;
  // Moyenne de l'équipe des heures travaillées par mois (personnes ayant travaillé ce mois-là).
  const teamMonth = (m) => { const per = [...staff].map((id) => sheets.filter((t) => t.user_id === id && t.depart && t.work_date.startsWith(m)))
    .filter((l) => l.length).map((l) => l.reduce((x, t) => x + workedMinutes(t), 0)); return per.length ? Math.round(per.reduce((x, y) => x + y, 0) / per.length) : null; };
  const row = (label, s, strong) => `<tr${strong ? ' class="tot"' : ""}><td>${strong ? `<b>${label}</b>` : esc(label)}</td><td class="num">${s.jours}</td><td class="num">${dur(s.pres)}</td><td class="num">${dur(s.pause)}</td><td class="num"><b>${dur(s.work)}</b></td><td class="num">${s.plats} / ${s.boissons}</td></tr>`;
  main.innerHTML = `<p><a href="#accueil">← Accueil</a></p>
    <section class="card">
      ${b ? `<div><span class="fbadge" style="background:${b.color};color:${b.ink}">${esc(b.label)}</span></div>` : `<div><span class="fbadge" style="background:var(--soft);color:var(--mute)">Pas encore de badge</span></div>`}
      ${b && a.temporary ? `<p class="mute"><i>Analyse temporaire, en attente de données supplémentaires</i></p>` : ""}
      ${!b ? `<p class="mute">Aucune arrivée pointée sur un créneau prévu ces 3 derniers mois.</p>` : ""}
      <h1>${esc(p.prenom)}${p.nom ? " " + esc(p.nom) : ""}</h1>
      <p class="mute">${esc(ROLE[p.role])} · ${esc(siteName(p.site_id))}${p.actif ? "" : " · compte désactivé"} · fiche perso, du ${esc(numDate(a.w.from))} à aujourd'hui</p>
      <p class="mute" style="font-size:13px">🔒 Visible uniquement par les patrons et l'administrateur. L'employé ne voit ni cette fiche ni son badge.</p>
    </section>

    <section class="list"><h2>Ponctualité · 3 derniers mois</h2>
      <section class="stats">
        <div class="stat"><b>${a.p.days ? pct(a.p.latePct) : "—"}</b><span>journées en retard<br>équipe : ${a.team.days ? pct(a.team.latePct) : "—"}</span></div>
        <div class="stat"><b>${fmtMin(a.p.avg)}</b><span>${a.p.avg !== null && a.p.avg < 0 ? "d'avance" : "de retard"} en moyenne par jour travaillé<br>équipe : ${fmtMin(a.team.avg)}</span></div>
        <div class="stat"><b>${a.p.days}</b><span>journées comparées<br>(${a.p.lateDays} en retard)</span></div>
      </section>
      ${a.p.recurrent ? `<div class="card" style="border-color:#ff7f11"><b>⚠ Jour qui revient : le ${esc(a.p.recurrent.jour)}</b><span>${a.p.recurrent.late} retards sur ${a.p.recurrent.n} ${esc(a.p.recurrent.jour)}s travaillés.</span></div>`
        : a.p.lateDays ? `<p class="mute">Pas de jour de la semaine qui revient pour les retards.</p>` : ""}
      ${a.team.recurrent ? `<p class="mute">Équipe : les retards reviennent surtout le ${esc(a.team.recurrent.jour)}.</p>` : ""}
      <p class="mute" style="font-size:13px">Retard = arrivée pointée après le début du premier créneau prévu de la journée. Moyenne de l'équipe = tous les employés et responsables.</p>
    </section>

    <section class="list"><h2>Repas · par rapport au temps de travail</h2>
      <section class="stats">
        <div class="stat"><b>${fmt1(a.meals.platsPer10h)}</b><span>plats pour 10 h de travail<br>équipe : ${fmt1(a.teamMeals.platsPer10h)}</span></div>
        <div class="stat"><b>${fmt1(a.meals.boissonsPer10h)}</b><span>boissons pour 10 h de travail<br>équipe : ${fmt1(a.teamMeals.boissonsPer10h)}</span></div>
        <div class="stat"><b>${a.meals.plats} / ${a.meals.boissons}</b><span>plats / boissons sur 3 mois<br>pour ${dur(a.meals.work)} de travail</span></div>
      </section>
    </section>

    <section class="list"><h2>Heures par mois</h2>
      ${a.hours.slice().reverse().map((h) => { const sitesOf = Object.keys(h.bySite).sort(); const tm = teamMonth(h.month);
        return `<article class="card"><h3>${esc(monthLabel(h.month))}</h3>
        ${sitesOf.length ? `<div style="overflow-x:auto"><table class="stack"><thead><tr><th>Boutique</th><th>Jours</th><th>Sur place</th><th>Pause</th><th>Travail effectif</th><th>Plats / boissons</th></tr></thead><tbody>
          ${sitesOf.map((sid) => row(siteName(sid), h.bySite[sid])).join("")}
          ${row("Total 3 boutiques", h.total, true)}</tbody></table></div>
          <p class="mute">Moyenne de l'équipe ce mois-ci : ${tm === null ? "—" : dur(tm)} de travail effectif par personne.</p>` : `<p class="mute">Aucune journée terminée ce mois-ci.</p>`}</article>`; }).join("")}
    </section>

    <section class="list"><h2>Planning et arrivées · 3 derniers mois</h2>
      ${a.w.months.slice().reverse().map((m) => { const sh = shifts.filter((s) => s.user_id === p.id && s.work_date.startsWith(m)).sort((x, y) => x.work_date.localeCompare(y.work_date) || x.debut.localeCompare(y.debut));
        const ar = new Map(a.rows.map((r) => [r.date + "|" + r.site_id + "|" + r.debut, r]));
        return `<article class="card"><h3>${esc(monthLabel(m))} · ${sh.length} créneau(x)</h3>${sh.length ? `<div style="overflow-x:auto"><table class="stack"><thead><tr><th>Date</th><th>Boutique</th><th>Prévu</th><th>Arrivée</th><th>Écart</th></tr></thead><tbody>
          ${sh.map((s) => { const r = ar.get(s.work_date + "|" + s.site_id + "|" + hm(s.debut)); const fut = s.work_date > a.w.today;
            return `<tr><td>${esc(shortDate(s.work_date))}</td><td>${esc(siteName(s.site_id))}</td><td>${hm(s.debut)}–${hm(s.fin)}</td><td>${r?.arrivee || (fut ? "à venir" : "—")}</td>
            <td>${r && r.ecart !== null ? `<span style="color:${r.ecart > 0 ? "#E53935" : "#008000"};font-weight:700">${esc(fmtEcart(r.ecart))}</span>` : ""}</td></tr>`; }).join("")}
          </tbody></table></div>` : `<p class="mute">Aucun créneau.</p>`}</article>`; }).join("")}
    </section>`;
}

/* ---------------- Chiffre d'affaires (patrons et administrateur seulement, chiffres lus en direct dans la base) ---------------- */
let caLive = false;
async function viewCA(main) {
  const own = me.role === "responsable" ? me.site_id : null;
  if (!isBoss() && !own) { location.hash = "#accueil"; return; }
  // Un autre patron enregistre un chiffre : la page se met à jour pour tout le monde (sauf pendant une saisie).
  if (!caLive && api.onCa) { caLive = true; api.onCa((r) => {
    if (view !== "ca") return;
    const f = document.querySelector("#caf"), a = document.activeElement;
    if (f && a && f.contains(a) && a.tagName === "INPUT" && a.value) { toast(`Nouveau chiffre enregistré pour ${siteName(r?.site_id)}`); return; }
    render();
  }); }
  await caPage(main, { api, me, sites, siteName, siteFilter: own || siteFilter, own, state, toast, actions, rerender: () => { if (view === "ca") render(); } });
}

/* ---------------- Statistiques par site (patrons et administrateur seulement) ---------------- */
const durM = (v) => (v === null ? "—" : `${v < 0 ? "−" : ""}${dur(Math.round(Math.abs(v)))}`);
async function viewStats(main) {
  if (!isBoss()) { location.hash = "#accueil"; return; }
  // Boutique choisie avec les boutons habituels du haut (Toutes/Lille/Lens/Roubaix), demande Rahim.
  const site = siteFilter ? sites.find((x) => x.id === siteFilter) : null;
  const w = siteStats({ sites: [], userIds: new Set(), shifts: [], sheets: [] }).w;
  const [shifts, sheets] = await Promise.all([api.shifts(null, w.from, w.to), api.timesheets(null, w.from, w.to)]);
  const ids = new Set(people.filter((p) => p.role !== "admin").map((p) => p.id));
  for (const x of [...shifts, ...sheets]) if (!people.some((p) => p.id === x.user_id && p.role === "admin")) ids.add(x.user_id);
  const st = siteStats({ sites, userIds: ids, shifts, sheets });
  const order = ["lille", "roubaix", "lens"].filter((id) => sites.some((x) => x.id === id));
  const avgClean = (id) => (st.res[id].clean.avg === null ? "—" : dur(Math.round(Math.max(0, st.res[id].clean.avg))));
  if (!site) {
    // « Toutes » : un résumé par boutique ; le détail s'ouvre avec les boutons du haut.
    main.innerHTML = `<p><a href="#accueil">← Accueil</a></p>
    <h1>Statistiques par site</h1>
    <p class="mute">Toutes les boutiques · du ${esc(numDate(st.w.from))} à aujourd'hui. Choisis une boutique en haut de l'écran pour voir le détail.</p>
    ${order.map((id) => { const r = st.res[id], b = r.badge, cb = r.cleanBadge; return `<section class="card">
      <div class="row between" style="align-items:center;flex-wrap:wrap;gap:10px"><h2 style="margin:0">${esc(siteName(id))}</h2>
        ${b ? `<span class="fbadge" style="background:${b.color};color:${b.ink}">${esc(b.label)}</span>` : `<span class="fbadge" style="background:var(--soft);color:var(--mute)">Pas encore de badge</span>`}</div>
      <section class="stats">
        <div class="stat"><b>${fmtMin(r.p.avg)}</b><span>${r.p.avg !== null && r.p.avg < 0 ? "d'avance" : "de retard"} moyen par journée</span></div>
        <div class="stat"><b>${r.p.days ? pct(r.p.latePct) : "—"}</b><span>journées en retard (${r.p.lateDays} sur ${r.p.days})</span></div>
        <div class="stat"><b>${avgClean(id)}</b><span>de ménage après la fermeture${cb ? " · " + esc(cb.label) : ""}</span></div>
      </section></section>`; }).join("")}
    <p class="mute" style="font-size:13px">🔒 Visible uniquement par les patrons et l'administrateur.</p>`;
    return;
  }
  const r = st.res[site.id], b = r.badge, cb = r.cleanBadge, h = horairesOf(site);
  main.innerHTML = `<p><a href="#accueil">← Accueil</a></p>
    <h1>Statistiques par site</h1>
    <section class="card" style="text-align:center;justify-items:center">
      <p class="mute">${esc(site.nom)} · du ${esc(numDate(st.w.from))} à aujourd'hui</p>
      ${b ? `<span class="fbadge big" style="background:${b.color};color:${b.ink}">${esc(b.label)}</span>` : `<span class="fbadge big" style="background:var(--soft);color:var(--mute)">Pas encore de badge</span>`}
      ${b && r.temporary ? `<p class="mute"><i>Analyse provisoire, en attente de données supplémentaires</i></p>` : ""}
      <p class="mute" style="font-size:13px">🔒 Visible uniquement par les patrons et l'administrateur.</p>
    </section>
    <section class="list"><h2>Retards de l'équipe · 3 derniers mois</h2>
      <section class="stats">
        <div class="stat"><b>${fmtMin(r.p.avg)}</b><span>${r.p.avg !== null && r.p.avg < 0 ? "d'avance" : "de retard"} moyen par journée travaillée</span></div>
        <div class="stat"><b>${r.p.days ? pct(r.p.latePct) : "—"}</b><span>journées en retard (${r.p.lateDays} sur ${r.p.days})</span></div>
        ${order.filter((id) => id !== site.id).map((id) => `<div class="stat"><b>${fmtMin(st.res[id].p.avg)}</b><span>${esc(siteName(id))}</span></div>`).join("")}
      </section>
      ${r.p.recurrent ? `<p><b>⚠ Les retards reviennent surtout le ${esc(r.p.recurrent.jour)}</b> (${r.p.recurrent.late} sur ${r.p.recurrent.n}).</p>` : ""}
    </section>
    <section class="list"><h2>Temps de ménage après la fermeture</h2>
      <section class="card">
        <div class="row between" style="align-items:center;flex-wrap:wrap;gap:10px"><div><b style="font-family:'Baloo 2';font-size:34px">${r.clean.avg === null ? "—" : dur(Math.round(Math.max(0, r.clean.avg)))}</b><br><span class="mute">en moyenne, sur ${r.clean.rows.length} départ(s) de fermeture · ${r.clean.closings} soirée(s)</span></div>
        ${cb ? `<span class="fbadge" style="background:${cb.color};color:${cb.ink}">${esc(cb.label)}</span>` : ""}</div>
        <p class="mute">Moyenne des 3 boutiques : ${st.ref === null ? "—" : dur(Math.round(Math.max(0, st.ref)))} · « dans la moyenne » = à ${CLEAN_TOLERANCE} minutes près.
          ${order.map((id) => `${esc(siteName(id))} : ${st.res[id].clean.avg === null ? "—" : dur(Math.round(Math.max(0, st.res[id].clean.avg)))}`).join(" · ")}</p>
        ${r.clean.rows.length < 10 ? `<p class="mute"><i>Provisoire : encore peu de fermetures pointées.</i></p>` : ""}
        <p class="mute" style="font-size:13px">Fermeture = créneau prévu qui finit à l'heure de fermeture du jour. Temps de ménage = départ pointé − heure de fermeture.</p>
      </section>
      ${r.clean.rows.length ? `<details><summary>Dernières fermetures</summary><div style="overflow-x:auto"><table class="stack"><thead><tr><th>Date</th><th>Personne</th><th>Fermeture</th><th>Départ</th><th>Ménage</th></tr></thead><tbody>
        ${r.clean.rows.slice(0, 40).map((x) => `<tr><td>${esc(shortDate(x.date))}</td><td>${esc(pname(x.user_id))}</td><td>${x.close}</td><td>${x.depart}</td><td>${durM(x.minutes)}</td></tr>`).join("")}</tbody></table></div></details>` : ""}
    </section>
    <section class="list"><h2>Horaires de ${esc(siteName(site.id))}</h2>
      <section class="card"><p>Ouverture ${esc(h.ouverture || "14:30")} · fermeture :</p>
        <p class="mute">${[1, 2, 3, 4, 5, 6, 0].map((d) => `${JOURS[d]} ${esc(h.fermeture[d] || "—")}`).join(" · ")}</p>
        <button class="btn ghost small" data-act="hor" style="justify-self:start">Modifier les horaires</button></section>
    </section>`;
  actions(main, { hor: () => horairesSheet(site) });
}
function horairesSheet(site) {
  const h = horairesOf(site);
  openSheet(`<div class="row between"><h2>Horaires · ${esc(siteName(site.id))}</h2><button class="btn ghost small" data-close>Fermer</button></div>
    <form id="hf" class="list"><label class="f">Ouverture<input type="time" name="ouverture" value="${esc(h.ouverture || "14:30")}"></label>
    <p class="mute">Heure de fermeture de chaque soir (00:00 = minuit, 01:00 = 1 h du matin la nuit suivante).</p>
    ${[1, 2, 3, 4, 5, 6, 0].map((d) => `<label class="f">${JOURS[d].replace(/^./, (c) => c.toUpperCase())}<input type="time" name="f${d}" value="${esc(h.fermeture[d] || "")}"></label>`).join("")}
    <button class="btn">Enregistrer</button></form>`, (p) => {
    p.querySelector("#hf").onsubmit = async (e) => {
      e.preventDefault(); const d = formData(e.target);
      const horaires = { ouverture: d.ouverture || "14:30", fermeture: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((i) => [i, d["f" + i] || ""])) };
      await run(() => api.updateSite(site.id, { horaires }), "Horaires enregistrés"); sites = await api.sites(); closeSheet(); render();
    };
  });
}

/* ---------------- Heures ---------------- */
const meals = (t) => `Plat : ${t?.plats || 0} / Boissons : ${t?.boissons || 0}`;
function tsForm(ts, who) {
  const t = ts || { arrivee: "", depart: "", pauses: [], coupures: [], plats: 0, boissons: 0, note: "" };
  const lock = t.valide && !isMgr();
  const dis = lock ? "disabled" : "";
  const step = (name, label) => `<label class="f">${label}<span class="timefield">
    ${lock ? "" : `<button type="button" class="btn ghost small" data-step="${name}" data-n="-1" aria-label="Moins">−</button>`}
    <input type="number" name="${name}" min="0" max="20" inputmode="numeric" value="${t[name] || 0}" ${dis} style="text-align:center">
    ${lock ? "" : `<button type="button" class="btn ghost small" data-step="${name}" data-n="1" aria-label="Plus">+</button>`}</span></label>`;
  return `<form id="tsf" class="list">
    ${t.valide ? `<p>${tag(["Validée", "ok"])} ${lock ? '<span class="mute">Pour corriger, demande à ton responsable.</span>' : ""}</p>` : ""}
    <div class="grid2">
      <label class="f">Arrivée (début du 1er service)<span class="timefield"><input type="time" name="arrivee" value="${hm(t.arrivee)}" ${dis}><button type="button" class="btn ghost small" data-now="arrivee" ${dis}>Maintenant</button></span></label>
      <label class="f">Départ (fin du dernier service)<span class="timefield"><input type="time" name="depart" value="${hm(t.depart)}" ${dis}><button type="button" class="btn ghost small" data-now="depart" ${dis}>Maintenant</button></span></label>
    </div>
    <div class="f"><b>Pauses</b><div id="pauses" class="list">${(t.pauses || []).map((p, i) => pauseRow(p, i, dis)).join("")}</div>
      ${lock ? "" : `<button type="button" class="chip add" data-addpause>+ Ajouter une pause</button>`}</div>
    <div class="f"><b>Coupure entre deux services</b><span class="mute" style="display:block;font-weight:400">Ex. fini à 16h, revenu à 20h : ce temps ne compte ni en travail ni en pause.</span>
      <div id="coupures" class="list">${(t.coupures || []).map((p) => pauseRow(p, 0, dis, "coupure")).join("")}</div>
      ${lock ? "" : `<button type="button" class="chip add" data-addcoupure>+ Ajouter une coupure</button>`}</div>
    <div class="f"><b>Repas consommé</b><div class="grid2">${step("plats", "Plats")}${step("boissons", "Boissons")}</div></div>
    <label class="f">Remarque<textarea name="note" ${dis} placeholder="Facultatif">${esc(t.note)}</textarea></label>
    <p id="total">${totalsLine(t)}</p>
    ${lock ? "" : `<button class="btn">Enregistrer${who ? " pour " + esc(who) : ""}</button>`}
  </form>`;
}
const totalsLine = (t) => `Sur place : <b>${dur(presenceMinutes(t))}</b> · Travail : <b>${dur(workedMinutes(t))}</b> · Pause : <b>${dur(pauseMinutes(t.pauses))}</b>`;
const pauseRow = (p, i, dis = "", kind = "pause") => `<div class="timefield" data-${kind}><input type="time" aria-label="Début" value="${hm(p.debut)}" ${dis}><input type="time" aria-label="Fin" value="${hm(p.fin)}" ${dis}>${dis ? "" : `<button type="button" class="btn ghost small" data-delrow aria-label="Supprimer">✕</button>`}</div>`;

const rowsOf = (f, kind) => [...f.querySelectorAll(`[data-${kind}]`)].map((r) => { const [a, b] = r.querySelectorAll("input"); return { debut: a.value, fin: b.value }; }).filter((p) => p.debut);
function readTsForm(f) {
  const d = formData(f);
  return {
    arrivee: d.arrivee || null, depart: d.depart || null, note: d.note || "",
    plats: Math.max(0, parseInt(d.plats, 10) || 0), boissons: Math.max(0, parseInt(d.boissons, 10) || 0),
    pauses: rowsOf(f, "pause"), coupures: rowsOf(f, "coupure"),
  };
}
function bindTsForm(root, base, after) {
  const f = root.querySelector("#tsf");
  if (!f) return;
  const total = () => { f.querySelector("#total").innerHTML = totalsLine(readTsForm(f)); };
  f.addEventListener("input", total);
  // Arrivée et départ toujours arrondis à 5 minutes près (demande de Rahim) ; le serveur arrondit aussi.
  for (const n of ["arrivee", "depart"]) f.elements[n]?.addEventListener("change", (e) => { const v = e.target.value; if (/^\d\d:\d\d/.test(v)) { const m = Math.round((+v.slice(0, 2) * 60 + +v.slice(3, 5)) / 5) * 5 % 1440; e.target.value = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; total(); } });
  f.addEventListener("click", (e) => {
    const t = e.target;
    if (t.dataset.now) { f.elements[t.dataset.now].value = nowHM5(); total(); }
    else if (t.dataset.step) { const i = f.elements[t.dataset.step]; i.value = Math.max(0, (parseInt(i.value, 10) || 0) + +t.dataset.n); }
    else if (t.hasAttribute("data-addpause")) { f.querySelector("#pauses").insertAdjacentHTML("beforeend", pauseRow({ debut: nowHM(), fin: "" })); total(); }
    else if (t.hasAttribute("data-addcoupure")) { f.querySelector("#coupures").insertAdjacentHTML("beforeend", pauseRow({ debut: "", fin: "" }, 0, "", "coupure")); total(); }
    else if (t.hasAttribute("data-delrow")) { t.closest(".timefield").remove(); total(); }
  });
  f.onsubmit = async (e) => {
    e.preventDefault();
    await run(() => api.saveTimesheet({ ...base, ...readTsForm(f) }), "Feuille enregistrée");
    after?.();
  };
}

// Totaux d'une liste de feuilles (pour le mois).
const sumTs = (list) => list.reduce((r, t) => ({ jours: r.jours + 1, pres: r.pres + presenceMinutes(t), trav: r.trav + workedMinutes(t),
  pause: r.pause + pauseMinutes(t.pauses), plats: r.plats + (t.plats || 0), boissons: r.boissons + (t.boissons || 0), val: r.val + (t.valide ? 1 : 0) }),
  { jours: 0, pres: 0, trav: 0, pause: 0, plats: 0, boissons: 0, val: 0 });

// Congés, absences et arrêts maladie dans les PDF (demande de Noufel via le Copilote #10).
// Jours comptés = jours du calendrier de l'absence compris dans la période [from, to].
const absDays = (a, from, to) => { const d1 = a.date_debut > from ? a.date_debut : from, d2 = a.date_fin < to ? a.date_fin : to;
  return d1 > d2 ? 0 : Math.round((parseYmd(d2) - parseYmd(d1)) / 864e5) + 1; };
const absTotals = (list, from, to) => list.reduce((r, a) => (r[a.type] = (r[a.type] || 0) + absDays(a, from, to), r), {});
const ABS_HEAD = ["Type", "Du", "Au", "Jours", "Statut", "Motif"];
const absRow = (a, from, to) => [ABT[a.type] || a.type, shortDate(a.date_debut), shortDate(a.date_fin), absDays(a, from, to), a.type === "maladie" ? "Transmis" : "Acceptée", a.motif || ""];

// Export PDF (jsPDF chargé seulement au moment de l'export).
const loadScript = (src) => new Promise((ok, ko) => { if (document.querySelector(`script[src="${src}"]`)) return ok(); const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = ko; document.head.appendChild(s); });
async function exportPdf(title, sections, filename) {
  toast("Préparation du PDF…");
  await loadScript("js/vendor/jspdf.umd.min.js"); // jsPDF 2.5.1 (MIT), copié dans le dépôt
  await loadScript("js/vendor/jspdf.plugin.autotable.min.js"); // jspdf-autotable 3.8.2 (MIT)
  const doc = new window.jspdf.jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const clean = (v) => String(v).replace(/[–—]/g, "-").replace(/→/g, "->");
  doc.setFontSize(16); doc.text(clean(title), 14, 16);
  doc.setFontSize(9); doc.setTextColor(120); doc.text(`Édité le ${new Date().toLocaleString("fr-FR")}`, 14, 22); doc.setTextColor(0);
  let y = 28;
  for (const sec of sections) {
    if (y > 170) { doc.addPage(); y = 16; }
    doc.setFontSize(12); doc.text(clean(sec.name), 14, y);
    doc.autoTable({ startY: y + 3, head: [sec.head.map(clean)], body: sec.rows.map((r) => r.map(clean)), foot: sec.foot ? [sec.foot.map(clean)] : undefined,
      styles: { fontSize: 9, cellPadding: 1.8 }, headStyles: { fillColor: [226, 51, 107] }, footStyles: { fillColor: [255, 243, 246], textColor: 20, fontStyle: "bold" }, margin: { left: 14, right: 14 } });
    y = doc.lastAutoTable.finalY + 10;
  }
  doc.save(filename);
}

async function viewHeures(main) {
  const mode = isMgr() ? state.tsMode : "moi";
  const seg = isMgr() ? `<div class="seg">${[["jour", "Feuille du jour"], ["mois", "Mensuel"], ["moi", "Ma feuille"]]
    .map(([k, l]) => `<button data-act="mode" data-k="${k}" aria-pressed="${mode === k}">${l}</button>`).join("")}</div>` : "";
  const nav = { mode: (b) => { state.tsMode = b.dataset.k; render(); } };
  if (mode === "jour") return heuresEquipe(main, seg, nav);
  if (mode === "mois") return heuresMois(main, seg, nav);
  if (mode === "valider") return heuresAValider(main, seg, nav);

  // Saisie après coup : depuis le 1er du mois (et le mois précédent pendant les 7 premiers jours, pour les fermetures après minuit).
  // Les heures dans l'appli commencent le 1er décembre 2026 (choix de Rahim) : rien avant.
  const minDay = [ymd(new Date(new Date().getFullYear(), new Date().getMonth() - (new Date().getDate() <= 7 ? 1 : 0), 1)), "2026-12-01"].sort()[1];
  if (state.tsDate < minDay) state.tsDate = minDay;
  const d = state.tsDate;
  const from = [ymd(addDays(new Date(), -27)), minDay].sort()[0];
  const [daySh, pastSh] = await Promise.all([api.myShifts(d, d), api.myShifts(minDay, ymd(addDays(new Date(), -1)))]);
  const choices = [...new Set([me.site_id, ...daySh.map((s) => s.site_id)].filter(Boolean))];
  const site = choices.includes(state.tsSite) ? state.tsSite : (daySh.length ? punchSite(daySh) : me.site_id);
  const [ts, hist] = await Promise.all([api.myTimesheet(d, site), api.myTimesheets(from, today())]);
  hist.sort((a, b) => b.work_date.localeCompare(a.work_date));
  // Journées prévues au planning mais sans feuille : à compléter.
  const missing = [...new Map(pastSh.filter((s) => !hist.some((t) => t.work_date === s.work_date && t.site_id === s.site_id))
    .sort((a, b) => a.work_date.localeCompare(b.work_date) || a.debut.localeCompare(b.debut)).map((s) => [s.work_date + s.site_id, s])).values()];
  const weekStart = ymd(mondayOf(new Date()));
  const week = hist.filter((t) => t.work_date >= weekStart).reduce((s, t) => s + workedMinutes(t), 0);
  main.innerHTML = `${seg}<h1>Ma feuille d'heures</h1>
    <section class="card"><div class="grid2"><label class="f">Jour<input type="date" id="tsd" value="${d}" min="${minDay}" max="${today()}"></label>
      ${choices.length > 1 ? `<label class="f">Boutique<select id="tss">${choices.map((c) => `<option value="${c}" ${c === site ? "selected" : ""}>${esc(siteName(c))}</option>`).join("")}</select></label>`
        : `<p class="f">Boutique<b>${esc(siteName(site))}</b></p>`}</div>
      ${d < today() ? `<p class="mute">Journée passée : remplis ton arrivée, ton départ et tes pauses, puis enregistre. Ton responsable la validera.</p>` : ""}
      ${tsForm(ts)}</section>
    ${missing.length ? `<section class="list"><h2>Journées à compléter</h2><p class="mute">Tu étais au planning ces jours-là, mais ta feuille n'est pas remplie. Touche un jour pour la compléter.</p>
      <div class="row" style="flex-wrap:wrap">${missing.map((s) => `<button class="btn ghost small" data-act="pick" data-d="${s.work_date}" data-s="${s.site_id}">${esc(shortDate(s.work_date))} · ${hm(s.debut)}–${hm(s.fin)}${s.site_id !== me.site_id ? " · " + esc(siteName(s.site_id)) : ""}</button>`).join("")}</div></section>` : ""}
    <p class="mute">Une journée oubliée qui n'est pas dans le planning ? Choisis sa date en haut (depuis le ${esc(numDate(minDay))}).</p>
    <section class="list"><div class="row between"><h2>Mes journées</h2><span class="mute">Cette semaine : <b>${dur(week)}</b></span></div>
      ${hist.length ? `<table class="data stack"><thead><tr><th>Jour</th><th>Boutique</th><th>Arrivée</th><th>Départ</th><th class="num">Sur place</th><th class="num">Travail</th><th class="num">Pause</th><th>Repas</th><th>Statut</th></tr></thead><tbody>
      ${hist.map((t) => `<tr><td><a href="#heures" data-act="pick" data-d="${t.work_date}" data-s="${t.site_id}">${esc(shortDate(t.work_date))}</a></td><td>${esc(siteName(t.site_id))}</td><td>${services(t).map((x) => x[0]).join("<br>")}</td><td>${services(t).map((x) => x[1]).join("<br>")}</td>
        <td class="num">${dur(presenceMinutes(t))}</td><td class="num"><b>${dur(workedMinutes(t))}</b></td><td class="num">${dur(pauseMinutes(t.pauses))}</td><td>${meals(t)}</td>
        <td>${t.valide ? tag(["Validée", "ok"]) : tag(["À valider", "wait"])}</td></tr>`).join("")}
      </tbody></table>` : `<div class="empty">Aucune feuille remplie pour l'instant.</div>`}</section>`;
  main.querySelector("#tsd").onchange = (e) => { state.tsDate = e.target.value || today(); render(); };
  main.querySelector("#tss")?.addEventListener("change", (e) => { state.tsSite = e.target.value; render(); });
  bindTsForm(main, { user_id: me.id, site_id: site, work_date: d }, render);
  actions(main, { ...nav, pick: (b) => { state.tsDate = b.dataset.d; state.tsSite = b.dataset.s; render(); scrollTo(0, 0); } });
}

// Toutes les feuilles terminées à valider (31 derniers jours), demande de Noufel via le Copilote (#5).
async function heuresAValider(main, seg, nav) {
  const site = curSite(), d = today();
  const all = await api.timesheets(site, ymd(addDays(new Date(), -31)), d);
  const P = all.filter((t) => !t.valide && t.depart && t.user_id !== me.id)
    .sort((a, b) => a.work_date.localeCompare(b.work_date) || pname(a.user_id).localeCompare(pname(b.user_id), "fr"));
  const days = [...new Set(P.map((t) => t.work_date))];
  main.innerHTML = `${seg}<div class="row between"><h1>Feuilles à valider · ${P.length}</h1>
      ${P.length ? `<button class="btn mint" data-act="valall">Valider les ${P.length} feuilles</button>` : ""}</div>
    ${days.length ? days.map((day) => { const rows = P.filter((t) => t.work_date === day);
      return `<section class="list"><h2>${esc(longDate(day))}</h2><table class="data stack"><thead><tr><th>Employé</th><th>Boutique</th><th>Arrivée</th><th>Départ</th><th class="num">Travail</th><th class="num">Pause</th><th>Repas</th><th></th></tr></thead><tbody>
      ${rows.map((t) => `<tr><td><b>${esc(pname(t.user_id))}</b></td><td>${esc(siteName(t.site_id))}</td><td>${services(t).map((x) => x[0]).join("<br>")}</td><td>${services(t).map((x) => x[1] || "…").join("<br>")}</td>
        <td class="num"><b>${dur(workedMinutes(t))}</b></td><td class="num">${dur(pauseMinutes(t.pauses))}</td><td>${meals(t)}${t.note ? `<br><span class="mute">${esc(t.note)}</span>` : ""}</td>
        <td><div class="row"><button class="btn mint small" data-act="val" data-id="${t.id}">Valider</button><button class="btn ghost small" data-act="voir" data-d="${day}">Voir la journée</button></div></td></tr>`).join("")}
      </tbody></table></section>`; }).join("") : `<div class="empty">Aucune feuille à valider. Tout est à jour.</div>`}`;
  actions(main, { ...nav,
    val: async (b) => { await run(() => api.validateTimesheet(b.dataset.id, true), "Validée"); render(); },
    valall: async () => { await run(async () => { for (const t of P) await api.validateTimesheet(t.id, true); }, "Feuilles validées : les employés ne peuvent plus les modifier"); render(); },
    voir: (b) => { state.tsMode = "jour"; state.tsDate = b.dataset.d; render(); scrollTo(0, 0); } });
}

// Feuille quotidienne : une par boutique. Noufel voit les 3, un responsable seulement la sienne.
async function heuresEquipe(main, seg, nav) {
  const site = curSite(), d = state.tsDate;
  const [ts, sh] = await Promise.all([api.timesheets(site, d), api.shifts(site, d, d)]);
  const list = site ? [site] : sites.map((s) => s.id);
  const sheetFor = (sid) => {
    const T = ts.filter((t) => t.site_id === sid), S = sh.filter((s) => s.site_id === sid);
    return [...new Set([...T.map((t) => t.user_id), ...S.map((s) => s.user_id)])].map((id) => ({
      id, t: T.find((x) => x.user_id === id), all: S.filter((x) => x.user_id === id).sort((a, b) => a.debut.localeCompare(b.debut)),
    })).sort((a, b) => (a.all[0]?.debut || a.t?.arrivee || "99").localeCompare(b.all[0]?.debut || b.t?.arrivee || "99"));
  };
  main.innerHTML = `${seg}<div class="row between"><h1>Feuille du ${esc(numDate(d))}</h1>
      <div class="row"><button class="btn ghost small" data-act="prev" aria-label="Jour précédent">←</button><input type="date" id="tsd" value="${d}" style="width:auto"><button class="btn ghost small" data-act="next" aria-label="Jour suivant">→</button></div></div>
    ${isBoss() ? (() => { const ids = [...new Set(list.flatMap((sid) => sheetFor(sid).map((r) => r.id)))]; return ids.length
      ? `<section class="card"><h2>Retrouver un employé ce jour-là</h2><div class="row" style="align-items:start">${peopleSelect({ id: "dayu", list: ids.map(person).filter(Boolean), first: site, selected: state.dayUser && ids.includes(state.dayUser) ? state.dayUser : "", style: "flex:1;min-width:0" })}
        ${state.dayUser && ids.includes(state.dayUser) ? `<button class="btn ghost" data-act="dayall">Tout afficher</button>` : ""}</div></section>` : ""; })() : ""}
    <div class="row"><button class="btn" data-act="pdf">Exporter en PDF</button>${isBoss() ? `<button class="btn ghost" data-act="fillfor">+ Remplir pour un employé</button>` : ""}${ts.some((t) => !t.valide && t.depart) ? `<button class="btn mint" data-act="valall">Valider toutes les feuilles terminées</button>` : ""}</div>
    ${list.map((sid) => { const only = isBoss() && state.dayUser && list.some((x) => sheetFor(x).some((r) => r.id === state.dayUser)) ? state.dayUser : null;
      const rows = only ? sheetFor(sid).filter((r) => r.id === only) : sheetFor(sid), tot = sumTs(rows.filter((r) => r.t).map((r) => r.t));
      if (only && !rows.length) return "";
      return `<section class="list"><div class="row between"><h2>${esc(sites.find((s) => s.id === sid)?.nom || siteName(sid))}</h2><span class="mute">${rows.length} personne(s) · travail ${dur(tot.trav)}</span></div>
      ${rows.length ? `<table class="data stack"><thead><tr><th>Employé</th><th>Prévu</th><th>Arrivée</th><th>Départ</th><th class="num">Sur place</th><th class="num">Travail</th><th class="num">Pause</th><th>Repas consommé</th><th></th></tr></thead><tbody>
      ${rows.map(({ id, t, all }) => `<tr><td>${isBoss() ? `<button class="linkbtn" data-act="pmenu" data-u="${id}"><b>${esc(pname(id))}</b> ▾</button>` : `<b>${esc(pname(id))}</b>`}</td>
        <td>${all.length ? all.map((x) => `${hm(x.debut)}–${hm(x.fin)}`).join("<br>") : "—"}</td>
        <td>${t ? services(t).map((x) => x[0]).join("<br>") || "—" : tag(["Non remplie", "wait"])}</td><td>${t ? services(t).map((x) => x[1] || "…").join("<br>") || "—" : ""}</td>
        <td class="num">${t ? dur(presenceMinutes(t)) : ""}</td><td class="num"><b>${t ? dur(workedMinutes(t)) : ""}</b></td><td class="num">${t ? dur(pauseMinutes(t.pauses)) : ""}</td>
        <td>${t ? meals(t) : ""}${t?.note ? `<br><span class="mute">${esc(t.note)}</span>` : ""}</td>
        <td><div class="row">${t ? (t.valide ? `<button class="btn ghost small" data-act="unval" data-id="${t.id}">Annuler validation</button>` : t.depart ? `<button class="btn mint small" data-act="val" data-id="${t.id}">Valider</button>` : `<span class="mute">Départ non pointé</span>`) : ""}
          <button class="btn ghost small" data-act="edit" data-u="${id}" data-s="${sid}">${t ? "Corriger" : "Remplir"}</button>
          ${(!t || !t.depart) && !isAdmin() && id !== me.id && (d < today() || (d === today() && all.some((x) => hm(x.debut) <= nowHM()))) ? `<button class="btn small" data-act="rappel" data-u="${id}" data-s="${sid}" data-k="${t ? "depart" : "tout"}">🔔 Rappel</button>` : ""}
          ${t && isBoss() ? `<button class="btn danger small" data-act="rmts" data-id="${t.id}" data-n="${esc(pname(id))}">Supprimer</button>` : ""}</div></td></tr>`).join("")}
      </tbody></table>` : `<div class="empty">Personne au planning et aucune feuille ce jour-là.</div>`}</section>`; }).join("")}`;
  main.querySelector("#tsd").onchange = (e) => { state.tsDate = e.target.value || today(); render(); };
  const du = main.querySelector("#dayu");
  if (du) { bindPeopleSearch(main); du.addEventListener("pick", () => { if (du.value && du.value !== state.dayUser) { state.dayUser = du.value; render(); } }); }
  const shift = (n) => { state.tsDate = ymd(addDays(parseYmd(d), n)); render(); };
  actions(main, {
    ...nav, prev: () => shift(-1), next: () => shift(1),
    // Rappel de pointage oublié (demande de Noufel via le Copilote #8) : message individuel + notification à la personne.
    rappel: async (b) => { const quoi = b.dataset.k === "depart" ? "ton départ" : "ton arrivée et ton départ";
      await run(() => api.sendMessage({ cible: "un", user: b.dataset.u, titre: `Rappel : pointage oublié le ${shortDate(d)}`,
        corps: `Bonjour ${pname(b.dataset.u)}, tu as oublié de pointer ${quoi} le ${longDate(d)} à ${siteName(b.dataset.s)}. Va dans Heures, choisis ce jour-là et remplis ta feuille. Merci !` }),
        `Rappel envoyé à ${pname(b.dataset.u)}`).catch(() => {}); b.disabled = true; b.textContent = "Rappel envoyé ✓"; },
    val: async (b) => { await run(() => api.validateTimesheet(b.dataset.id, true), "Validée"); render(); },
    unval: async (b) => { await run(() => api.validateTimesheet(b.dataset.id, false)); render(); },
    valall: async () => { for (const t of ts.filter((x) => !x.valide && x.depart)) await api.validateTimesheet(t.id, true); toast("Feuilles validées : les employés ne peuvent plus les modifier"); render(); },
    pdf: async () => { const off = (await api.absencesRange(d, d).catch(() => [])).filter((a) => list.includes(a.site_id));
      return exportPdf(`Feuille d'heures du ${numDate(d)}`, [...list.map((sid) => ({
      name: sites.find((s) => s.id === sid)?.nom || siteName(sid),
      head: ["Employé", "Prévu", "Arrivée", "Départ", "Sur place", "Travail", "Pause", "Plats", "Boissons", "Validée"],
      rows: sheetFor(sid).map(({ id, t, all }) => [pname(id), all.map((x) => `${hm(x.debut)}-${hm(x.fin)}`).join(" / ") || "-", t ? services(t).map((x) => x[0]).join(" / ") || "-" : "non remplie", t ? services(t).map((x) => x[1] || "...").join(" / ") || "-" : "-",
        t ? dur(presenceMinutes(t)) : "-", t ? dur(workedMinutes(t)) : "-", t ? dur(pauseMinutes(t.pauses)) : "-", t ? t.plats || 0 : "-", t ? t.boissons || 0 : "-", t?.valide ? "oui" : "non"]),
    })).filter((s) => s.rows.length),
      ...(off.length ? [{ name: "Congés, absences et arrêts maladie ce jour-là", head: ["Employé", "Boutique", "Type", "Du", "Au", "Motif"],
        rows: off.sort((a, b) => pname(a.user_id).localeCompare(pname(b.user_id))).map((a) => [pname(a.user_id), siteName(a.site_id), ABT[a.type] || a.type, shortDate(a.date_debut), shortDate(a.date_fin), a.motif || ""]) }] : [])],
      `heures-${d}.pdf`).catch(() => toast("Export PDF impossible")); },
    edit: (b) => editTsSheet(b.dataset.u, b.dataset.s, d, ts.find((x) => x.user_id === b.dataset.u && x.site_id === b.dataset.s)),
    fillfor: () => fillForSheet(d),
    dayall: () => { state.dayUser = null; render(); },
    pmenu: (b) => personMenu(b.dataset.u, d),
    rmts: (b) => askSure("Supprimer cette feuille d'heures ?", `Êtes-vous sûr de vouloir confirmer la suppression de cette feuille d'heures (${b.dataset.n}, ${shortDate(d)}) ? Cette action est définitive.`, "Oui, supprimer",
      async () => { await run(() => api.removeTimesheet(b.dataset.id), "Feuille d'heures supprimée"); render(); }),
  });
}

// Patrons et administrateur : menu d'un employé depuis la feuille du jour.
function personMenu(id, d) {
  if (!isBoss()) return;
  openSheet(`<div class="row between"><h2>${esc(pname(id))}</h2><button class="btn ghost small" data-close>Fermer</button></div>
    <div class="list"><button class="btn" data-m="mois">Heures mensuelles</button><button class="btn ghost" data-m="profil">Profil</button></div>`, (panel) => {
    panel.querySelector('[data-m="mois"]').onclick = () => {
      const now = new Date(), cur = ymd(now).slice(0, 7), prev = ymd(new Date(now.getFullYear(), now.getMonth() - 1, 1)).slice(0, 7);
      state.month = [cur, prev].includes(d.slice(0, 7)) ? d.slice(0, 7) : cur; state.monthEmp = id; state.tsMode = "mois"; closeSheet();
      render().then(() => document.getElementById("empsheet")?.scrollIntoView({ behavior: "smooth", block: "start" }));
    };
    panel.querySelector('[data-m="profil"]').onclick = () => { closeSheet(); if (isBoss()) location.hash = "#fiche/" + id; };
  });
}
function editTsSheet(id, sid, d, t) {
  const p = person(id);
  openSheet(`<div class="row between"><h2>${esc(pname(id))} · ${esc(siteName(sid))} · ${esc(shortDate(d))}</h2><button class="btn ghost small" data-close>Fermer</button></div>${tsForm(t, p?.prenom)}`,
    (panel) => bindTsForm(panel, { user_id: id, site_id: sid, work_date: d }, () => { closeSheet(); render(); }));
}
// Patrons : remplir ou corriger la feuille d'un employé pour n'importe quel jour depuis le 1er décembre 2026.
function fillForSheet(d0) {
  const ppl = people.filter((p) => p.role !== "admin" && !p.supprime).sort((a, b) => a.prenom.localeCompare(b.prenom));
  const d = d0 < "2026-12-01" ? "2026-12-01" : d0 > today() ? today() : d0;
  openSheet(`<div class="row between"><h2>Remplir pour un employé</h2><button class="btn ghost small" data-close>Fermer</button></div>
    <form id="ff" class="list">
      <label class="f">Employé${peopleSelect({ name: "user", list: ppl, first: curSite(), placeholder: "Choisir…", required: true })}</label>
      <label class="f">Boutique<select name="site">${sites.map((s) => `<option value="${s.id}">${esc(siteName(s.id))}</option>`).join("")}</select></label>
      <label class="f">Jour<input type="date" name="date" value="${d}" min="2026-12-01" max="${today()}" required></label>
      <p class="mute">Si une feuille existe déjà ce jour-là dans cette boutique, elle s'ouvre pour être corrigée.</p>
      <button class="btn">Continuer</button></form>`, (panel) => {
    const f = panel.querySelector("#ff");
    if (curSite()) f.site.value = curSite();
    f.user.onchange = () => { const p = person(f.user.value); if (p?.site_id) f.site.value = p.site_id; };
    f.onsubmit = async (e) => {
      e.preventDefault(); const v = formData(f);
      const t = (await api.timesheets(v.site, v.date)).find((x) => x.user_id === v.user);
      state.tsDate = v.date; closeSheet(); await render();
      editTsSheet(v.user, v.site, v.date, t);
    };
  });
}

// Mensuel : mêmes informations que la feuille du jour, en totaux par employé et par boutique.
async function heuresMois(main, seg, nav) {
  // Patrons et responsables : le mois en cours et le mois précédent.
  const now = new Date(), cur = ymd(now).slice(0, 7), prev = ymd(new Date(now.getFullYear(), now.getMonth() - 1, 1)).slice(0, 7);
  if (![cur, prev].includes(state.month)) state.month = cur;
  const site = curSite(), [y, m] = state.month.split("-").map(Number);
  const from = `${state.month}-01`, to = ymd(new Date(y, m, 0));
  const all = await api.timesheets(null, from, to); // toutes les boutiques visibles : la feuille d'un employé les regroupe
  const ts = site ? all.filter((t) => t.site_id === site) : all;
  const list = site ? [site] : sites.map((s) => s.id);
  const absAll = await api.absencesRange(from, to).catch(() => []); // congés, absences, arrêts maladie du mois (Copilote #10)
  const monthLabel = (v) => { const [a, b] = v.split("-").map(Number); const l = new Date(a, b - 1, 1).toLocaleDateString("fr-FR", { month: "long", year: "numeric" }); return l.charAt(0).toUpperCase() + l.slice(1); };
  const label = monthLabel(state.month);
  const shopName = (sid) => sites.find((s) => s.id === sid)?.nom || siteName(sid);

  // Résumé : une ligne par employé et par boutique (chaque ligne = une seule personne).
  const sheetFor = (sid) => {
    const by = {};
    ts.filter((t) => t.site_id === sid).forEach((t) => (by[t.user_id] ||= []).push(t));
    return Object.entries(by).map(([id, l]) => ({ id, r: sumTs(l) })).sort((a, b) => pname(a.id).localeCompare(pname(b.id)));
  };
  const head = ["Employé", "Jours", "Sur place", "Travail", "Pause", "Plats", "Boissons", "Validées"];
  const cells = ({ id, r }) => [pname(id), r.jours, dur(r.pres), dur(r.trav), dur(r.pause), r.plats, r.boissons, `${r.val}/${r.jours}`];
  const csv = [["Boutique", ...head].join(";"), ...list.flatMap((sid) => sheetFor(sid).map((row) => [siteName(sid), ...cells(row)].join(";")))].join("\n");

  // Feuille d'un employé : le détail jour par jour, boutique par boutique, puis le total tous sites.
  const staff = [...new Set([...people.filter((p) => p.role !== "admin" && !p.supprime).map((p) => p.id), ...all.map((t) => t.user_id)])].sort((a, b) => pname(a).localeCompare(pname(b)));
  const emp = staff.includes(state.monthEmp) ? state.monthEmp : null;
  const dayHead = ["Jour", "Arrivée", "Départ", "Sur place", "Travail", "Pause", "Plats", "Boissons", "Validée"];
  const dayCells = (t) => [shortDate(t.work_date), services(t).map((x) => x[0]).join(" / ") || "—", services(t).map((x) => x[1]).join(" / ") || "—",
    dur(presenceMinutes(t)), dur(workedMinutes(t)), dur(pauseMinutes(t.pauses)), t.plats || 0, t.boissons || 0, t.valide ? "Oui" : "Non"];
  const sumCells = (lbl, r) => [lbl, `${r.jours} jour(s)`, "", dur(r.pres), dur(r.trav), dur(r.pause), r.plats, r.boissons, `${r.val}/${r.jours}`];
  let empHtml = "", empPdf = null;
  if (emp) {
    const mine = all.filter((t) => t.user_id === emp).sort((a, b) => a.work_date.localeCompare(b.work_date));
    const bySite = [...new Set(mine.map((t) => t.site_id))].sort((a, b) => sites.findIndex((s) => s.id === a) - sites.findIndex((s) => s.id === b));
    const tot = sumTs(mine);
    const myAbs = absAll.filter((a) => a.user_id === emp).sort((a, b) => a.date_debut.localeCompare(b.date_debut));
    const absT = absTotals(myAbs, from, to);
    const absSum = Object.keys(ABT).map((k) => `${ABT[k]} : ${absT[k] || 0} j`).join(" · ");
    const table = (rows, foot) => `<table class="data stack"><thead><tr>${dayHead.map((h, i) => `<th class="${i > 2 ? "num" : ""}">${h}</th>`).join("")}</tr></thead><tbody>
      ${rows.map((r) => `<tr>${r.map((c, i) => `<td class="${i > 2 ? "num" : ""}">${esc(c)}</td>`).join("")}</tr>`).join("")}
      ${foot ? `<tr class="subtotal">${foot.map((c, i) => `<td class="${i > 2 ? "num" : ""}" data-l="${["", "Jours", "", "Sur place", "Travail", "Pause", "Plats", "Boissons", "Validées"][i]}">${c === "" ? "" : `<b>${esc(c)}</b>`}</td>`).join("")}</tr>` : ""}</tbody></table>`;
    empHtml = `<section class="card" id="empsheet"><div class="row between"><h2>Feuille de ${esc(pname(emp))} · ${esc(label)}</h2>
        <div class="row">${mine.some((t) => !t.valide && t.depart) ? `<button class="btn mint" data-act="empval">Valider ses ${mine.filter((t) => !t.valide && t.depart).length} journée(s) terminée(s)</button>` : ""}<button class="btn" data-act="emppdf">Exporter sa feuille en PDF</button><button class="btn ghost small" data-act="empclose">Fermer</button></div></div>
      ${bySite.map((sid) => { const l = mine.filter((t) => t.site_id === sid);
        return `<h3 style="margin-top:14px">${esc(shopName(sid))}</h3>${table(l.map(dayCells), sumCells(`Total ${siteName(sid)}`, sumTs(l)))}`; }).join("")}
      <h3 style="margin-top:14px">Total tous sites confondus</h3>
      <div class="stats">
        <div class="stat"><b>${dur(tot.trav)}</b><span>de travail</span></div>
        <div class="stat"><b>${dur(tot.pres)}</b><span>sur place</span></div>
        <div class="stat"><b>${dur(tot.pause)}</b><span>de pause</span></div>
        <div class="stat"><b>${tot.jours}</b><span>jour(s) · ${tot.val} validé(s)</span></div>
        <div class="stat"><b>${tot.plats}</b><span>plat(s)</span></div>
        <div class="stat"><b>${tot.boissons}</b><span>boisson(s)</span></div>
      </div>
      <h3 style="margin-top:14px">Congés, absences et arrêts maladie</h3>
      ${myAbs.length ? `<table class="data stack"><thead><tr>${ABS_HEAD.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>
        ${myAbs.map((a) => `<tr>${absRow(a, from, to).map((c, i) => `<td data-l="${ABS_HEAD[i]}">${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>
        <p class="mute">${esc(absSum)} (jours du calendrier compris dans ce mois)</p>` : `<p class="mute">Aucun congé, absence ou arrêt maladie ce mois-ci.</p>`}
      ${me.role === "responsable" ? `<p class="mute">Tu vois les journées faites dans ta boutique.</p>` : ""}</section>`;
    empPdf = () => exportPdf(`Feuille d'heures : ${pname(emp)} - ${label}`, [
      ...bySite.map((sid) => { const l = mine.filter((t) => t.site_id === sid); return { name: shopName(sid), head: dayHead, rows: l.map(dayCells), foot: sumCells(`Total ${siteName(sid)}`, sumTs(l)) }; }),
      { name: "Total tous sites confondus", head: ["", "Jours", "Sur place", "Travail", "Pause", "Plats", "Boissons", "Validées"],
        rows: [["Total", tot.jours, dur(tot.pres), dur(tot.trav), dur(tot.pause), tot.plats, tot.boissons, `${tot.val}/${tot.jours}`]] },
      { name: "Congés, absences et arrêts maladie", head: ABS_HEAD,
        rows: myAbs.length ? myAbs.map((a) => absRow(a, from, to)) : [["Aucun ce mois-ci", "", "", "", "", ""]],
        foot: myAbs.length ? ["Total du mois", absSum, "", "", "", ""] : undefined },
    ], `heures-${pname(emp).replace(/\s+/g, "-")}-${state.month}.pdf`).catch(() => toast("Export PDF impossible"));
  }

  main.innerHTML = `${seg}<div class="row between"><h1>${esc(label)}</h1>
      <select id="mo" style="width:auto" aria-label="Mois">${[cur, prev].map((v) => `<option value="${v}" ${v === state.month ? "selected" : ""}>${esc(monthLabel(v))}</option>`).join("")}</select></div>
    <section class="card"><h2>Feuille d'un employé</h2>
      ${staff.length ? `<div class="row" style="align-items:end">${peopleSelect({ id: "emp", list: staff.map(person).filter(Boolean), first: site, selected: emp || "", placeholder: "Choisir un nom…", style: "flex:1;min-width:180px" })}
        <button class="btn" data-act="voir">Voir</button></div>
        <p class="mute">Le détail de chaque journée (arrivée, départ, pauses, repas), boutique par boutique, puis le total du mois.</p>`
        : `<div class="empty">Aucune feuille d'heures ce mois-ci.</div>`}</section>
    ${empHtml}
    <h2 style="margin-top:22px">Résumé du mois</h2>
    <div class="row"><button class="btn ghost" data-act="pdf">Résumé en PDF</button><button class="btn ghost" data-act="dl">Tableur (CSV)</button><button class="btn ghost" data-act="copy">Copier</button></div>
    ${list.map((sid) => { const rows = sheetFor(sid); const tr = rows.reduce((a, { r }) => a + r.trav, 0);
      return `<section class="list"><div class="row between"><h2>${esc(shopName(sid))}</h2>${rows.length ? `<span class="mute">${rows.length} personne(s) · ${dur(tr)} de travail en tout</span>` : ""}</div>
      ${rows.length ? `<table class="data stack"><thead><tr>${head.map((h, i) => `<th class="${i ? "num" : ""}">${h}</th>`).join("")}</tr></thead><tbody>
        ${rows.map((row) => `<tr>${cells(row).map((c, i) => `<td class="${i ? "num" : ""}">${i ? esc(c) : `<a href="#heures" data-act="pickemp" data-u="${row.id}"><b>${esc(c)}</b></a>`}</td>`).join("")}</tr>`).join("")}
      </tbody></table>` : `<div class="empty">Aucune feuille ce mois-ci.</div>`}</section>`; }).join("")}`;
  main.querySelector("#mo").onchange = (e) => { state.month = e.target.value; state.monthEmp = null; render(); };
  const show = (id) => { state.monthEmp = id || null; render().then(() => document.getElementById("empsheet")?.scrollIntoView({ behavior: "smooth", block: "start" })); };
  actions(main, {
    ...nav,
    voir: () => { const id = main.querySelector("#emp").value; if (!id) return toast("Choisis un nom dans la liste"); show(id); },
    pickemp: (b) => show(b.dataset.u),
    empclose: () => { state.monthEmp = null; render(); },
    emppdf: () => empPdf?.(),
    empval: async () => { await run(async () => { for (const t of all.filter((x) => x.user_id === emp && !x.valide && x.depart)) await api.validateTimesheet(t.id, true); }, "Journées validées"); render(); },
    pdf: () => exportPdf(`Résumé des heures : ${label}`, list.map((sid) => { const rows = sheetFor(sid);
      return { name: shopName(sid), head, rows: rows.map(cells) }; }).filter((s) => s.rows.length).concat((() => {
        const by = {}; absAll.filter((a) => list.includes(a.site_id)).forEach((a) => (by[a.user_id] ||= []).push(a));
        const rows = Object.entries(by).sort((a, b) => pname(a[0]).localeCompare(pname(b[0]))).map(([id, l]) => { const t = absTotals(l, from, to);
          return [pname(id), siteName(l[0].site_id), `${t.conge || 0} j`, `${t.absence || 0} j`, `${t.maladie || 0} j`]; });
        return rows.length ? [{ name: "Congés, absences et arrêts maladie du mois", head: ["Employé", "Boutique", "Congés", "Absences", "Arrêts maladie"], rows }] : [];
      })()),
      `heures-${state.month}.pdf`).catch(() => toast("Export PDF impossible")),
    dl: () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv" })); a.download = `heures-${state.month}.csv`; a.click(); },
    copy: async () => { try { await navigator.clipboard.writeText(csv.replaceAll(";", "\t")); toast("Copié, colle-le dans Excel"); } catch { toast("Copie impossible"); } },
  });
}

/* ---------------- Planning ---------------- */
// Vue du planning pour patrons et responsables : « jour » (frise, par défaut sur téléphone) ou « semaine » (tableau).
const planView = () => { try { const v = localStorage.getItem("bubble-plan-view"); if (v) return v; } catch {} return matchMedia("(max-width: 700px)").matches ? "jour" : "semaine"; };
const setPlanView = (v) => { try { localStorage.setItem("bubble-plan-view", v); } catch {} };
async function viewPlanning(main) {
  if (isMgr() && planView() === "jour") { state.planDay ||= today(); state.week = mondayOf(parseYmd(state.planDay)); }
  const from = ymd(state.week), to = ymd(addDays(state.week, 6));
  const days = [...Array(7)].map((_, i) => ymd(addDays(state.week, i)));
  const head = `<div class="row between"><h1>Semaine du ${esc(numDate(from).slice(0, 5))}</h1>
    <div class="row"><button class="btn ghost small" data-act="wk" data-n="-7" aria-label="Semaine précédente">←</button>
    <button class="btn ghost small" data-act="wk" data-n="0">Cette semaine</button><button class="btn ghost small" data-act="wk" data-n="7" aria-label="Semaine suivante">→</button></div></div>`;
  const wk = (b) => { const n = +b.dataset.n; state.week = n ? addDays(state.week, n) : mondayOf(new Date()); render(); };
  const ab = await api.absences();
  const absOn = (uid, d) => ab.find((a) => a.user_id === uid && ["acceptee", "signalee"].includes(a.statut) && d >= a.date_debut && d <= a.date_fin);

  if (!isMgr()) {
    const [sh, sw] = await Promise.all([api.myShifts(from, to), api.swaps().catch(() => [])]);
    const offerOf = (s) => sw.find((w) => w.from_user === me.id && ["ouvert", "accepte"].includes(w.statut) && w.work_date === s.work_date && hm(w.debut) === hm(s.debut));
    const tot = sh.reduce((s, x) => s + shiftMinutes(x), 0);
    main.innerHTML = `${head}<p class="mute">Ton planning personnel · ${dur(tot)} prévues cette semaine. Toi seul·e le vois.</p>
      <section class="week">${days.map((d) => { const ds = sh.filter((x) => x.work_date === d).sort((x, y) => x.debut.localeCompare(y.debut)), a = absOn(me.id, d);
        return `<div class="day${d === today() ? " today" : ""}"><div class="d">${esc(shortDate(d).split(" ")[0])}<small>${esc(shortDate(d).split(" ").slice(1).join(" "))}</small></div>
        <div class="list">${a ? `<div class="shift">${tag([ABT[a.type], "no"])}</div>` : ds.length ? ds.map((s) => { const o = offerOf(s);
          return `<div class="shift"><b>${hm(s.debut)} → ${hm(s.fin)}</b><span class="mute">${[s.site_id !== me.site_id ? "à " + esc(siteName(s.site_id)) : "", esc(s.poste || ""), dur(shiftMinutes(s))].filter(Boolean).join(" · ")}</span>
          ${o ? `${tag([o.statut === "ouvert" ? "Proposé à l'échange" : `${esc(o.to_nom)} le reprend · à valider`, "wait"])}<button class="btn ghost small" data-act="swcancel" data-id="${o.id}">Annuler</button>` : d >= today() && s.site_id === me.site_id ? `<button class="btn ghost small" data-act="offer" data-id="${s.id}" data-t="${esc(shortDate(d))} ${hm(s.debut)}–${hm(s.fin)}">Échanger</button>` : ""}</div>`; }).join("") : `<span class="mute">Repos</span>`}</div></div>`; }).join("")}
      </section>
      ${swapsEmploye(sw)}`;
    return actions(main, { wk, ...swapActions(), offer: (b) => offerSheet(b.dataset.id, b.dataset.t) });
  }

  const site = curSite();
  directory = await api.directory();
  const sh = await api.shifts(null, from, to); // toutes les boutiques gérées : pour voir qui travaille ailleurs
  // Renforts venus d'une boutique qu'on ne gère pas : on récupère seulement leurs horaires déjà prévus.
  const outsiders = [...new Set([...Object.values(state.extra).flat(), ...sh.map((x) => x.user_id)])].filter((id) => !people.some((p) => p.id === id));
  if (outsiders.length) for (const x of await api.busy(outsiders, from, to)) if (!sh.some((y) => y.id === x.id)) sh.push({ ...x, readonly: true });
  const list = site ? [site] : sites.map((s) => s.id);
  const order = { patron: 0, responsable: 1, employe: 2 };
  // Lignes d'une boutique : son équipe, le patron (il peut travailler partout),
  // toute personne déjà au planning de cette boutique cette semaine, et celles ajoutées à la main.
  const rowsFor = (sid) => {
    const ids = new Set(people.filter((p) => p.actif && p.role !== "admin" && (p.site_id === sid || p.role === "patron")).map((p) => p.id));
    sh.filter((x) => x.site_id === sid).forEach((x) => ids.add(x.user_id));
    (state.extra[sid] || []).forEach((id) => ids.add(id));
    return [...ids].map(person).filter(Boolean)
      .sort((a, b) => (a.site_id === sid ? 0 : 1) - (b.site_id === sid ? 0 : 1) || order[a.role] - order[b.role] || a.prenom.localeCompare(b.prenom));
  };
  const others = (sid) => [...people.filter((p) => p.actif && p.role !== "admin" && (isBoss() || p.role === "employe")), ...directory.filter((d) => !people.some((p) => p.id === d.id))]
    .filter((p) => !rowsFor(sid).some((r) => r.id === p.id));
  const sw = (await api.swaps().catch(() => [])).filter((w) => !site || w.site_id === site);
  const seg = `<div class="seg plan-seg">${[["jour", "Jour"], ["semaine", "Semaine"]].map(([k, l]) => `<button data-act="pview" data-k="${k}" aria-pressed="${planView() === k}">${l}</button>`).join("")}</div>`;
  const pview = (b) => { const k = b.dataset.k; setPlanView(k);
    if (k === "jour") { const t = today(); state.planDay = t >= from && t <= to ? t : from; } else state.week = mondayOf(parseYmd(state.planDay || today()));
    render(); };
  const addrow = (b) => {
      const sid = b.dataset.s, cand = others(sid);
      openSheet(`<div class="row between"><h2>Ajouter au planning de ${esc(siteName(sid))}</h2><button class="btn ghost small" data-close>Fermer</button></div>
        <p class="mute">Pour faire venir quelqu'un d'une autre boutique en renfort. Ses créneaux ici comptent pour ${esc(siteName(sid))}.</p>
        <form id="xf" class="list"><label class="f">Personne${peopleSelect({ name: "u", list: cand, first: sid, required: true, placeholder: "Choisir…" })}</label>
        <button class="btn">Ajouter la ligne</button></form>`, (panel) => {
        panel.querySelector("#xf").onsubmit = (e) => {
          e.preventDefault();
          const u = formData(e.target).u; if (!u) return toast("Choisis une personne");
          (state.extra[sid] ||= []).push(u);
          closeSheet(); render(); toast(planView() === "jour" ? "Ligne ajoutée : touche sa ligne pour lui donner un créneau" : "Ligne ajoutée : touche une case pour lui donner un créneau");
        };
      });
    };
  if (planView() === "jour") return planDay(main, { sh, list, rowsFor, others, sw, absOn, seg, pview, addrow });
  main.innerHTML = `${head}${seg}<p class="mute">Touchez une case pour ajouter ou modifier un créneau. Chaque employé ne voit que le sien.</p>
    ${swapsManager(sw)}
    ${list.map((sid) => { const ppl = rowsFor(sid);
      return `<section class="list"><div class="row between"><h2>${esc(siteName(sid))}</h2><div class="row">
        ${others(sid).length ? `<button class="btn mint small" data-act="addrow" data-s="${sid}">+ Ajouter une personne</button>` : ""}
        <button class="btn ghost small" data-act="copyweek" data-s="${sid}">Recopier la semaine précédente</button></div></div>
      <div class="scroll"><table class="grid"><thead><tr><th>Personne</th>${days.map((d) => `<th class="${d === today() ? "today" : ""}">${esc(shortDate(d))}</th>`).join("")}<th>Total</th></tr></thead><tbody>
      ${ppl.map((p) => `<tr><td>${esc(p.prenom)}${p.site_id !== sid ? `<br><span class="mute">${p.role === "patron" ? "patron" : esc(siteName(p.site_id))}</span>` : ""}</td>${days.map((d) => {
          const ds = dayShifts(sh, p.id, d), here = ds.filter((x) => x.site_id === sid), away = ds.filter((x) => x.site_id !== sid), a = absOn(p.id, d);
          if (a) return `<td><button class="cell off" data-act="cell" data-u="${p.id}" data-d="${d}" data-s="${sid}">${esc(ABT[a.type])}</button></td>`;
          return `<td><button class="cell ${here.length ? "on" : ""}" data-act="cell" data-u="${p.id}" data-d="${d}" data-s="${sid}">${here.map((x) => `${hm(x.debut)}–${hm(x.fin)}`).join("<br>") || (away.length ? "" : "+")}${away.length ? `${here.length ? "<br>" : ""}<span class="mute">${away.map((x) => `${esc(siteName(x.site_id))} ${hm(x.debut)}–${hm(x.fin)}`).join("<br>")}</span>` : ""}</button></td>`; }).join("")}
        <td class="num">${(sh.filter((x) => x.user_id === p.id && x.site_id === sid).reduce((t, x) => t + shiftMinutes(x), 0) / 60).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} h</td></tr>`).join("")}
      <tr><td class="mute">En poste</td>${days.map((d) => `<td class="mute">${new Set(sh.filter((x) => x.site_id === sid && x.work_date === d).map((x) => x.user_id)).size}</td>`).join("")}<td></td></tr>
      </tbody></table></div></section>`; }).join("")}`;
  actions(main, {
    wk, ...swapActions(),
    cell: (b) => shiftSheet(b.dataset.u, b.dataset.d, b.dataset.s, dayShifts(sh, b.dataset.u, b.dataset.d)),
    pview, addrow,
    copyweek: async (b) => {
      const prev = await api.shifts(b.dataset.s, ymd(addDays(state.week, -7)), ymd(addDays(state.week, -1)));
      let n = 0;
      for (const s of prev) {
        const d = ymd(addDays(parseYmd(s.work_date), 7));
        if (sh.some((x) => x.user_id === s.user_id && x.work_date === d && hm(x.debut) === hm(s.debut))) continue;
        await api.saveShift({ user_id: s.user_id, site_id: s.site_id, work_date: d, debut: hm(s.debut), fin: hm(s.fin), poste: s.poste }); n++;
      }
      toast(`${n} créneau(x) recopié(s)`); render();
    },
  });
}

/* Planning « Jour » : une frise par personne de 11 h à 2 h, la ligne Effectif et les trous signalés. */
const TL_A = 11 * 60, TL_B = 26 * 60, TL_W = TL_B - TL_A; // 11 h → 2 h du matin
const TL_COLORS = ["#f77f00", "#7b61ff", "#00b894", "#e2336b", "#0984e3", "#b8860b", "#d63384", "#6c5ce7", "#00a3a3", "#c0392b"];
const tlMin = (t) => { const m = +hm(t).slice(0, 2) * 60 + +hm(t).slice(3); return m < 360 ? m + 1440 : m; }; // avant 6 h = nuit
const tlSpan = (x) => { const a = tlMin(x.debut); let e = tlMin(x.fin); if (e <= a) e += 1440; return [a, e]; };
const tlPct = (m) => (Math.max(0, Math.min(TL_W, m - TL_A)) / TL_W) * 100;
const tlH = (m) => { m %= 1440; const h = Math.floor(m / 60), mm = m % 60; return `${h}h${mm ? String(mm).padStart(2, "0") : ""}`; };
const tlHM = (m) => { m = ((m % 1440) + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };
const staffLevel = (n) => (n <= 1 ? "l1" : n === 2 ? "l2" : n <= 4 ? "l3" : "l4");

function planDay(main, { sh: sh0, list, rowsFor, others, sw, absOn, seg, pview, addrow }) {
  const d = state.planDay, dow = parseYmd(d).getDay();
  // Modifications glissées pas encore validées : affichées (et comptées dans l'Effectif) mais enregistrées seulement sur « Valider ».
  const pend = (state.tlPending ||= {});
  const sh = sh0.map((x) => (pend[x.id] ? { ...x, debut: pend[x.id].debut, fin: pend[x.id].fin, pending: true } : x));
  const nPend = sh.filter((x) => x.pending).length;
  const nav = (b) => { state.planDay = ymd(addDays(parseYmd(d), +b.dataset.n)); render(); };
  const canEdit = (x, sid) => !x.readonly && x.site_id === sid && (isBoss() || x.site_id === me.site_id);
  const ticks = [11, 14, 17, 20, 23, 26];
  const parts = list.map((sid) => {
    const here = sh.filter((x) => x.site_id === sid && x.work_date === d);
    const ppl = rowsFor(sid).sort((a, b) => { const fa = here.filter((x) => x.user_id === a.id).map((x) => tlSpan(x)[0]), fb = here.filter((x) => x.user_id === b.id).map((x) => tlSpan(x)[0]);
      return (fa.length ? 0 : 1) - (fb.length ? 0 : 1) || (fa.length && fb.length ? Math.min(...fa) - Math.min(...fb) : 0); });
    // Ordre des lignes figé pour ce jour : une ligne ne saute pas de place quand on modifie un créneau.
    const okey = `${sid}|${d}`, prev = ((state.tlOrder ||= {})[okey] || []).filter((id) => ppl.some((p) => p.id === id));
    ppl.sort((a, b) => { const ia = prev.indexOf(a.id), ib = prev.indexOf(b.id); return ia < 0 || ib < 0 ? (ia < 0) - (ib < 0) : ia - ib; });
    // Effectif par quart d'heure.
    const h = horairesOf(sites.find((s) => s.id === sid)), open = tlMin(h.ouverture || "14:30"), closeT = h.fermeture?.[dow];
    const close = closeT ? tlMin(closeT) : null;
    const slots = [];
    for (let m = TL_A; m < TL_B; m += 15) {
      const who = here.filter((x) => { const [a, e] = tlSpan(x); return a <= m && e >= m + 15; }).map((x) => x.user_id);
      slots.push({ m, who: [...new Set(who)], opened: close !== null && m >= open && m + 15 <= close });
    }
    // Trous : 30 min ou plus, boutique ouverte, 1 personne ou moins.
    const gaps = [];
    for (const s of slots) {
      const low = s.opened && s.who.length <= 1, last = gaps[gaps.length - 1];
      if (low && last && last.end === s.m && last.who.join() === s.who.join()) last.end = s.m + 15;
      else if (low) gaps.push({ start: s.m, end: s.m + 15, who: s.who });
    }
    const alerts = gaps.filter((g) => g.end - g.start >= 30).map((g) => {
      const name = g.who.length ? `${esc(person(g.who[0])?.prenom || "—")} seul·e` : "Personne";
      const from = g.start === open ? `À l'ouverture (${tlH(open)})` : g.start >= 1440 ? "Après minuit" : `À partir de ${tlH(g.start)}`;
      const until = g.end === close ? `jusqu'à la fermeture (${tlH(close)})` : `jusqu'à ${tlH(g.end)}`;
      return `<div class="tl-alert"><p><b>${from} : ${name} ${until}</b></p>
        <button class="btn small" data-act="gapadd" data-s="${sid}" data-a="${g.start}" data-b="${g.end}">+ Ajouter</button></div>`;
    });
    // Lignes : seulement les personnes en poste ici ce jour-là ; « + Ajouter une personne » pour les autres.
    const working = ppl.filter((p) => here.some((x) => x.user_id === p.id));
    state.tlOrder[okey] = [...prev, ...working.map((p) => p.id).filter((id) => !prev.includes(id))];
    const rows = working.map((p, i) => {
      const mine = dayShifts(sh, p.id, d), col = TL_COLORS[i % TL_COLORS.length], away = mine.filter((x) => x.site_id !== sid);
      const bars = mine.map((x) => { const [s0, e0] = tlSpan(x), left = tlPct(s0), w = Math.max(tlPct(e0) - left, 2), ed = canEdit(x, sid);
        return `<div class="tl-bar${x.site_id !== sid ? " away" : ""}${ed ? " drag" : ""}${x.pending ? " pend" : ""}" ${x.site_id === sid ? `style="left:${left}%;width:${w}%;background:${col}"` : `style="left:${left}%;width:${w}%"`}
          data-id="${x.id}" data-u="${p.id}" data-s="${sid}" title="${hm(x.debut)}–${hm(x.fin)} · ${esc(siteName(x.site_id))}">${ed ? `<span class="tl-h" data-h="l" aria-label="Changer le début"></span>` : ""}<span class="tl-lab">${tlH(s0)}–${tlH(e0)}</span>${ed ? `<span class="tl-h" data-h="r" aria-label="Changer la fin"></span>` : ""}</div>`; }).join("");
      return `<div class="tl-row"><div class="tl-name">${esc(p.prenom)}${away.length ? `<small>+ ${esc(siteName(away[0].site_id))}</small>` : ""}</div>
        <div class="tl-track"><button class="tl-empty" data-act="cell" data-u="${p.id}" data-d="${d}" data-s="${sid}" aria-label="Créneau de ${esc(p.prenom)}"></button>${bars}</div></div>`;
    }).join("") || `<p class="mute tl-none">Personne au planning de ${esc(siteName(sid))} ce jour-là.</p>`;
    const eff = slots.map((s) => `<i class="${s.who.length ? staffLevel(s.who.length) : s.opened ? "l1" : ""}" title="${tlH(s.m)} : ${s.who.length} pers."></i>`).join("");
    return `<section class="tl"><div class="tl-sh"><h2>${esc(siteName(sid))}</h2>
        <button class="btn mint small" data-act="dayadd" data-s="${sid}">+ Ajouter une personne</button></div>
      <div class="tl-grid">
        <div class="tl-row tl-head"><div class="tl-name"></div><div class="tl-track">${ticks.map((t) => `<span style="left:${tlPct(t * 60)}%">${t % 24}h</span>`).join("")}</div></div>
        ${rows}
        <div class="tl-row tl-eff"><div class="tl-name">Effectif</div><div class="tl-track"><div class="tl-effbar">${eff}</div></div></div>
      </div>
      <div class="tl-legend"><span><i class="l1"></i>1 pers. ou moins</span><span><i class="l2"></i>2</span><span><i class="l3"></i>3–4</span><span><i class="l4"></i>5+</span></div>
      ${close === null ? `<p class="mute">Horaires de fermeture inconnus pour ce jour : pas d'alerte d'effectif.</p>` : alerts.join("") || `<p class="tl-ok">✓ 2 personnes ou plus pendant toute l'ouverture (${tlH(open)}–${tlH(close)})</p>`}
</section>`;
  });
  const isToday = d === today();
  main.innerHTML = `<div class="tl-top"><div class="tl-nav"><button class="btn ghost small" data-act="dnav" data-n="-1" aria-label="Jour précédent">←</button>
      <button class="tl-date" data-act="dtoday" ${isToday ? "disabled" : ""}><b>${esc(shortDate(d))}</b><small>${isToday ? "aujourd'hui" : "↺ aujourd'hui"}</small></button>
      <button class="btn ghost small" data-act="dnav" data-n="1" aria-label="Jour suivant">→</button></div>${seg}</div>
    ${swapsManager(sw)}${parts.join("")}
    ${nPend ? `<div class="tl-save"><span><b>${nPend} modification${nPend > 1 ? "s" : ""}</b> pas encore enregistrée${nPend > 1 ? "s" : ""}</span>
      <div class="row"><button class="btn ghost small" data-act="tlcancel">Annuler</button><button class="btn small" data-act="tlsave">Valider la modification</button></div></div>` : ""}
    <p class="tl-hint">Glisse un créneau pour le déplacer, ses poignées ▏▕ pour avancer le début ou la fin, puis « Valider la modification » · touche-le pour le modifier · touche une ligne vide pour ajouter un autre créneau.</p>`;
  actions(main, {
    pview, addrow, nav, dnav: nav, dtoday: () => { state.planDay = today(); render(); }, ...swapActions(),
    tlcancel: () => { state.tlPending = {}; render(); toast("Modifications annulées"); },
    tlsave: async (b) => { b.disabled = true;
      const todo = sh.filter((x) => x.pending);
      try { for (const x of todo) { await api.saveShift({ id: x.id, user_id: x.user_id, site_id: x.site_id, work_date: x.work_date, debut: hm(x.debut), fin: hm(x.fin), poste: x.poste || "" }); delete pend[x.id]; }
        toast(todo.length > 1 ? "Modifications enregistrées" : `Créneau enregistré : ${tlH(tlSpan(todo[0])[0])}–${tlH(tlSpan(todo[0])[1])}`); }
      catch (e) { toast(e.message || "Erreur"); }
      render(); },
    cell: (b) => shiftSheet(b.dataset.u, b.dataset.d, b.dataset.s, dayShifts(sh, b.dataset.u, b.dataset.d)),
    // Ajouter une personne au planning du jour : toute l'équipe de la boutique + renforts possibles, puis la fiche créneau.
    dayadd: (b) => {
      const sid = b.dataset.s, here = new Set(sh.filter((x) => x.site_id === sid && x.work_date === d).map((x) => x.user_id));
      const cand = [...rowsFor(sid), ...others(sid)].filter((p, i, arr) => !here.has(p.id) && arr.findIndex((q) => q.id === p.id) === i);
      openSheet(`<div class="row between"><h2>Ajouter au planning</h2><button class="btn ghost small" data-close>Fermer</button></div>
        <p class="mute">${esc(siteName(sid))} · ${esc(longDate(d))}. Une personne d'une autre boutique peut venir en renfort.</p>
        <form id="df" class="list"><label class="f">Personne${peopleSelect({ name: "u", list: cand, first: sid, required: true })}</label>
        <button class="btn">Continuer</button></form>`, (panel) => {
        panel.querySelector("#df").onsubmit = (ev) => { ev.preventDefault(); const u = formData(ev.target).u; if (!u) return toast("Choisis une personne");
          if (!rowsFor(sid).some((p) => p.id === u)) (state.extra[sid] ||= []).push(u);
          shiftSheet(u, d, sid, dayShifts(sh, u, d)); };
      });
    },
    gapadd: (b) => {
      const sid = b.dataset.s, a = +b.dataset.a, e = +b.dataset.b;
      const free = rowsFor(sid).filter((p) => !absOn(p.id, d) && !dayShifts(sh, p.id, d).some((x) => { const [xa, xe] = tlSpan(x); return xa < e && a < xe; }));
      openSheet(`<div class="row between"><h2>Renfort de ${tlH(a)} à ${tlH(e)}</h2><button class="btn ghost small" data-close>Fermer</button></div>
        <p class="mute">${esc(siteName(sid))} · ${esc(longDate(d))}. Choisis la personne : tu pourras ajuster l'horaire juste après.</p>
        <form id="gf" class="list"><label class="f">Personne${peopleSelect({ name: "u", list: free.length ? free : rowsFor(sid), first: sid, required: true })}</label>
        <button class="btn">Continuer</button></form>`, (panel) => {
        panel.querySelector("#gf").onsubmit = (ev) => { ev.preventDefault(); const u = formData(ev.target).u; if (!u) return toast("Choisis une personne");
          if (!rowsFor(sid).some((p) => p.id === u)) (state.extra[sid] ||= []).push(u);
          shiftSheet(u, d, sid, dayShifts(sh, u, d), null, { debut: tlHM(a), fin: tlHM(e) }); };
      });
    },
  });
  // Glisser une barre : déplace le créneau par pas de 15 min. Les poignées aux deux bouts avancent/reculent
  // seulement le début ou la fin (ex. arrivée plus tard prévue : pas compté en retard). Un simple toucher ouvre la fiche.
  main.querySelectorAll("section.tl").forEach((t) => { t.oncontextmenu = (e) => e.preventDefault(); t.onselectstart = (e) => e.preventDefault(); });
  main.querySelectorAll(".tl-bar").forEach((bar) => {
    let x0 = null, moved = false, w = 1, na = 0, ne = 0, mode = "m";
    const x = sh.find((y) => y.id === bar.dataset.id), [s0, e0] = tlSpan(x), lab = bar.querySelector(".tl-lab");
    bar.onpointerdown = (e) => { if (e.button > 0) return; x0 = e.clientX; moved = false; na = s0; ne = e0; mode = e.target.closest(".tl-h")?.dataset.h || "m";
      const r = bar.getBoundingClientRect(); // doigt près d'un bout = poignée (zone plus large que le trait)
      if (mode === "m" && r.width > 60) mode = e.clientX - r.left < 18 ? "l" : r.right - e.clientX < 18 ? "r" : "m";
      w = bar.parentElement.getBoundingClientRect().width; if (bar.classList.contains("drag")) bar.setPointerCapture(e.pointerId); };
    bar.onpointermove = (e) => {
      if (x0 === null || !bar.classList.contains("drag")) return;
      const dx = e.clientX - x0; if (Math.abs(dx) > (mode === "m" ? 8 : 3)) moved = true; if (!moved) return;
      const dm = Math.round((dx / w) * TL_W / 15) * 15;
      if (mode === "m") { na = s0 + dm; ne = e0 + dm; }
      else if (mode === "l") { na = Math.min(s0 + dm, e0 - 30); ne = e0; }
      else { na = s0; ne = Math.max(e0 + dm, s0 + 30); }
      bar.style.left = `${tlPct(na)}%`; bar.style.width = `${Math.max(tlPct(ne) - tlPct(na), 2)}%`; bar.classList.add("moving");
      lab.textContent = `${tlH(na)}–${tlH(ne)}`;
    };
    bar.onpointercancel = () => { x0 = null; render(); };
    bar.onpointerup = async () => {
      if (x0 === null) return; x0 = null;
      if (!moved) { delete pend[x.id]; return shiftSheet(bar.dataset.u, d, bar.dataset.s, dayShifts(sh, bar.dataset.u, d), canEdit(x, bar.dataset.s) ? x.id : null); }
      if (na === s0 && ne === e0) return render();
      const clash = dayShifts(sh, x.user_id, d).find((y) => y.id !== x.id && (([ya, ye]) => na < ye && ya < ne)(tlSpan(y)));
      if (clash) { toast(`Chevauche le créneau ${hm(clash.debut)}–${hm(clash.fin)} à ${siteName(clash.site_id)}`); return render(); }
      if (na < 360 || ne > 1440 + 360) { toast("Le créneau doit rester entre 6 h et 6 h du matin"); return render(); }
      const orig = tlSpan(sh0.find((y) => y.id === x.id));
      if (na === orig[0] && ne === orig[1]) delete pend[x.id]; else pend[x.id] = { debut: tlHM(na), fin: tlHM(ne) };
      render();
    };
  });
}

/* Échanges de créneaux : proposé par l'employé, repris par un collègue, validé par le responsable. */
const swapWhen = (w) => `${esc(shortDate(w.work_date))} · ${hm(w.debut)}–${hm(w.fin)}${w.poste ? " · " + esc(w.poste) : ""}`;
const SWS = { ouvert: ["En attente d'un collègue", "wait"], accepte: ["À valider par le responsable", "wait"], valide: ["Validé", "ok"], refuse: ["Refusé", "no"], annule: ["Annulé", "no"] };
function swapsEmploye(sw) {
  const offers = sw.filter((w) => w.statut === "ouvert" && w.from_user !== me.id);
  const mine = sw.filter((w) => w.from_user === me.id || w.to_user === me.id);
  if (!offers.length && !mine.length) return `<p class="mute" style="margin-top:14px">Un empêchement ? Touche « Échanger » sur un de tes créneaux : tes collègues libres ce jour-là sont prévenus, et ton responsable valide.</p>`;
  return `${offers.length ? `<section class="list"><h2>Créneaux à reprendre</h2>${offers.map((w) => `<article class="item"><div class="row between"><h3>${swapWhen(w)}</h3>${tag([siteName(w.site_id), "info"])}</div>
      <p>Proposé par <b>${esc(w.from_nom)}</b>${w.note ? ` : « ${esc(w.note)} »` : ""}</p>
      <div class="row"><button class="btn small" data-act="take" data-id="${w.id}">Je le prends</button></div></article>`).join("")}</section>` : ""}
    ${mine.length ? `<section class="list"><h2>Mes échanges</h2>${mine.map((w) => `<article class="item"><div class="row between"><h3>${swapWhen(w)}</h3>${tag(SWS[w.statut])}</div>
      <p class="mute">${w.from_user === me.id ? (w.to_nom ? `${esc(w.to_nom)} le reprend` : "Proposé à tes collègues") : `Tu reprends le créneau de ${esc(w.from_nom)}`}</p>
      ${w.from_user === me.id && ["ouvert", "accepte"].includes(w.statut) ? `<div class="row"><button class="btn ghost small" data-act="swcancel" data-id="${w.id}">Annuler la proposition</button></div>` : ""}</article>`).join("")}</section>` : ""}`;
}
function swapsManager(sw) {
  const todo = sw.filter((w) => w.statut === "accepte"), open = sw.filter((w) => w.statut === "ouvert");
  if (!todo.length && !open.length) return "";
  return `<section class="list"><h2>Échanges de créneaux</h2>
    ${todo.map((w) => `<article class="item unread"><div class="row between"><h3>${swapWhen(w)}</h3>${tag([siteName(w.site_id), "info"])}</div>
      <p><b>${esc(w.to_nom)}</b> reprend le créneau de <b>${esc(w.from_nom)}</b>${w.note ? ` · « ${esc(w.note)} »` : ""}</p>
      <div class="row"><button class="btn mint small" data-act="swok" data-id="${w.id}">Valider l'échange</button><button class="btn ghost small" data-act="swno" data-id="${w.id}">Refuser</button></div></article>`).join("")}
    ${open.map((w) => `<article class="item"><div class="row between"><h3>${swapWhen(w)}</h3>${tag(SWS.ouvert)}</div>
      <p class="mute">${esc(w.from_nom)} cherche quelqu'un pour le reprendre${w.note ? ` · « ${esc(w.note)} »` : ""}</p>
      <div class="row"><button class="btn ghost small" data-act="swcancel" data-id="${w.id}">Annuler</button></div></article>`).join("")}</section>`;
}
const swapActions = () => ({
  take: async (b) => { await run(() => api.swapTake(b.dataset.id), "C'est noté : ton responsable doit valider"); render(); },
  swcancel: (b) => askSure("Annuler la proposition ?", "Tu gardes ton créneau. Si un collègue l'avait déjà repris, il est prévenu.", "Oui, j'annule",
    async () => { await run(() => api.swapCancel(b.dataset.id), "Proposition annulée : tu gardes ton créneau"); render(); }),
  swok: async (b) => { await run(() => api.swapDecide(b.dataset.id, true), "Échange validé : le planning est à jour"); render(); },
  swno: async (b) => { await run(() => api.swapDecide(b.dataset.id, false), "Échange refusé"); render(); },
});
function offerSheet(id, when) {
  openSheet(`<h2>Proposer ce créneau</h2><p><b>${esc(when)}</b></p>
    <p class="mute">Tes collègues de la boutique qui ne travaillent pas ce jour-là reçoivent une notification. Le premier qui accepte le reprend, puis ton responsable valide. Tant que ce n'est pas validé, le créneau reste à toi.</p>
    <form id="of" class="list"><label class="f">Petit mot (facultatif)<input name="note" maxlength="120" placeholder="ex. rendez-vous médical"></label>
    <div class="row"><button class="btn">Proposer à mes collègues</button><button type="button" class="btn ghost" data-close>Annuler</button></div></form>`, (p) => {
    p.querySelector("#of").onsubmit = (e) => { e.preventDefault(); const note = formData(e.target).note.trim(); closeSheet();
      askSure("Confirmer la proposition ?", `Ton créneau du ${when} sera proposé à tes collègues. Tu pourras annuler tant que ton responsable n'a pas validé.`, "Oui, je propose",
        async () => { await run(() => api.swapOffer(id, note), "Proposé à tes collègues"); render(); }); };
  });
}
// Fenêtre de confirmation simple (Oui / Non).
function askSure(title, text, yes, onYes) {
  openSheet(`<h2>${esc(title)}</h2><p class="mute">${esc(text)}</p>
    <div class="row"><button class="btn" id="sure">${esc(yes)}</button><button type="button" class="btn ghost" data-close>Non, retour</button></div>`, (p) => {
    p.querySelector("#sure").onclick = async () => { closeSheet(); await onYes(); };
  });
}

const dayShifts = (sh, uid, d) => sh.filter((x) => x.user_id === uid && x.work_date === d).sort((x, y) => x.debut.localeCompare(y.debut));
// Minutes de début et de fin d'un créneau (une fin à minuit ou après passe au lendemain).
const span = (x) => { const m = (t) => +hm(t).slice(0, 2) * 60 + +hm(t).slice(3); const a = m(x.debut); let e = m(x.fin); if (e <= a) e += 1440; return [a, e]; };

function shiftSheet(uid, d, sid, list, editId = null, pre = null) {
  const p = person(uid);
  const cur = list.find((x) => x.id === editId);
  openSheet(`<div class="row between"><h2>${esc(p.prenom)} · ${esc(shortDate(d))}</h2><button class="btn ghost small" data-close>Fermer</button></div>
    ${list.length ? `<div class="list">${list.map((x) => `<div class="shift"><span><b>${hm(x.debut)}–${hm(x.fin)}</b> ${esc(siteName(x.site_id))}${x.poste ? ` · <span class="mute">${esc(x.poste)}</span>` : ""}</span>
      ${x.readonly || (!isBoss() && x.site_id !== me.site_id) ? `<span class="mute">géré par ${esc(siteName(x.site_id))}</span>` : `<span class="row"><button type="button" class="btn ghost small" data-edit="${x.id}">Modifier</button><button type="button" class="btn danger small" data-del="${x.id}">Retirer</button></span>`}</div>`).join("")}</div>` : ""}
    <h3>${cur ? `Modifier le créneau de ${hm(cur.debut)}` : list.length ? "Ajouter un autre créneau" : "Nouveau créneau"}</h3>
    <form id="sf" class="list">
      <label class="f">Boutique<select name="site_id">${sites.filter((x) => isMgr() && (isBoss() || x.id === me.site_id)).map((x) => `<option value="${x.id}" ${x.id === (cur?.site_id || sid) ? "selected" : ""}>${esc(siteName(x.id))}</option>`).join("")}</select></label>
      <div class="chips">${SLOTS.map(([a, c]) => `<button type="button" class="chip add" data-slot="${a}|${c}">${a}–${c}</button>`).join("")}</div>
      <div class="grid2"><label class="f">Début<input type="time" name="debut" value="${hm(cur?.debut) || pre?.debut || "11:00"}" required></label>
      <label class="f">Fin<input type="time" name="fin" value="${hm(cur?.fin) || pre?.fin || "17:00"}" required></label></div>
      <label class="f">Poste<input name="poste" value="${esc(cur?.poste || "")}" placeholder="ex. Comptoir, Préparation"></label>
      <div class="row"><button class="btn">${cur ? "Enregistrer" : "Ajouter ce créneau"}</button>${cur ? `<button type="button" class="btn ghost" data-new>Annuler la modification</button>` : ""}</div>
    </form>`, (panel) => {
    const f = panel.querySelector("#sf");
    panel.querySelectorAll("[data-slot]").forEach((b) => (b.onclick = () => { const [a, c] = b.dataset.slot.split("|"); f.debut.value = a; f.fin.value = c; }));
    panel.querySelectorAll("[data-edit]").forEach((b) => (b.onclick = () => shiftSheet(uid, d, sid, list, b.dataset.edit)));
    panel.querySelector("[data-new]")?.addEventListener("click", () => shiftSheet(uid, d, sid, list));
    panel.querySelectorAll("[data-del]").forEach((b) => (b.onclick = async () => { await run(() => api.deleteShift(b.dataset.del), "Créneau retiré"); closeSheet(); render(); }));
    f.onsubmit = async (e) => {
      e.preventDefault();
      const row = { ...(cur ? { id: cur.id } : {}), user_id: uid, work_date: d, ...formData(f) };
      const [a, c] = span(row);
      const clash = list.find((x) => x.id !== cur?.id && (([xa, xc]) => a < xc && xa < c)(span(x)));
      if (clash) return toast(`Chevauche le créneau ${hm(clash.debut)}–${hm(clash.fin)} à ${siteName(clash.site_id)}`);
      await run(() => api.saveShift(row), "Planning mis à jour"); closeSheet(); render();
    };
  });
}

/* ---------------- Messages ---------------- */
function msgItem(m) {
  // Les messages de l'Administrateur (mises à jour…) ne partent qu'aux patrons : on l'affiche clairement.
  const kind = m.kind === "general" && /Administrateur/.test(m.sender_nom || "") ? "Aux patrons"
    : { general: "À toute l'équipe", individuel: "Pour toi", dispo: "Remplacement", systeme: "Info" }[m.kind];
  const dispo = m.kind === "dispo"
    ? (m.pourvu_par ? `<p>${tag(m.pourvu_par === me.id ? ["Confirmé : c'est toi qui remplaces", "ok"] : ["Déjà pris · plus disponible", "no"])}</p><p class="mute">Ce remplacement a été confirmé avec quelqu'un d'autre. Merci quand même !</p>`
      : m.reponse ? `<p>Ta réponse : ${tag(m.reponse === "oui" ? ["Disponible", "ok"] : ["Pas disponible", "no"])}</p>`
      : `<div class="row"><button class="btn small" data-act="dispo" data-id="${m.id}" data-r="oui">Oui, je suis dispo</button><button class="btn ghost small" data-act="dispo" data-id="${m.id}" data-r="non">Non</button></div>`) : "";
  return `<article class="item${m.read_at ? "" : " unread"}"><div class="row between"><h3>${esc(m.titre)}</h3>${tag([kind, m.kind === "dispo" ? "wait" : "info"])}</div>
    ${m.corps ? `<p class="pre">${esc(m.corps)}</p>` : ""}${dispo}
    <div class="row between"><p class="meta">${m.sender_nom ? "De " + esc(m.sender_nom) + " · " : ""}${esc(ago(m.created_at))}</p>
    <div class="row">${m.sender_id && m.sender_id !== me.id && ["individuel", "general", "systeme"].includes(m.kind)
      ? `<button class="btn small" data-act="reply" data-u="${m.sender_id}" data-t="${esc(m.titre)}">Répondre</button>` : ""}
    ${m.kind === "dispo" && !m.reponse && !m.pourvu_par ? "" : `<button class="btn ghost small" data-act="hidemsg" data-id="${m.id}">Supprimer</button>`}</div></div></article>`;
}
const dispoActions = () => ({
  dispo: async (b) => { await run(() => api.answerDispo(b.dataset.id, b.dataset.r), "Réponse envoyée").catch(() => {}); render(); },
  hidemsg: async (b) => { await run(() => api.hideMessage(b.dataset.id), "Message supprimé"); render(); refreshBadges(); },
  reply: (b) => { const t = b.dataset.t.replace(/^Réponse : /, ""); composeSheet("un", { user: b.dataset.u, titre: t.startsWith("Re : ") ? t : "Re : " + t }); },
});

async function viewMessages(main) {
  const tab = state.msgTab || (isMgr() ? "envoyer" : "recus");
  const seg = `<div class="seg">${[["envoyer", "Envoyer"], ["envoyes", "Envoyés"], ["recus", "Reçus"]]
    .map(([k, l]) => `<button data-act="tab" data-k="${k}" aria-pressed="${tab === k}">${l}</button>`).join("")}</div>`;
  const nav = { tab: (b) => { state.msgTab = b.dataset.k; render(); } };

  if (tab === "recus") {
    const inbox = await api.inbox();
    main.innerHTML = `${seg}<h1>Mes messages</h1><section class="list">${inbox.map(msgItem).join("") || `<div class="empty">Aucun message pour l'instant.</div>`}</section>`;
    actions(main, { ...nav, ...dispoActions() });
    const unreadIds = inbox.filter((m) => !m.read_at && m.kind !== "dispo").map((m) => m.id);
    if (unreadIds.length) setTimeout(async () => { for (const id of unreadIds) await api.markRead(id); refreshBadges(); }, 1500);
    return;
  }
  if (tab === "envoyer" && isAdmin()) {
    main.innerHTML = `${seg}<h1>Envoyer un message</h1>
      <p class="mute">Compte administrateur : les patrons reçoivent le message et une notification, et peuvent te répondre.</p>
      <section class="grid2">
        <button class="card hero" data-act="c" data-k="patron" style="text-align:left;cursor:pointer"><h3>À tous les patrons</h3><p class="mute">Infos de mise à jour, maintenance…</p></button>
        <button class="card" data-act="c" data-k="un" style="text-align:left;cursor:pointer"><h3>À une personne</h3><p class="mute">Un patron, ou quelqu'un qui t'a écrit.</p></button>
      </section>`;
    return actions(main, { ...nav, c: (b) => composeSheet(b.dataset.k) });
  }
  if (tab === "envoyer" && !isMgr()) {
    main.innerHTML = `${seg}<h1>Envoyer un message</h1>
      <p class="mute">Ton message arrive dans l'appli du destinataire. Il est prévenu sur son téléphone.</p>
      <section class="grid2">
        <button class="card" data-act="c" data-k="responsable" style="text-align:left;cursor:pointer"><h3>À mon responsable</h3><p class="mute">Le responsable de ${esc(siteName(me.site_id))}.</p></button>
        <button class="card" data-act="c" data-k="patron" style="text-align:left;cursor:pointer"><h3>Au patron</h3><p class="mute">Directement à la direction.</p></button>
      </section>`;
    return actions(main, { ...nav, c: (b) => composeSheet(b.dataset.k) });
  }
  if (tab === "envoyer") {
    main.innerHTML = `${seg}<h1>Envoyer un message</h1>
      <p class="mute">Le message arrive dans l'appli de chaque destinataire${me.role === "patron" ? ", dans la boutique choisie en haut" : ""}.</p>
      <section class="grid2">
        <button class="card" data-act="c" data-k="un" style="text-align:left;cursor:pointer"><h3>À une personne</h3><p class="mute">Message individuel${me.role === "patron" ? ", à un employé, un responsable ou un autre patron" : ", à quelqu'un de ta boutique ou au patron"}.</p></button>
        <button class="card" data-act="c" data-k="site" style="text-align:left;cursor:pointer"><h3>À toute l'équipe</h3><p class="mute">${curSite() ? "Tous les employés de " + esc(siteName(curSite())) : "Tous les employés des 3 boutiques"}.</p></button>
        <button class="card hero" data-act="c" data-k="libres" style="text-align:left;cursor:pointer"><h3>Trouver un remplaçant</h3><p class="mute">À tous ceux qui sont libres à une date et un horaire donnés. Ils répondent oui ou non.</p></button>
      </section>`;
    return actions(main, { ...nav, c: (b) => composeSheet(b.dataset.k) });
  }
  // Chacun ne voit que les messages qu'il a lui-même envoyés.
  const cts = await api.contacts().catch(() => []);
  const who = (id) => { const c = cts.find((x) => x.id === id); return c ? `${c.prenom}${c.nom ? " " + c.nom : ""}` : pname(id); };
  const sent = (await api.sent()).filter((m) => m.sender_id === me.id);
  main.innerHTML = `${seg}<h1>Messages envoyés</h1><section class="list">${sent.map((m) => {
    const r = m.recipients || [], lus = r.filter((x) => x.read_at).length, oui = r.filter((x) => x.reponse === "oui");
    return `<article class="item"><div class="row between"><h3>${esc(m.titre)}</h3>${tag([{ general: "Équipe", individuel: "Individuel", dispo: "Remplacement" }[m.kind] || m.kind, "info"])}</div>
      ${m.corps ? `<p class="pre">${esc(m.corps)}</p>` : ""}
      <p class="meta">${esc(ago(m.created_at))} · ${r.length} destinataire(s) · ${lus} lu(s)${m.kind === "individuel" && r[0] ? " · pour " + r.map((x) => esc(who(x.user_id))).join(", ") : ""}</p>
      ${r.length > 1 ? (() => { // Qui a lu / qui n'a pas lu (demande de Séphora via le Copilote #11)
        const byName = (a, b) => who(a.user_id).localeCompare(who(b.user_id)), lu = r.filter((x) => x.read_at).sort(byName), pas = r.filter((x) => !x.read_at).sort(byName);
        return `<details class="readers"><summary>Voir qui l'a lu</summary>
          <p><b>Lu (${lu.length})</b> : ${lu.map((x) => `${esc(who(x.user_id))} <span class="mute">(${esc(ago(x.read_at))})</span>`).join(", ") || "<span class='mute'>personne pour l'instant</span>"}</p>
          <p><b>Pas encore lu (${pas.length})</b> : ${pas.map((x) => esc(who(x.user_id))).join(", ") || "<span class='mute'>tout le monde l'a lu</span>"}</p></details>`; })() : ""}
      ${m.kind === "dispo" ? (m.pourvu_par ? `<p>${tag([`Pourvu : ${pname(m.pourvu_par)}`, "ok"])}</p>`
        : `<p><b>Disponibles${m.ref_date ? " le " + esc(shortDate(m.ref_date)) : ""} :</b> ${oui.length ? "" : "<span class='mute'>pas encore de réponse positive</span>"}</p>
          ${oui.map((x) => `<div class="shift"><span>${esc(pname(x.user_id))}</span>${isMgr() ? `<button class="btn small" data-act="dconf" data-id="${m.id}" data-u="${x.user_id}">Confirmer</button>` : ""}</div>`).join("")}`) : ""}
      <div class="row" style="justify-content:flex-end"><button class="btn ghost small" data-act="hidesent" data-id="${m.id}">Supprimer</button></div>
    </article>`; }).join("") || `<div class="empty">Aucun message envoyé.</div>`}</section>
    ${sent.length ? `<p class="mute">« Supprimer » retire le message de ta liste seulement : les destinataires le gardent.</p>` : ""}`;
  actions(main, { ...nav, hidesent: async (b) => { await run(() => api.hideSent(b.dataset.id), "Message retiré de ta liste"); render(); },
    dconf: (b) => { const m = sent.find((x) => x.id === b.dataset.id); if (m) confirmDispoSheet(m, b.dataset.u, sent); } });
}

// Confirmer un volontaire : choisir la boutique et l'horaire (pré-remplis), le créneau est ajouté au planning.
async function confirmDispoSheet(m, uid, sent) {
  const parent = m.parent_id ? sent.find((x) => x.id === m.parent_id) : null;
  const site0 = (parent ? parent.dispo_site || parent.site_id : m.dispo_site) || people.find((p) => p.id === uid)?.site_id || m.site_id;
  const own = (await api.shifts(null, m.ref_date, m.ref_date).catch(() => [])).filter((s) => s.user_id === uid);
  const allowed = sites.filter((s) => me.role !== "responsable" || s.id === me.site_id);
  openSheet(`<div class="row between"><h2>Confirmer ${esc(pname(uid))}</h2><button class="btn ghost small" data-close>Fermer</button></div>
    <form id="dcf" class="list">
      <p class="mute">Remplacement du ${esc(longDate(m.ref_date))}.${own.length ? ` ${esc(pname(uid))} travaille déjà ${own.map((s) => hm(s.debut) + "–" + hm(s.fin) + " (" + esc(siteName(s.site_id)) + ")").join(", ")} : ajuste l'horaire si besoin.` : ""}</p>
      <label class="f">Boutique<select name="site">${allowed.map((s) => `<option value="${s.id}" ${s.id === site0 ? "selected" : ""}>${esc(siteName(s.id))}</option>`).join("")}</select></label>
      <div class="grid2"><label class="f">De<input type="time" name="debut" required value="${hm(m.slot_debut)}"></label><label class="f">À<input type="time" name="fin" required value="${hm(m.slot_fin)}"></label></div>
      <button class="btn">Confirmer et ajouter au planning</button>
      <p class="mute">${esc(pname(uid))} reçoit la confirmation ; les autres sollicités sont prévenus que c'est pourvu.</p></form>`, (p) => {
    const f = p.querySelector("#dcf");
    f.onsubmit = async (e) => {
      e.preventDefault();
      await run(() => api.dispoConfirm(m.id, uid, f.site.value, f.debut.value, f.fin.value), "Remplacement confirmé");
      closeSheet(); render();
    };
  });
}

async function composeSheet(kind, pre = {}) {
  const site = curSite();
  let ppl = [];
  if (kind === "un") {
    try { ppl = await api.contacts(); } catch (e) { return toast(e.message); }
    // Patron sur une boutique : ses contacts de cette boutique, plus les patrons et la personne à qui il répond.
    if (pre.admin) ppl = ppl.filter((p) => p.id === pre.user);
  }
  const scope = me.role === "patron"
    ? `<label class="f">Boutique<select name="site"><option value="">Les 3 boutiques</option>${sites.map((s) => `<option value="${s.id}" ${s.id === site ? "selected" : ""}>${esc(siteName(s.id))}</option>`).join("")}</select></label>` : "";
  const tmr = ymd(addDays(new Date(), 1));
  const title = { un: pre.admin ? "Contacter l'Administrateur" : pre.user ? "Répondre" : "Message à une personne", site: "Message à toute l'équipe", libres: "Trouver un remplaçant",
    responsable: "Message à mon responsable", patron: isAdmin() ? "Message à tous les patrons" : "Message au patron" }[kind];
  openSheet(`<div class="row between"><h2>${title}</h2><button class="btn ghost small" data-close>Fermer</button></div>
    <form id="cf" class="list">
      ${kind === "un" ? (ppl.length ? `<label class="f">Destinataire${peopleSelect({ name: "user", list: ppl, first: site || me.site_id, selected: pre.user || "", required: true, bosses: "first", placeholder: ppl.length > 1 && !pre.user ? "Choisir…" : "" })}</label>`
          : `<p>${tag(["Personne à qui écrire pour l'instant", "wait"])}</p>`) : ["site", "libres"].includes(kind) ? scope : ""}
      ${kind === "libres" ? `<label class="f">Date à remplacer<input type="date" name="date" value="${tmr}" min="${today()}" required></label>
        <div class="grid2"><label class="f">De<input type="time" name="debut"></label><label class="f">À<input type="time" name="fin"></label></div>
        <p class="mute" style="margin:0">Avec un horaire, ceux qui travaillent ce jour-là mais sont libres au moins 2 h d'affilée sur ce créneau sont aussi prévenus. À Lille et Roubaix, si tout le monde répond Non, la demande part automatiquement à l'autre boutique.</p>
        <div id="free" class="mute">Recherche…</div>` : ""}
      <label class="f">Titre<input name="titre" required maxlength="120" value="${esc(pre.titre || "")}"></label>
      <label class="f">Message<textarea name="corps"></textarea></label>
      <button class="btn" id="send">Envoyer</button>
    </form>`, (panel) => {
    const f = panel.querySelector("#cf");
    if (kind === "libres") {
      const upd = async () => {
        const d = f.date.value; if (!d) return;
        const deb = f.debut.value, fin = f.fin.value, slot = deb && fin;
        const free = await api.free(d, f.site ? f.site.value || null : null, slot ? deb : null, slot ? fin : null);
        const who = (p) => esc(p.prenom) + (me.role === "patron" && !(f.site && f.site.value) ? " (" + esc(siteName(p.site_id)) + ")" : "")
          + (p.libre && !(p.libre.windows.length === 1 && p.libre.windows[0].min === p.libre.slot)
            ? ` <span class="mute">· libre ${p.libre.windows.filter((w) => w.min >= 30).map((w) => w.de + "–" + w.a).join(", ")}</span>` : "");
        panel.querySelector("#free").innerHTML = free.length
          ? `<b>${free.length} personne(s) ${slot ? `libres de ${esc(deb)} à ${esc(fin)}` : "ne travaillent pas ce jour-là"} :</b> ${free.map(who).join(", ")}`
          : slot ? "Tout le monde travaille déjà sur ce créneau ou est absent." : "Tout le monde est déjà au planning ou absent ce jour-là.";
        panel.querySelector("#send").disabled = !free.length;
        panel.querySelector("#send").textContent = `Envoyer à ${free.length} personne(s)`;
        const h = (t) => t.replace(":", "h").replace(/h00$/, "h");
        f.titre.value = `Dispo le ${shortDate(d)}${slot ? ` de ${h(deb)} à ${h(fin)}` : ""} ?`;
        f.corps.value = `Bonjour, nous cherchons quelqu'un pour un remplacement le ${longDate(d)}${slot ? `, de ${h(deb)} à ${h(fin)}` : ""}. Réponds Oui ou Non directement dans l'appli. Merci !`;
      };
      f.date.onchange = upd; f.debut.onchange = upd; f.fin.onchange = upd; if (f.site) f.site.onchange = upd; upd();
    }
    f.onsubmit = async (e) => {
      e.preventDefault();
      const d = formData(f);
      const cible = kind === "site" && me.role === "patron" && !d.site ? "tous" : kind;
      const n = await run(() => api.sendMessage({ cible, titre: d.titre, corps: d.corps, user: d.user, site: d.site || (me.role === "patron" ? null : me.site_id), date: d.date,
        debut: d.debut && d.fin ? d.debut : null, fin: d.debut && d.fin ? d.fin : null }));
      toast(`Envoyé à ${n} personne(s)`); closeSheet(); state.msgTab = "envoyes"; if (view === "messages") render();
    };
  });
}

/* ---------------- Demandes & absences ---------------- */
function requestSheet() {
  openSheet(`<div class="row between"><h2>Nouvelle demande</h2><button class="btn ghost small" data-close>Fermer</button></div>
    <form id="rf" class="list">
      <label class="f">Type<select name="categorie">${Object.entries(CAT).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></label>
      <label class="f">Pour<select name="destinataire"><option value="responsable">Mon responsable (et le patron)</option><option value="patron">Le patron uniquement</option></select></label>
      <label class="f">Sujet<input name="sujet" required maxlength="120" placeholder="ex. T-shirt taille M"></label>
      <label class="f">Détails<textarea name="details" placeholder="Explique ta demande ou le problème rencontré"></textarea></label>
      <button class="btn">Envoyer la demande</button></form>`, (p) => {
    p.querySelector("#rf").onsubmit = async (e) => { e.preventDefault(); await run(() => api.createRequest(formData(e.target)), "Demande envoyée"); closeSheet(); render(); };
  });
}
function absenceSheet() {
  openSheet(`<div class="row between"><h2>Demande d'absence</h2><button class="btn ghost small" data-close>Fermer</button></div>
    <form id="af" class="list">
      <label class="f">Type<select name="type"><option value="conge">Congé</option><option value="absence">Absence ponctuelle</option></select></label>
      <div class="grid2"><label class="f">Du<input type="date" name="date_debut" min="${today()}" required></label><label class="f">Au<input type="date" name="date_fin" min="${today()}" required></label></div>
      <label class="f">Motif<textarea name="motif" placeholder="Facultatif"></textarea></label>
      <button class="btn">Envoyer à mon responsable</button></form>`, (p) => {
    const f = p.querySelector("#af");
    f.date_debut.onchange = () => { if (!f.date_fin.value || f.date_fin.value < f.date_debut.value) f.date_fin.value = f.date_debut.value; f.date_fin.min = f.date_debut.value; };
    f.onsubmit = async (e) => { e.preventDefault(); await run(() => api.createAbsence(formData(f)), "Demande envoyée"); closeSheet(); render(); };
  });
}
function sickSheet() {
  const site = sites.find((s) => s.id === me.site_id) || {};
  const to = site.email_arrets || "";
  openSheet(`<div class="row between"><h2>Envoyer un arrêt maladie</h2><button class="btn ghost small" data-close>Fermer</button></div>
    <form id="mf" class="list">
      <div class="grid2"><label class="f">Du<input type="date" name="date_debut" value="${today()}" required></label><label class="f">Au<input type="date" name="date_fin" value="${today()}" required></label></div>
      <p class="mute">Ton appli mail va s'ouvrir avec l'adresse, l'objet et le message déjà remplis. Il te reste à joindre la photo ou le PDF de ton arrêt, puis à envoyer.</p>
      ${to ? `<p>Adresse : <b>${esc(to)}</b></p>` : `<p>${tag(["Adresse pas encore réglée", "wait"])} <span class="mute">Préviens ton responsable : le patron doit la renseigner dans Équipe.</span></p>`}
      <button class="btn" ${to ? "" : "disabled"}>Ouvrir mon mail</button></form>`, (p) => {
    const f = p.querySelector("#mf");
    f.onsubmit = async (e) => {
      e.preventDefault();
      const d = formData(f);
      if (d.date_fin < d.date_debut) return toast("La date de fin est avant la date de début");
      const nom = `${me.prenom}${me.nom ? " " + me.nom : ""}`;
      const subject = `Arrêt maladie – ${nom} – ${site.nom}`;
      const body = `Bonjour,\n\nVeuillez trouver ci-joint mon arrêt maladie du ${numDate(d.date_debut)} au ${numDate(d.date_fin)}.\n\n${nom}\n${site.nom}\nCode employé : ${me.code}\n\nCordialement`;
      try { await api.createAbsence({ type: "maladie", date_debut: d.date_debut, date_fin: d.date_fin, motif: "Arrêt envoyé par mail" }); } catch {}
      location.href = `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
      closeSheet();
      toast("Mail préparé : joins ton arrêt puis envoie-le");
      render();
    };
  });
}

async function viewDemandes(main) {
  const [rq, ab] = await Promise.all([api.requests(), api.absences()]);
  const mineBtns = `<section class="grid2"><button class="btn mint" data-act="rq">Faire une demande</button><button class="btn mint" data-act="ab">Demander une absence</button><button class="btn mint" data-act="sick">Envoyer un arrêt maladie</button></section>`;
  const base = { rq: requestSheet, ab: absenceSheet, sick: sickSheet };
  const myRq = rq.filter((r) => r.user_id === me.id), myAb = ab.filter((a) => a.user_id === me.id);
  const mineHtml = `<section class="list"><h2>Mes absences</h2>${myAb.map((a) => absItem(a, false)).join("") || `<div class="empty">Aucune demande d'absence.</div>`}</section>
    <section class="list"><h2>Mes demandes</h2>${myRq.map((r) => rqItem(r, false)).join("") || `<div class="empty">Aucune demande.</div>`}</section>`;
  if (!isMgr()) { main.innerHTML = `<h1>Demandes</h1>${mineBtns}${mineHtml}`; return actions(main, base); }

  const site = curSite(), inScope = (x) => (!site || x.site_id === site) && x.user_id !== me.id;
  const tab = state.dmTab;
  const abL = ab.filter(inScope).filter((a) => (tab === "traiter") === (a.statut === "en_attente"));
  const rqL = rq.filter(inScope).filter((r) => (tab === "traiter") === (r.statut !== "traitee"));
  main.innerHTML = `<div class="seg">${[["traiter", "À traiter"], ["historique", "Historique"]].concat(me.role === "responsable" ? [["moi", "Mes demandes"]] : [])
      .map(([k, l]) => `<button data-act="t" data-k="${k}" aria-pressed="${tab === k}">${l}</button>`).join("")}</div>
    ${tab === "moi" ? `<h1>Mes demandes</h1>${mineBtns}${mineHtml}` : `
    <h1>${tab === "traiter" ? "À traiter" : "Historique"}</h1>
    <section class="list"><h2>Absences et congés</h2>${abL.map((a) => absItem(a, true)).join("") || `<div class="empty">Rien ici.</div>`}</section>
    <section class="list"><h2>Demandes</h2>${rqL.map((r) => rqItem(r, true)).join("") || `<div class="empty">Rien ici.</div>`}</section>`}`;
  actions(main, {
    ...base,
    t: (b) => { state.dmTab = b.dataset.k; render(); },
    acc: (b) => decide(b.dataset.id, "acceptee"), ref: (b) => decide(b.dataset.id, "refusee"),
    ans: (b) => answerSheet(rq.find((r) => r.id === b.dataset.id)),
  });
}
const absItem = (a, mgr) => `<article class="item"><div class="row between"><h3>${esc(ABT[a.type])}${mgr ? " · " + esc(pname(a.user_id)) : ""}</h3>${tag(ABS[a.statut])}</div>
  <p>${a.date_debut === a.date_fin ? "Le " + esc(longDate(a.date_debut)) : `Du ${esc(numDate(a.date_debut))} au ${esc(numDate(a.date_fin))}`}${mgr && !curSite() ? ` · <span class="mute">${esc(siteName(a.site_id))}</span>` : ""}</p>
  ${a.motif ? `<p class="mute pre">${esc(a.motif)}</p>` : ""}${a.reponse ? `<p class="pre"><b>Réponse :</b> ${esc(a.reponse)}</p>` : ""}
  ${mgr && !isAdmin() && a.statut === "en_attente" ? `<div class="row"><button class="btn small" data-act="acc" data-id="${a.id}">Accepter</button><button class="btn danger small" data-act="ref" data-id="${a.id}">Refuser</button></div>` : ""}
  <p class="meta">${esc(ago(a.created_at))}</p></article>`;
const rqItem = (r, mgr) => `<article class="item"><div class="row between"><h3>${esc(r.sujet)}</h3>${tag(RQS[r.statut])}</div>
  <p class="meta">${esc(CAT[r.categorie])}${mgr ? " · " + esc(pname(r.user_id)) + (curSite() ? "" : " · " + esc(siteName(r.site_id))) : ""} · ${r.destinataire === "patron" ? "pour le patron" : "pour le responsable"} · ${esc(ago(r.created_at))}</p>
  ${r.details ? `<p class="pre">${esc(r.details)}</p>` : ""}${r.reponse ? `<p class="pre"><b>Réponse :</b> ${esc(r.reponse)}</p>` : ""}
  ${mgr && !isAdmin() ? `<div class="row"><button class="btn ghost small" data-act="ans" data-id="${r.id}">Répondre / changer le statut</button></div>` : ""}</article>`;

function decide(id, statut) {
  openSheet(`<h2>${statut === "acceptee" ? "Accepter" : "Refuser"} l'absence</h2>
    <form id="df" class="list"><label class="f">Message pour l'employé (facultatif)<textarea name="r"></textarea></label>
    <div class="row"><button class="btn ${statut === "refusee" ? "danger" : ""}">${statut === "acceptee" ? "Accepter" : "Refuser"}</button><button type="button" class="btn ghost" data-close>Annuler</button></div></form>`, (p) => {
    p.querySelector("#df").onsubmit = async (e) => { e.preventDefault(); await run(() => api.decideAbsence(id, statut, formData(e.target).r), "Réponse envoyée"); closeSheet(); render(); };
  });
}
function answerSheet(r) {
  openSheet(`<h2>${esc(r.sujet)}</h2><form id="qf" class="list">
    <label class="f">Statut<select name="statut">${Object.entries(RQS).map(([k, [l]]) => `<option value="${k}" ${k === r.statut ? "selected" : ""}>${l}</option>`).join("")}</select></label>
    <label class="f">Réponse (envoyée en message)<textarea name="reponse">${esc(r.reponse)}</textarea></label>
    <div class="row"><button class="btn">Enregistrer</button><button type="button" class="btn ghost" data-close>Annuler</button></div></form>`, (p) => {
    p.querySelector("#qf").onsubmit = async (e) => { e.preventDefault(); const d = formData(e.target); await run(() => api.answerRequest(r.id, d.statut, d.reponse), "Enregistré"); closeSheet(); render(); };
  });
}

/* ---------------- Équipe ---------------- */
async function viewEquipe(main) {
  people = await api.people(null);
  // Qui a activé les notifications (demande de Noufel via le Copilote #9) : visible patrons + admin seulement.
  const etats = isBoss() ? new Map((await api.notifEtats().catch(() => [])).map((x) => [x.user_id, x])) : null;
  const notif = etats ? new Set([...etats.values()].filter((x) => x.appareils > 0).map((x) => x.user_id)) : null;
  // Raison donnée par le téléphone de la personne à sa dernière ouverture de l'appli.
  const POURQUOI = { safari: "ouvre l'appli dans Safari, pas depuis l'icône de l'écran d'accueil", refuse: "notifications bloquées dans les réglages du téléphone", pas_demande: "n'a pas encore touché « Activer les notifications »", coupe: "les a coupées dans Paramètres", non_supporte: "téléphone ou navigateur trop ancien", erreur: "l'activation a échoué, la refaire depuis l'Accueil", actif: "téléphone d'origine plus relié, réactiver depuis l'Accueil" };
  const notifTag = (p) => { if (notif.has(p.id)) return tag(["🔔 Notifs activées", "ok"]); const e = etats.get(p.id); const why = e?.etat ? POURQUOI[e.etat] : "ne s'est pas reconnecté·e depuis la mise à jour"; return tag(["🔕 Notifs non activées", "wait"]) + (why ? ` <span class="mute">(${esc(why)})</span>` : ""); };
  const site = curSite();
  const list = site ? [site] : sites.map((s) => s.id);
  const order = { patron: 0, responsable: 1, employe: 2 };
  main.innerHTML = `<div class="row between"><h1>Équipe</h1><button class="btn" data-act="add">Ajouter une personne</button></div>
    <p class="mute">Chaque personne se connecte avec son code et son PIN. Toi seul·e vois les codes ; le PIN n'est montré qu'à la création.</p>
    ${notif ? `<p class="mute">🔔 = la personne a activé les notifications sur au moins un téléphone. 🔕 = elle ne reçoit pas les alertes (planning, messages, rappels) : demande-lui de toucher « Activer les notifications » sur son Accueil.</p>` : ""}
    ${list.map((sid) => { const ppl = people.filter((p) => p.site_id === sid && !p.supprime && p.role !== "admin").sort((a, b) => order[a.role] - order[b.role] || a.prenom.localeCompare(b.prenom));
      return `<section class="list"><h2>${esc(siteName(sid))} <span class="mute">· ${ppl.filter((p) => p.actif && p.role === "employe").length} employé·e·s${notif ? ` · 🔔 ${ppl.filter((p) => p.actif && notif.has(p.id)).length}/${ppl.filter((p) => p.actif).length} notifs activées` : ""}</span></h2>
      <table class="data stack"><thead><tr><th>Nom</th><th>Rôle</th><th>Code</th><th></th></tr></thead><tbody>
      ${ppl.map((p) => { const can = p.id !== me.id && (isBoss() || p.role === "employe");
        return `<tr><td><b>${esc(p.prenom)} ${esc(p.nom)}</b>${p.actif ? "" : " " + tag(["Désactivé", "no"])}${notif && p.actif ? " " + notifTag(p) : ""}</td><td>${esc(ROLE[p.role])}</td><td><code>${esc(p.code)}</code></td>
        <td>${can ? `<div class="row"><button class="btn ghost small" data-act="pin" data-id="${p.id}">Nouveau PIN</button>
          <button class="btn ${p.actif ? "danger" : "mint"} small" data-act="act" data-id="${p.id}" data-v="${p.actif ? 0 : 1}">${p.actif ? "Désactiver" : "Réactiver"}</button>
          <button class="btn ghost small" data-act="del" data-id="${p.id}">Supprimer</button></div>` : ""}</td></tr>`; }).join("")}
      </tbody></table></section>`; }).join("")}
    ${me.role === "patron" ? `<section class="card"><h2>Adresse des arrêts maladie</h2><p class="mute">Le bouton « arrêt maladie » des employés ouvre un mail vers cette adresse.</p>
      <form id="ef" class="list">${sites.map((s) => `<label class="f">${esc(s.nom)}<input type="email" name="${s.id}" value="${esc(s.email_arrets)}" placeholder="ex. rh@bubbleice.fr"></label>`).join("")}
      <button class="btn">Enregistrer les adresses</button></form></section>` : ""}`;
  main.querySelector("#ef")?.addEventListener("submit", async (e) => {
    e.preventDefault(); const d = formData(e.target);
    await run(async () => { for (const s of sites) if ((s.email_arrets || "") !== d[s.id]) await api.updateSite(s.id, { email_arrets: d[s.id].trim() }); }, "Adresses enregistrées");
    sites = await api.sites();
  });
  actions(main, {
    add: addPersonSheet,
    pin: async (b) => { const r = await run(() => api.resetPin(b.dataset.id)); showCode(r, `Nouveau PIN pour ${pname(b.dataset.id)}`); },
    act: async (b) => { await run(() => api.setActive(b.dataset.id, b.dataset.v === "1"), b.dataset.v === "1" ? "Compte réactivé" : "Compte désactivé"); render(); },
    del: (b) => deletePersonSheet(b.dataset.id),
  });
}
function deletePersonSheet(id) {
  const n = pname(id);
  openSheet(`<h2>Supprimer le compte de ${esc(n)} ?</h2>
    <p>${esc(n)} est déconnecté·e tout de suite, ne peut plus se connecter et disparaît de l'Équipe, des listes de messages et du planning à venir.</p>
    <p><b>Ses heures déjà faites sont gardées</b> : elles restent dans « Feuille du jour », « Mensuel » et les PDF, pour la paie. Ses anciens messages et demandes restent aussi.</p>
    <p class="mute">On ne peut pas annuler. Pour une absence ou une pause, utilise plutôt « Désactiver » : le compte peut être réactivé.</p>
    <div class="row"><button class="btn danger" id="delok">Oui, supprimer</button><button type="button" class="btn ghost" data-close>Annuler</button></div>`, (p) => {
    p.querySelector("#delok").onclick = async (e) => {
      e.target.disabled = true;
      try { await run(() => api.deletePerson(id), `Compte de ${n} supprimé`); closeSheet(); people = await api.people(null); render(); }
      catch { e.target.disabled = false; }
    };
  });
}
function addPersonSheet() {
  const site = curSite() || "roubaix";
  openSheet(`<div class="row between"><h2>Ajouter une personne</h2><button class="btn ghost small" data-close>Fermer</button></div>
    <form id="pf" class="list">
      <div class="grid2"><label class="f">Prénom<input name="prenom" required></label><label class="f">Nom<input name="nom"></label></div>
      ${isBoss() ? `<label class="f">Boutique<select name="site_id">${sites.map((s) => `<option value="${s.id}" ${s.id === site ? "selected" : ""}>${esc(siteName(s.id))}</option>`).join("")}</select></label>
      <label class="f">Rôle<select name="role"><option value="employe">Employé·e</option><option value="responsable">Responsable</option><option value="patron">Patron (mêmes droits que toi, 3 boutiques)</option></select></label>` : ""}
      <button class="btn">Créer le code d'accès</button></form>`, (p) => {
    p.querySelector("#pf").onsubmit = async (e) => {
      e.preventDefault();
      const d = { role: "employe", site_id: me.site_id, ...formData(e.target) };
      const r = await run(() => api.createPerson(d));
      people = await api.people(null);
      showCode(r, `${d.prenom} est ajouté·e`);
      render();
    };
  });
}

/* ---------------- Copilote autonome ----------------
   Demandes d'amélioration de l'appli, traitées automatiquement par Claude (réveil immédiat à l'envoi, relevé de secours toutes les 15 min).
   Phase de test : onglet visible seulement pour les rôles de copilote_config.roles (aujourd'hui : l'administrateur). */
const COPI_NAT = { modification: "Demander une modification", fonctionnalite: "Demander une nouvelle fonctionnalité", erreur: "Signaler une erreur à corriger", aide: "Demander de l'aide à propos de l'appli" };
const COPI_ST = { en_attente: ["En attente", "wait"], en_cours: ["Modification en cours", "info"], traitee: ["Traitée", "ok"], envoyee_rahim: ["Envoyée à Rahim", "info"] };
let copiShots = [], copiTutoThisVisit = false;
function copiloteTuto(auto) {
  openTuto(false, { cards: COPILOTE_CARDS, finale: ["Ok j'ai compris, ne me le montre plus", "Affiche-le moi la prochaine fois !"],
    onNever: () => api.markCopiloteTuto(), onClose: () => { if (auto) copiTutoThisVisit = true; } });
}
// Capture d'écran → image JPEG allégée (1600 px max) pour l'envoi.
function shrinkImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const k = Math.min(1, 1600 / Math.max(img.width, img.height));
      const c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      let q = 0.8, d = c.toDataURL("image/jpeg", q);
      while (d.length > 1400000 && q > 0.3) { q -= 0.15; d = c.toDataURL("image/jpeg", q); }
      d.length > 1400000 ? reject(new Error("Image trop lourde")) : resolve(d);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Image illisible")); };
    img.src = url;
  });
}
async function viewCopilote(main) {
  if (!copiOn) { location.hash = "#accueil"; return; }
  if (!copiTutoThisVisit && !(await api.copiloteTutoSeen())) { copiTutoThisVisit = true; copiloteTuto(true); }
  const list = await api.copiloteList();
  const draw = () => {
    const shots = main.querySelector("#cshots");
    if (shots) shots.innerHTML = copiShots.map((d, k) => `<figure class="cshot"><img src="${d}" alt="Capture ${k + 1}"><button type="button" class="btn danger small" data-act="rmshot" data-k="${k}">Retirer</button></figure>`).join("")
      + (copiShots.length < 3 ? `<label class="btn ghost small cadd">+ Ajouter une capture<input type="file" accept="image/*" id="cfile" hidden></label>` : "");
  };
  main.innerHTML = `<div class="row between"><h1>Copilote autonome</h1><button class="btn ghost small" data-act="help">Comment ça marche ?</button></div>
    <p class="mute">Une demande claire = un résultat rapide. Ta demande part tout de suite et le travail démarre en général en quelques minutes ; tu reçois une notification à chaque étape.</p>
    <form id="cf" class="list card">
      <label class="f">Nature de la demande<select name="nature" required><option value="">Choisis…</option>${Object.entries(COPI_NAT).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join("")}</select></label>
      <label class="f">Titre de la demande<input name="titre" required minlength="3" maxlength="120" placeholder="Ex. : Ajouter une colonne Desserts dans Heures"></label>
      <label class="f">Explique en détail<textarea name="corps" required minlength="10" maxlength="4000" rows="7" placeholder="Où (quel onglet, quel bouton) ? Que se passe-t-il aujourd'hui ? Que voudrais-tu à la place ?"></textarea></label>
      <div class="f"><span class="flab">Captures d'écran (facultatif, 3 maximum)</span><div id="cshots" class="cshots"></div></div>
      <button class="btn abra" style="justify-self:center">✨ Abracadabra ✨</button>
    </form>
    <section class="list"><h2>Mes demandes envoyées</h2>${list.map((r) => `<article class="item"><div class="row between"><h3>${esc(r.titre)}</h3>${tag(COPI_ST[r.statut] || [r.statut, "info"])}</div>
      <p class="meta">${esc(COPI_NAT[r.nature] || "")} · ${esc(ago(r.created_at))}${r.nb_captures ? ` · 📎 ${r.nb_captures} capture${r.nb_captures > 1 ? "s" : ""}` : ""}</p>
      <p class="pre">${esc(r.corps)}</p>${r.reponse ? `<p class="pre"><b>Réponse du Copilote :</b> ${esc(r.reponse)}</p>` : ""}</article>`).join("") || `<div class="empty">Aucune demande pour l'instant.</div>`}</section>`;
  draw();
  main.onchange = async (e) => {
    if (e.target.id !== "cfile" || !e.target.files?.[0]) return;
    try { copiShots.push(await shrinkImage(e.target.files[0])); } catch (err) { toast(err.message); }
    draw();
  };
  main.querySelector("#cf").onsubmit = async (e) => {
    e.preventDefault();
    const f = formData(e.target);
    await run(() => api.copiloteSend({ nature: f.nature, titre: f.titre.trim(), corps: f.corps.trim(), captures: copiShots }), "Demande envoyée ✨");
    copiShots = []; typing = false; render();
  };
  actions(main, {
    help: () => copiloteTuto(false),
    rmshot: (b) => { copiShots.splice(+b.dataset.k, 1); draw(); },
  });
}

const VIEWS = { ca: viewCA, copilote: viewCopilote, stats: viewStats, fiche: viewFiche, accueil: viewAccueil, heures: viewHeures, planning: viewPlanning, messages: viewMessages, demandes: viewDemandes, equipe: viewEquipe };

/* ---------------- Mise à jour automatique ----------------
   À chaque ouverture et à chaque retour au premier plan, l'appli demande la version en ligne (version.json).
   Si elle diffère de la version chargée, elle se recharge toute seule (une seule tentative par version). */
const APP_VERSION = "2026-12-31.1"; // garder identique à version.json
let swReg = null, pendingVersion = null;
// Saisie en cours : un formulaire ouvert, un champ actif ou un champ modifié sur la page.
let typing = false;
document.addEventListener("input", () => { typing = true; }, true);
const busy = () => !$sheet.hidden || typing || !!document.activeElement?.closest?.("input,textarea,select");
async function applyUpdate() {
  try { await swReg?.update(); const ks = await caches.keys(); await Promise.all(ks.map((k) => caches.delete(k))); } catch {}
  location.reload();
}
async function onlineVersion() {
  try { const r = await fetch(`version.json?t=${Date.now()}`, { cache: "no-store" }); return r.ok ? (await r.json()).version : null; } catch { return null; }
}
async function checkUpdate() {
  const v = await onlineVersion();
  if (!v || v === APP_VERSION) return;
  let tried = null; try { tried = sessionStorage.getItem("bubble-reload"); } catch {}
  if (tried === v) return; // une seule tentative par version, pour ne jamais boucler
  pendingVersion = v;
  // Jamais pendant une saisie : on attend qu'elle soit enregistrée ou fermée, et on propose le bouton.
  if (busy()) return showUpdateBar();
  try { sessionStorage.setItem("bubble-reload", v); } catch {}
  applyUpdate();
}
function showUpdateBar() {
  if (document.getElementById("updbar")) return;
  document.body.insertAdjacentHTML("beforeend", `<div id="updbar" role="status" style="position:fixed;left:12px;right:12px;bottom:calc(84px + var(--safe-b));z-index:25;
    background:var(--navy);color:#fff;border-radius:16px;padding:10px 12px;display:flex;gap:10px;align-items:center;justify-content:space-between;box-shadow:0 10px 30px #0006">
    <span>Nouvelle version disponible. Elle s'installera après ta saisie.</span><button class="btn small" id="updnow">Mettre à jour</button></div>`);
  document.getElementById("updnow").onclick = () => { if (busy() && !confirmLoss()) return; applyUpdate(); };
}
// Si une saisie est en cours, le bouton demande d'abord de l'enregistrer.
function confirmLoss() { toast("Enregistre ou ferme ta saisie d'abord"); return false; }
// Dès que la saisie est terminée (formulaire fermé ou page rechargée), la mise à jour en attente s'installe.
setInterval(() => { if (pendingVersion && !busy()) { try { sessionStorage.setItem("bubble-reload", pendingVersion); } catch {} applyUpdate(); } }, 3000);
if ("serviceWorker" in navigator) {
  try {
    if (window.top === window) navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then((r) => (swReg = r)).catch(() => {});
  } catch {}
}
checkUpdate();
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { checkUpdate(); if (me) refreshBadges().catch(() => {}); } });
window.addEventListener("pageshow", (e) => { if (e.persisted) checkUpdate(); });
setInterval(checkUpdate, 5 * 60 * 1000);
boot();
