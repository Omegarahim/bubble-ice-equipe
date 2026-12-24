// Chiffre d'affaires (demande Rahim 2026-12-19) : patrons et administrateur UNIQUEMENT.
// Aucun chiffre n'est écrit dans ce fichier ni gardé sur le téléphone : tout vient de la base,
// qui ne les renvoie qu'aux patrons et à l'administrateur (règle ca_read côté serveur).
import { ymd, parseYmd, addDays, mondayOf, esc, numDate } from "./util.js";

const ORDER = ["lille", "roubaix", "lens"];
// Couleur fixe par boutique (vérifiée daltonisme, clair et sombre). Jamais la couleur du rang.
const COLOR = { lille: "light-dark(#257de0,#338ced)", roubaix: "light-dark(#f47230,#e76624)", lens: "light-dark(#00b894,#00a888)" };
const ONE = "light-dark(#257de0,#338ced)";
const JOURS_C = ["Dim", "Lun", "Mar", "Mer", "Jeu", "Ven", "Sam"];
const JOURS_L = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const MOIS_C = ["janv", "févr", "mars", "avr", "mai", "juin", "juil", "août", "sept", "oct", "nov", "déc"];
const MOIS_L = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

const eur0 = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const eur2 = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const euro = (v) => eur0.format(Math.round(v || 0));
const euroC = (v) => eur2.format(v || 0);
const short = (v) => (v >= 10000 ? `${Math.round(v / 1000)} k€` : v >= 1000 ? `${(Math.round(v / 100) / 10).toString().replace(".", ",")} k€` : `${Math.round(v)} €`);
const pctTxt = (v) => (v === null || !isFinite(v) ? "" : `${v >= 0 ? "+" : "−"}${Math.abs(Math.round(v))} %`);
const num = (s) => { const v = parseFloat(String(s || "").replace(/\s/g, "").replace(",", ".")); return isFinite(v) ? Math.round(v * 100) / 100 : NaN; };
const ymOf = (d) => d.slice(0, 7);
const daysIn = (y, m) => new Date(y, m + 1, 0).getDate();
// Journée de travail : avant 6 h du matin, on est encore sur la soirée de la veille (fermeture jusqu'à 2 h).
export const businessDay = () => { const n = new Date(); return ymd(n.getHours() < 6 ? addDays(n, -1) : n); };

/* ---------------- Calculs ---------------- */
// Une ligne par jour : total, espèces, CB et détail par boutique (seulement les boutiques retenues).
export function byDay(rows, site) {
  const m = new Map();
  for (const r of rows) {
    if (site && r.site_id !== site) continue;
    const e = +r.especes || 0, c = +r.cb || 0;
    const d = m.get(r.jour) || { jour: r.jour, total: 0, especes: 0, cb: 0, per: {}, n: 0 };
    d.total += e + c; d.especes += e; d.cb += c; d.per[r.site_id] = (d.per[r.site_id] || 0) + e + c; d.n++;
    m.set(r.jour, d);
  }
  return m;
}
const sumRange = (days, from, to) => { let t = 0, n = 0; for (const d of days.values()) if (d.jour >= from && d.jour <= to) { t += d.total; n++; } return { t, n }; };

export function caStats(rows, site, now = businessDay()) {
  const days = byDay(rows, site), nd = parseYmd(now), y = nd.getFullYear(), m = nd.getMonth(), dd = nd.getDate();
  const mFrom = `${now.slice(0, 7)}-01`;
  const pm = new Date(y, m - 1, 1), pmFrom = ymd(pm), pmTo = ymd(new Date(y, m - 1, Math.min(dd, daysIn(pm.getFullYear(), pm.getMonth()))));
  const month = sumRange(days, mFrom, now), prevMonth = sumRange(days, pmFrom, pmTo);
  const year = sumRange(days, `${y}-01-01`, now), prevYear = sumRange(days, `${y - 1}-01-01`, `${y - 1}${now.slice(4)}`);
  const last30 = sumRange(days, ymd(addDays(nd, -29)), now);
  // Jour de la semaine moyen sur les 12 derniers mois.
  const from12 = ymd(addDays(nd, -364)), wd = Array.from({ length: 7 }, () => ({ t: 0, n: 0 }));
  for (const d of days.values()) if (d.jour >= from12 && d.jour <= now) { const w = parseYmd(d.jour).getDay(); wd[w].t += d.total; wd[w].n++; }
  const wdAvg = wd.map((x) => (x.n ? x.t / x.n : null));
  const bestWd = wdAvg.reduce((b, v, i) => (v !== null && wd[i].n >= 2 && (b === null || v > wdAvg[b]) ? i : b), null);
  // Meilleur mois : sur les 12 derniers mois complets ou en cours.
  const months = new Map();
  for (const d of days.values()) if (d.jour >= ymd(new Date(y, m - 11, 1)) && d.jour <= now) months.set(ymOf(d.jour), (months.get(ymOf(d.jour)) || 0) + d.total);
  const bestMonth = [...months.entries()].sort((a, b) => b[1] - a[1])[0] || null;
  let record = null; for (const d of days.values()) if (!record || d.total > record.total) record = d;
  const mes = [...days.values()].filter((d) => d.jour >= mFrom && d.jour <= now).reduce((a, d) => [a[0] + d.especes, a[1] + d.cb], [0, 0]);
  return { days, month, prevMonth, year, prevYear, last30, wdAvg, wdN: wd.map((x) => x.n), bestWd, bestMonth, record, mes, monthsCount: months.size,
    monthPct: prevMonth.t ? (month.t / prevMonth.t - 1) * 100 : null, yearPct: prevYear.t ? (year.t / prevYear.t - 1) * 100 : null };
}

// Barres du graphique selon le mode : semaine, mois, année ou jour moyen de la semaine.
function chartData(mode, rows, site, st, cur) {
  const keys = site ? [site] : ORDER;
  const days = st.days, perOf = (d) => Object.fromEntries(keys.map((k) => [k, d?.per[k] || 0]));
  if (mode === "semaine") {
    const mon = parseYmd(cur.week);
    return Array.from({ length: 7 }, (_, i) => { const j = ymd(addDays(mon, i)), d = days.get(j);
      return { key: j, x: JOURS_C[(i + 1) % 7], full: `${JOURS_L[(i + 1) % 7]} ${numDate(j)}`, per: perOf(d), d, today: j === businessDay() }; });
  }
  if (mode === "mois") {
    const [y, m] = cur.month.split("-").map(Number), n = daysIn(y, m - 1);
    return Array.from({ length: n }, (_, i) => { const j = `${cur.month}-${String(i + 1).padStart(2, "0")}`, d = days.get(j), w = parseYmd(j).getDay();
      return { key: j, x: [1, 5, 10, 15, 20, 25, n].includes(i + 1) ? String(i + 1) : "", full: `${JOURS_L[w]} ${numDate(j)}`, per: perOf(d), d, today: j === businessDay() }; });
  }
  if (mode === "annee") {
    return Array.from({ length: 12 }, (_, i) => { const ym = `${cur.year}-${String(i + 1).padStart(2, "0")}`, per = Object.fromEntries(keys.map((k) => [k, 0]));
      let e = 0, c = 0, n = 0;
      for (const d of days.values()) if (ymOf(d.jour) === ym) { keys.forEach((k) => (per[k] += d.per[k] || 0)); e += d.especes; c += d.cb; n++; }
      return { key: ym, x: MOIS_C[i], full: `${MOIS_L[i]} ${cur.year}`, per, d: n ? { total: e + c, especes: e, cb: c, n } : null, today: ym === businessDay().slice(0, 7) }; });
  }
  // Jour moyen de la semaine (12 derniers mois), du lundi au dimanche, moyenne par boutique.
  const nd = parseYmd(businessDay()), from12 = ymd(addDays(nd, -364));
  return [1, 2, 3, 4, 5, 6, 0].map((w) => {
    const per = Object.fromEntries(keys.map((k) => [k, 0])), cnt = Object.fromEntries(keys.map((k) => [k, 0]));
    for (const r of rows) if ((!site || r.site_id === site) && r.jour >= from12 && parseYmd(r.jour).getDay() === w) { per[r.site_id] += (+r.especes || 0) + (+r.cb || 0); cnt[r.site_id]++; }
    keys.forEach((k) => (per[k] = cnt[k] ? per[k] / cnt[k] : 0));
    const tot = keys.reduce((a, k) => a + per[k], 0);
    return { key: "w" + w, x: JOURS_C[w], full: `${JOURS_L[w]} (moyenne)`, per, d: tot ? { total: tot, avg: true, n: Math.max(...keys.map((k) => cnt[k])) } : null, best: w === st.bestWd };
  });
}

const niceMax = (v) => { if (v <= 0) return 100; const p = 10 ** Math.floor(Math.log10(v)), f = v / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p; };

// Courbes « comme à la bourse » (demande Rahim 2026-12-24) : une ligne par boutique, couleur fixe par boutique.
// Jour non saisi = trou dans la courbe (jamais compté comme 0).
function chartSvg(bars, keys, W, mode) {
  const H = 240, L = 46, R = 14, T = 20, B = 26, pw = W - L - R, ph = H - T - B;
  const val = (b, k) => (b.d && b.per[k] > 0 ? b.per[k] : null);
  const all = bars.flatMap((b) => keys.map((k) => val(b, k))).filter((v) => v !== null);
  const raw = Math.max(0, ...all) * 1.1, step = niceMax(raw / 4), nT = Math.max(1, Math.ceil(raw / step)), max = step * nT, sc = (v) => (v / max) * ph;
  const slot = pw / bars.length, X = (i) => L + slot * i + slot / 2, Y = (v) => T + ph - sc(v);
  const col = (k) => (keys.length > 1 && COLOR[k] ? COLOR[k] : ONE);
  const fewPts = bars.length <= 12;
  let g = `<defs><linearGradient id="caFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:${ONE};stop-opacity:.28"/><stop offset="1" style="stop-color:${ONE};stop-opacity:0"/></linearGradient></defs>`;
  for (let i = 0; i <= nT; i++) { const v = step * i, yy = Y(v);
    g += `<line x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}" class="ca-grid${i ? "" : " base"}"/><text x="${L - 6}" y="${yy + 4}" text-anchor="end" class="ca-ax">${esc(short(v))}</text>`; }
  // Mois de l'année : initiale seule quand la place manque (téléphone).
  bars.forEach((b, i) => { const lbl = mode === "annee" && slot < 34 ? b.x[0].toUpperCase() : b.x;
    if (lbl) g += `<text x="${X(i)}" y="${H - 8}" text-anchor="middle" class="ca-ax${b.today ? " now" : ""}">${esc(lbl)}</text>`; });
  g += `<line class="ca-cross" x1="0" x2="0" y1="${T}" y2="${T + ph}" visibility="hidden"/>`;
  for (const k of keys) {
    // Morceaux continus de la courbe (coupés aux jours non saisis).
    const runs = []; let cur = [];
    bars.forEach((b, i) => { const v = val(b, k); if (v === null) { if (cur.length) runs.push(cur); cur = []; } else cur.push([X(i), Y(v)]); });
    if (cur.length) runs.push(cur);
    for (const r of runs) {
      const d = r.map(([x, y], j) => `${j ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
      if (keys.length === 1 && r.length > 1) g += `<path d="${d} L${r[r.length - 1][0].toFixed(1)},${T + ph} L${r[0][0].toFixed(1)},${T + ph} Z" fill="url(#caFill)"/>`;
      g += r.length > 1 ? `<path d="${d}" class="ca-line" style="stroke:${col(k)}"/>` : "";
    }
    bars.forEach((b, i) => { const v = val(b, k); if (v === null) return;
      const lone = !bars[i - 1] || val(bars[i - 1], k) === null ? !bars[i + 1] || val(bars[i + 1], k) === null : false;
      g += `<circle class="ca-dot${fewPts || lone ? " show" : ""}" data-i="${i}" cx="${X(i).toFixed(1)}" cy="${Y(v).toFixed(1)}" style="fill:${col(k)}"/>`; });
  }
  // Étiquette choisie : le point le plus haut (et les 7 valeurs en « jour moyen » quand une seule boutique).
  let best = null; bars.forEach((b, i) => keys.forEach((k) => { const v = val(b, k); if (v !== null && (!best || v > best.v)) best = { i, k, v }; }));
  if (keys.length === 1 && mode === "jours") bars.forEach((b, i) => { const v = val(b, keys[0]); if (v !== null) g += `<text x="${X(i)}" y="${Y(v) - 9}" text-anchor="middle" class="ca-val${best && best.i === i ? " best" : ""}">${esc(short(v))}</text>`; });
  else if (best) g += `<text x="${Math.min(W - R - 18, Math.max(L + 18, X(best.i)))}" y="${Y(best.v) - 9}" text-anchor="middle" class="ca-val best">${esc(short(best.v))}</text>`;
  bars.forEach((b, i) => { g += `<rect class="ca-hit" data-i="${i}" data-cx="${X(i).toFixed(1)}" x="${L + slot * i}" y="${T}" width="${slot}" height="${ph + B}" fill="transparent"/>`; });
  return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Courbes du chiffre d'affaires">${g}</svg>`;
}

/* ---------------- Page ---------------- */
export async function viewCA(main, ctx) {
  const { api, sites, siteName, siteFilter, state, toast, me, own } = ctx;
  // Responsable : uniquement sa boutique (la base ne lui renvoie de toute façon que celle-ci).
  const order = own ? [own] : ORDER.filter((id) => sites.some((s) => s.id === id)).concat(sites.map((s) => s.id).filter((id) => !ORDER.includes(id)));
  const site = siteFilter && order.includes(siteFilter) ? siteFilter : null, keys = site ? [site] : order;
  const bd = businessDay();
  state.caMode ||= "semaine"; state.caWeek ||= ymd(mondayOf(parseYmd(bd))); state.caMonth ||= bd.slice(0, 7); state.caYear ||= +bd.slice(0, 4);
  state.caDate ||= bd; state.caSite = site || (order.includes(state.caSite) ? state.caSite : order[0]);
  const y0 = Math.min(+bd.slice(0, 4), state.caYear, +state.caWeek.slice(0, 4), +state.caMonth.slice(0, 4)) - 1;
  const rows = await api.ca(`${y0}-01-01`, `${Math.max(+bd.slice(0, 4), state.caYear)}-12-31`);
  const st = caStats(rows, site, bd);
  const entry = (sid, j) => rows.find((r) => r.site_id === sid && r.jour === j);
  const cur = entry(state.caSite, state.caDate);
  const scope = site ? siteName(site) : "les 3 boutiques";
  const mode = state.caMode;
  const W = Math.max(300, Math.min(900, (main.clientWidth || 360) - 40));
  const bars = chartData(mode, rows, site, st, { week: state.caWeek, month: state.caMonth, year: state.caYear });
  const periodTot = bars.reduce((a, b) => a + keys.reduce((x, k) => x + (b.per[k] || 0), 0), 0);
  const periodLbl = mode === "semaine" ? `Semaine du ${numDate(state.caWeek)}` : mode === "mois" ? `${MOIS_L[+state.caMonth.slice(5) - 1]} ${state.caMonth.slice(0, 4)}` : mode === "annee" ? `Année ${state.caYear}` : "Moyenne sur les 12 derniers mois";
  // Comparaison avec la période d'avant (mêmes jours).
  let prevPct = null;
  if (mode !== "jours") {
    const sumP = (from, to) => sumRange(st.days, from, to).t;
    const lastDay = (b) => [...bars].reverse().find((x) => x.d)?.key;
    if (mode === "semaine") { const to = lastDay(); if (to) { const p = sumP(ymd(addDays(parseYmd(state.caWeek), -7)), ymd(addDays(parseYmd(to), -7))); prevPct = p ? (periodTot / p - 1) * 100 : null; } }
    if (mode === "mois") { const to = lastDay(); if (to) { const d = parseYmd(to), pm = new Date(d.getFullYear(), d.getMonth() - 1, 1);
      const p = sumP(ymd(pm), ymd(new Date(pm.getFullYear(), pm.getMonth(), Math.min(d.getDate(), daysIn(pm.getFullYear(), pm.getMonth()))))); prevPct = p ? (periodTot / p - 1) * 100 : null; } }
    if (mode === "annee") { const lastM = [...bars].reverse().find((x) => x.d); if (lastM) { const lastD = [...st.days.keys()].filter((j) => j.startsWith(String(state.caYear))).sort().pop();
      const p = sumP(`${state.caYear - 1}-01-01`, `${state.caYear - 1}${lastD.slice(4)}`); prevPct = p ? (periodTot / p - 1) * 100 : null; } }
  }
  const prevName = { semaine: "la semaine d'avant", mois: "le mois d'avant", annee: "l'année d'avant" }[mode];
  const delta = (v, what) => (v === null ? "" : `<span class="ca-delta ${v >= 0 ? "up" : "down"}">${v >= 0 ? "▲" : "▼"} ${pctTxt(v)}</span> <span class="mute">vs ${what}</span>`);
  const legend = keys.length > 1 ? `<div class="ca-legend">${keys.map((k) => `<span><i style="background:${COLOR[k]}"></i>${esc(siteName(k))}</span>`).join("")}</div>` : "";
  const mesTot = st.mes[0] + st.mes[1];
  const status = order.map((sid) => { const r = entry(sid, state.caDate); return `<button type="button" class="chip ca-st${r ? " ok" : ""}" data-act="casite" data-s="${sid}" aria-pressed="${sid === state.caSite}">${r ? "✓" : "○"} ${esc(siteName(sid))}${r ? ` · ${esc(euro(+r.especes + +r.cb))}` : " · à saisir"}</button>`; }).join("");

  main.innerHTML = `<h1>Chiffre d'affaires</h1>
    <p class="mute">${own ? `🔒 Boutique de ${esc(siteName(own))} uniquement. Les patrons sont prévenus à chaque chiffre enregistré.` : `🔒 Visible uniquement par les patrons, l'administrateur et chaque responsable pour sa boutique. ${site ? `Boutique : <b>${esc(siteName(site))}</b>.` : "Toutes les boutiques."} Change de boutique avec les boutons du haut.`}</p>

    <section class="card ca-form-card">
      <h2 style="margin:0">Saisir le chiffre du jour</h2>
      <div class="chips">${status}</div>
      <form id="caf" class="list" autocomplete="off">
        <div class="ca-row2">
          <label class="f">Boutique<select name="site_id" ${own ? "disabled" : ""}>${order.map((sid) => `<option value="${sid}" ${sid === state.caSite ? "selected" : ""}>${esc(siteName(sid))}</option>`).join("")}</select></label>
          <label class="f">Journée<input type="date" name="jour" value="${esc(state.caDate)}" max="${esc(ymd(addDays(new Date(), 1)))}" required></label>
        </div>
        <div class="ca-row2">
          <label class="f">Espèces (€)<input name="especes" inputmode="decimal" placeholder="0,00" value="${cur ? esc(String(+cur.especes).replace(".", ",")) : ""}"></label>
          <label class="f">Carte bancaire (€)<input name="cb" inputmode="decimal" placeholder="0,00" value="${cur ? esc(String(+cur.cb).replace(".", ",")) : ""}"></label>
        </div>
        <p class="ca-total">Total : <b id="catot">${cur ? esc(euroC(+cur.especes + +cur.cb)) : "0,00 €"}</b></p>
        ${cur ? `<p class="mute">Déjà saisi par ${esc(cur.saisi_nom || "—")} le ${esc(new Date(cur.updated_at).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }))}. Tu peux le corriger.</p>` : ""}
        <div class="row"><button class="btn">${cur ? "Mettre à jour" : "Enregistrer"}</button>${cur ? `<button type="button" class="btn danger small" data-act="cadel">Effacer ce jour</button>` : ""}</div>
      </form>
    </section>

    <section class="list"><h2>En bref · ${esc(scope)}</h2>
      <section class="stats ca-kpi">
        <div class="stat"><b>${esc(euro(st.month.t))}</b><span>ce mois-ci (${st.month.n} j saisis)</span>${st.monthPct !== null ? `<span>${delta(st.monthPct, "même période du mois d'avant")}</span>` : ""}</div>
        <div class="stat"><b>${esc(euro(st.year.t))}</b><span>depuis le 1er janvier</span>${st.yearPct !== null ? `<span>${delta(st.yearPct, "l'an dernier à la même date")}</span>` : ""}</div>
        <div class="stat"><b>${st.last30.n ? esc(euro(st.last30.t / st.last30.n)) : "—"}</b><span>moyenne par jour (30 derniers jours)</span></div>
        <div class="stat"><b>${st.bestWd === null ? "—" : esc(JOURS_L[st.bestWd][0].toUpperCase() + JOURS_L[st.bestWd].slice(1))}</b><span>meilleur jour de la semaine${st.bestWd === null ? "" : ` · ${esc(euro(st.wdAvg[st.bestWd]))} en moyenne`}</span></div>
        <div class="stat"><b>${st.bestMonth ? esc(MOIS_L[+st.bestMonth[0].slice(5) - 1][0].toUpperCase() + MOIS_L[+st.bestMonth[0].slice(5) - 1].slice(1)) : "—"}</b><span>meilleur mois (12 derniers mois)${st.bestMonth ? ` · ${esc(euro(st.bestMonth[1]))}` : ""}</span></div>
        <div class="stat"><b>${st.record ? esc(euro(st.record.total)) : "—"}</b><span>record sur une journée${st.record ? ` · ${esc(JOURS_L[parseYmd(st.record.jour).getDay()])} ${esc(numDate(st.record.jour))}` : ""}</span></div>
        <div class="stat"><b>${mesTot ? Math.round((st.mes[1] / mesTot) * 100) + " %" : "—"}</b><span>payé par carte ce mois-ci${mesTot ? ` · ${Math.round((st.mes[0] / mesTot) * 100)} % en espèces` : ""}</span></div>
      </section>
      ${st.monthsCount && st.monthsCount < 3 ? `<p class="mute"><i>Encore peu de jours saisis : les moyennes et « meilleurs » deviendront fiables avec le temps.</i></p>` : ""}
    </section>

    <section class="list"><h2>Évolution</h2>
      <div class="seg" role="group" aria-label="Période">${[["semaine", "Semaine"], ["mois", "Mois"], ["annee", "Année"], ["jours", "Jour moyen"]].map(([k, l]) => `<button type="button" data-act="camode" data-m="${k}" aria-pressed="${k === mode}">${l}</button>`).join("")}</div>
      <section class="card">
        <div class="row between" style="align-items:center">
          ${mode !== "jours" ? `<button type="button" class="btn ghost small" data-act="caprev" aria-label="Période précédente">‹</button>` : "<span></span>"}
          <div style="text-align:center"><b>${esc(periodLbl[0].toUpperCase() + periodLbl.slice(1))}</b><br>
            <span class="mute">${mode === "jours" ? "CA moyen par jour d'ouverture" : `Total : <b style="color:var(--ink)">${esc(euro(periodTot))}</b>`}</span>
            ${prevPct !== null ? `<br>${delta(prevPct, prevName)}` : ""}</div>
          ${mode !== "jours" ? `<button type="button" class="btn ghost small" data-act="canext" aria-label="Période suivante">›</button>` : "<span></span>"}
        </div>
        ${legend}
        <div class="ca-chart">${periodTot || mode === "jours" ? chartSvg(bars, keys, W, mode) : `<div class="empty">Aucun chiffre saisi sur cette période.</div>`}<div class="ca-tip" hidden></div></div>
        <details><summary>Voir les chiffres en tableau</summary><div style="overflow-x:auto"><table class="data ca-table"><thead><tr><th>${mode === "annee" ? "Mois" : "Jour"}</th>
          ${keys.length > 1 ? keys.map((k) => `<th>${esc(siteName(k))}</th>`).join("") : mode === "jours" ? "" : "<th>Espèces</th><th>CB</th>"}<th>Total</th></tr></thead><tbody>
          ${bars.filter((b) => b.d).map((b) => `<tr><td>${esc(b.full)}</td>${keys.length > 1 ? keys.map((k) => `<td>${b.per[k] ? esc(euro(b.per[k])) : "—"}</td>`).join("") : mode === "jours" ? "" : `<td>${esc(euro(b.d.especes))}</td><td>${esc(euro(b.d.cb))}</td>`}<td><b>${esc(euro(b.d.total))}</b></td></tr>`).join("") || `<tr><td colspan="5" class="mute">Rien sur cette période.</td></tr>`}
        </tbody></table></div></details>
      </section>
    </section>

    ${site ? "" : `<section class="list"><h2>Comparer les boutiques</h2><div style="overflow-x:auto"><table class="data"><thead><tr><th>Boutique</th><th>Ce mois-ci</th><th>Moyenne / jour (30 j)</th><th>Meilleur jour</th><th>Part du total</th></tr></thead><tbody>
      ${order.map((sid) => { const s2 = caStats(rows, sid, bd); return `<tr><td style="white-space:nowrap"><span class="ca-sw" style="background:${COLOR[sid] || ONE}"></span><b>${esc(siteName(sid))}</b></td><td>${esc(euro(s2.month.t))}</td><td>${s2.last30.n ? esc(euro(s2.last30.t / s2.last30.n)) : "—"}</td><td>${s2.bestWd === null ? "—" : esc(JOURS_L[s2.bestWd])}</td><td>${st.month.t ? Math.round((s2.month.t / st.month.t) * 100) + " %" : "—"}</td></tr>`; }).join("")}
    </tbody></table></div></section>`}`;

  // Formulaire : total en direct, changement de boutique/date = reprise des chiffres existants.
  const f = main.querySelector("#caf");
  const upd = () => { const e = num(f.especes.value), c = num(f.cb.value); main.querySelector("#catot").textContent = euroC((isNaN(e) ? 0 : e) + (isNaN(c) ? 0 : c)); };
  f.especes.oninput = upd; f.cb.oninput = upd;
  f.site_id.onchange = () => { state.caSite = f.site_id.value; ctx.rerender(); };
  f.jour.onchange = () => { if (f.jour.value) { state.caDate = f.jour.value; ctx.rerender(); } };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const especes = f.especes.value.trim() === "" ? 0 : num(f.especes.value), cb = f.cb.value.trim() === "" ? 0 : num(f.cb.value);
    if (isNaN(especes) || isNaN(cb) || especes < 0 || cb < 0) return toast("Montant invalide (ex. 1250,50)");
    if (especes + cb === 0) return toast("Indique au moins un montant");
    if (f.jour.value > ymd(addDays(new Date(), 1))) return toast("Date dans le futur");
    try { await api.saveCa({ site_id: own || f.site_id.value, jour: f.jour.value, especes, cb }); toast(`Enregistré : ${euroC(especes + cb)} pour ${siteName(f.site_id.value)}`); ctx.rerender(); }
    catch (err) { toast(err.message || "Erreur"); }
  };
  // Info-bulle au toucher / survol des barres.
  const chart = main.querySelector(".ca-chart"), tip = chart?.querySelector(".ca-tip");
  const show = (el) => {
    const b = bars[+el.dataset.i]; if (!b) return;
    const lines = b.d ? [`<b>${esc(b.full[0].toUpperCase() + b.full.slice(1))}</b>`, `Total : <b>${esc(euro(b.d.total))}</b>`,
      ...(keys.length > 1 ? keys.filter((k) => b.per[k]).map((k) => `<span><i style="background:${COLOR[k]}"></i>${esc(siteName(k))} : ${esc(euro(b.per[k]))}</span>`) : []),
      ...(!b.d.avg ? [`Espèces ${esc(euro(b.d.especes))} · CB ${esc(euro(b.d.cb))}`] : [`sur ${b.d.n} ${b.d.n > 1 ? "jours" : "jour"}`])]
      : [`<b>${esc(b.full[0].toUpperCase() + b.full.slice(1))}</b>`, "Pas encore saisi"];
    tip.innerHTML = lines.join("<br>"); tip.hidden = false;
    const r = el.getBoundingClientRect(), cr = chart.getBoundingClientRect(), tw = tip.offsetWidth;
    // Bulle à côté du curseur (à gauche si le point est à droite), pour ne pas cacher la courbe touchée.
    const px = r.left - cr.left + r.width / 2;
    tip.style.left = Math.max(0, Math.min(cr.width - tw, px > cr.width / 2 ? px - tw - 12 : px + 12)) + "px"; tip.style.top = "0px";
    const cr2 = chart.querySelector(".ca-cross"); if (cr2) { cr2.setAttribute("x1", el.dataset.cx); cr2.setAttribute("x2", el.dataset.cx); cr2.setAttribute("visibility", "visible"); }
    chart.querySelectorAll(".ca-dot").forEach((c) => c.classList.toggle("on", c.dataset.i === el.dataset.i));
  };
  chart?.addEventListener("pointerover", (e) => { const h = e.target.closest(".ca-hit"); if (h) show(h); });
  chart?.addEventListener("click", (e) => { const h = e.target.closest(".ca-hit"); if (h) show(h); });
  chart?.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") { tip.hidden = true; chart.querySelector(".ca-cross")?.setAttribute("visibility", "hidden"); chart.querySelectorAll(".ca-dot.on").forEach((c) => c.classList.remove("on")); } });

  const shift = (dir) => {
    if (mode === "semaine") state.caWeek = ymd(addDays(parseYmd(state.caWeek), 7 * dir));
    if (mode === "mois") { const [yy, mm] = state.caMonth.split("-").map(Number), d = new Date(yy, mm - 1 + dir, 1); state.caMonth = ymd(d).slice(0, 7); }
    if (mode === "annee") state.caYear += dir;
    ctx.rerender();
  };
  ctx.actions(main, {
    camode: (b) => { state.caMode = b.dataset.m; ctx.rerender(); },
    caprev: () => shift(-1), canext: () => shift(1),
    casite: (b) => { state.caSite = b.dataset.s; ctx.rerender(); },
    cadel: async () => {
      if (!confirmDel(main)) return;
      try { await api.removeCa(state.caSite, state.caDate); toast("Chiffre effacé"); ctx.rerender(); } catch (err) { toast(err.message || "Erreur"); }
    },
  });
}
// Double appui pour effacer (pas de fenêtre de confirmation du navigateur).
function confirmDel(main) {
  const b = main.querySelector('[data-act="cadel"]');
  if (b.dataset.sure) return true;
  b.dataset.sure = "1"; b.textContent = "Appuie encore pour effacer";
  setTimeout(() => { if (b.isConnected) { delete b.dataset.sure; b.textContent = "Effacer ce jour"; } }, 4000);
  return false;
}
