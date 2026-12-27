// scrapers/fluxScraperRBA.js
//
// Flux continu de la Reserve Bank of Australia. Meme contrat que les flux Fed/ECB/BoE/BoC/BoJ :
// { texte, pubDate, source } (+ locuteur, autres pour les discours), 6 categories.
// Structures verifiees sur rba.gov.au le 27/12/2026.
//
//   statement            : « Statement by the Monetary Policy Board: Monetary Policy Decision »
//   presseConference     : Media Conference (ouverture + reponses, SANS les questions des journalistes)
//   minutes              : Minutes of the Monetary Policy Board Meeting
//   discours             : entrees « Speech » de /speeches/AAAA/ (le flux RSS n'en contient qu'une)
//   monetaryPolicyReport : Statement on Monetary Policy, page Overview
//   beigeBook            : Financial Stability Review, page Financial Stability Assessment
//
// PIEGES constates :
//   - l'index des minutes retarde (au 27/12 il annoncait le 03/11 alors que les minutes du 08/12 etaient
//     en ligne) : l'URL est construite a partir des dates de decision ;
//   - le flux RSS de la FSR est reste sur mars 2026 alors que la revue d'octobre est parue : on suit le
//     lien « latest » de /publications/fsr/.
//
// DATES : le suffixe de fuseau des flux RBA n'est pas fiable (+10:00 en plein ete austral) ; on lit
// l'heure murale et on la convertit depuis Australia/Sydney.

import * as cheerio from "cheerio";
import { fetchAvecRetry } from "./fetchUtils.js";
import { interpreterDocument } from "./lireDocument.js";
import { assemblerDiscoursRecents } from "./fedDiscours.js";

const BASE = "https://www.rba.gov.au";
export const NB_DISCOURS_RECENTS_RBA = 5;
const NB_REUNIONS_MINUTES = 4;

const HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-AU,en;q=0.9",
};

const RE_DECISION = /monetary policy decision/i;
const RE_STATEMENT = /statement by the (monetary policy|reserve bank) board.*monetary policy decision/i;
const RE_FIN_DOCUMENT = /^(endnotes?|more on\b|related|share|references|sign up|underlying data|follow us)/i;
const RE_LISTE_PRESENCE = /^(members participating|members present|others participating|others present|apology|apologies)/i;
const A_RETIRER = [
  "script", "style", "nav", "table", "figure", "sup", ".footnotes", ".footnote", ".box-table", ".image-graph",
  ".box-article-info", ".box-video", ".video--container", ".sharing-tools",
].join(",");

const absolu = (href) => new URL(href, BASE).href;
const propre = (t) => String(t || "").replace(/\s+/g, " ").trim();

/** Heure murale de Sydney -> Date UTC (heure d'ete geree par Intl). */
export function dateSydney(valeur, heureParDefaut = "11:30") {
  const m = String(valeur || "").match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/);
  if (!m) return null;
  const [h, mi] = m[4] ? [Number(m[4]), Number(m[5])] : heureParDefaut.split(":").map(Number);
  const naif = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), h, mi);
  const instant = naif - 10 * 3600 * 1000;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Australia/Sydney", hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).formatToParts(new Date(instant));
  const p = Object.fromEntries(parts.map((x) => [x.type, Number(x.value)]));
  const decalage = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - instant;
  return new Date(naif - decalage);
}

const utc = (d) => (d ? d.toUTCString() : null);

export function lireItemsRss(xml) {
  const $ = cheerio.load(xml, { xmlMode: true });
  return $("item").map((_, el) => ({
    titre: propre($(el).find("title").first().text()),
    lien: $(el).find("link").first().text().trim(),
    date: $(el).find("dc\\:date").first().text().trim() || null,
  })).get();
}

/** Liste annuelle /speeches/AAAA/ : discours, conferences de presse, auditions... */
export function lireListeDiscours(html) {
  const $ = cheerio.load(html);
  return $("h3.rss-speech-title").map((_, h3) => {
    const lien = $(h3).find("a[href]").first().attr("href");
    const meta = $(h3).nextAll("div.meta").first();
    const auteur = $(h3).nextAll("p.content").first();
    return {
      titre: propre($(h3).text()),
      lien: lien ? absolu(lien) : null,
      type: propre(meta.find(".event-type").first().text()),
      date: meta.find("time[datetime]").first().attr("datetime") || null,
      personne: propre(auteur.find(".rss-speech-speaker").first().text()) || null,
    };
  }).get().filter((it) => it.lien && it.date);
}

function preparer(html) {
  const $ = cheerio.load(html);
  const intervenants = $(".rss-speech-speaker").map((_, el) => propre($(el).text())).get();
  const creee = $('meta[name="dcterms.created"], meta[name="dc.date"]').first().attr("content") || null;
  $(A_RETIRER).remove();
  const racine = $("#content").length ? $("#content") : $("main").length ? $("main") : $("body");
  return { $, racine, intervenants, creee };
}

/** Texte d'une page RBA : paragraphes dans l'ordre, arret aux notes / blocs de navigation. */
export function paragraphesRBA(html) {
  const { $, racine } = preparer(html);
  const paragraphes = [];
  let presence = false;
  for (const el of racine.find("h2, h3, p, li").toArray()) {
    const texte = propre($(el).text());
    if (el.tagName === "h2" || el.tagName === "h3") {
      if (RE_FIN_DOCUMENT.test(texte)) break;
      presence = RE_LISTE_PRESENCE.test(texte);
      continue;
    }
    if (presence || !texte) continue;
    if (el.tagName === "li") {
      if ($(el).find("p").length) continue; // le <p> interne est deja pris
      if (propre($(el).find("a").text()) === texte) continue; // lien de navigation seul
    }
    paragraphes.push(texte);
  }
  return paragraphes;
}

/** Conference de presse : seuls les paragraphes places sous le nom d'un responsable de la RBA. */
export function reponsesConference(html) {
  const { $, racine, intervenants } = preparer(html);
  const officiels = new Set([...intervenants, "Michele Bullock", "Andrew Hauser"].map((n) => n.toLowerCase()));
  const paragraphes = [];
  let officiel = false;
  for (const el of racine.find("h2, h3, p, li").toArray()) {
    const texte = propre($(el).text());
    if (el.tagName === "h2" || el.tagName === "h3") {
      if (RE_FIN_DOCUMENT.test(texte)) break;
      officiel = officiels.has(texte.toLowerCase());
      continue;
    }
    if (!officiel || !texte || (el.tagName === "li" && $(el).find("p").length)) continue;
    paragraphes.push(texte);
  }
  return paragraphes;
}

async function lirePageHttp(url) {
  const response = await fetchAvecRetry(url, { headers: HEADERS });
  if (!response.ok) {
    const erreur = new Error(`Échec téléchargement RBA (${url}) : HTTP ${response.status}`);
    erreur.status = response.status;
    throw erreur;
  }
  const octets = Buffer.from(await response.arrayBuffer());
  const doc = await interpreterDocument({ url, contentType: response.headers.get("content-type") || "", octets });
  return doc.format === "html" ? doc.html : doc.texte;
}

export function creerScraperFluxRBA(deps = {}) {
  const { lire = lirePageHttp, maintenant = () => new Date() } = deps;

  const texteDe = (html, url, extraire = paragraphesRBA) => {
    const texte = extraire(html).join("\n\n");
    if (!texte) throw new Error(`Page RBA sans texte exploitable (${url})`);
    return texte;
  };

  /** Liste de l'annee en cours, completee par la precedente en debut d'annee. */
  async function liste() {
    const annee = maintenant().getUTCFullYear();
    let items = [];
    for (const a of [annee, annee - 1]) {
      try {
        items = items.concat(lireListeDiscours(await lire(`${BASE}/speeches/${a}/`)));
      } catch (error) {
        if (error.status !== 404) throw error;
      }
      const assez = items.filter((it) => it.type === "Speech").length >= NB_DISCOURS_RECENTS_RBA
        && items.some(estConference);
      if (assez) break;
    }
    if (items.length === 0) throw new Error("Liste des discours RBA vide (structure de page modifiée ?)");
    return items.sort((x, y) => dateSydney(y.date) - dateSydney(x.date));
  }

  const estConference = (it) => it.type === "Media Conference" && RE_DECISION.test(it.titre);

  async function statement() {
    const item = lireItemsRss(await lire(`${BASE}/rss/rss-cb-media-releases.xml`))
      .filter((it) => RE_STATEMENT.test(it.titre))
      .sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
    if (item) {
      return { texte: texteDe(await lire(item.lien), item.lien), pubDate: utc(dateSydney(item.date, "14:30")), source: item.lien };
    }
    // Le flux ne garde que les derniers communiques : repli sur la liste complete
    const $ = cheerio.load(await lire(`${BASE}/media-releases/`));
    const href = $("a[href]").toArray()
      .find((a) => RE_STATEMENT.test(propre($(a).text())))?.attribs.href;
    if (!href) throw new Error("Communiqué de décision RBA introuvable (flux et liste)");
    const url = absolu(href);
    const html = await lire(url);
    return { texte: texteDe(html, url), pubDate: utc(dateSydney(preparer(html).creee, "14:30")), source: url };
  }

  async function presseConference() {
    const item = (await liste()).find(estConference);
    if (!item) throw new Error("Conférence de presse RBA introuvable");
    return { texte: texteDe(await lire(item.lien), item.lien, reponsesConference), pubDate: utc(dateSydney(item.date)), source: item.lien };
  }

  async function minutes() {
    const reunions = (await liste()).filter(estConference).slice(0, NB_REUNIONS_MINUTES);
    for (const reunion of reunions) {
      const jour = reunion.date.slice(0, 10);
      const url = `${BASE}/monetary-policy/rba-board-minutes/${jour.slice(0, 4)}/${jour}.html`;
      let html;
      try {
        html = await lire(url);
      } catch (error) {
        if (error.status === 404) continue; // minutes pas encore publiees (2 semaines apres la reunion)
        throw error;
      }
      return { texte: texteDe(html, url), pubDate: utc(dateSydney(preparer(html).creee)), source: url };
    }
    throw new Error(`Minutes RBA introuvables pour les ${reunions.length} dernières réunions`);
  }

  async function discours() {
    const items = (await liste())
      .filter((it) => it.type === "Speech")
      .map((it) => ({ ...it, pubDate: utc(dateSydney(it.date)) }));
    const resultat = await assemblerDiscoursRecents(
      items, async (url) => texteDe(await lire(url), url), NB_DISCOURS_RECENTS_RBA
    );
    const nom = (url) => items.find((it) => it.lien === url)?.personne?.split(/\s+/).pop() || null;
    return {
      ...resultat,
      locuteur: nom(resultat.source),
      ...(resultat.autres ? { autres: resultat.autres.map((a) => ({ ...a, locuteur: nom(a.source) })) } : {}),
    };
  }

  async function monetaryPolicyReport() {
    const item = lireItemsRss(await lire(`${BASE}/rss/rss-cb-smp.xml`))
      .sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
    if (!item) throw new Error("Statement on Monetary Policy : aucun item dans le flux");
    const url = new URL("overview.html", item.lien.replace(/\/?$/, "/")).href;
    return { texte: texteDe(await lire(url), url), pubDate: utc(dateSydney(item.date, "14:30")), source: url };
  }

  async function beigeBook() {
    const $ = cheerio.load(await lire(`${BASE}/publications/fsr/`));
    const href = $("a[href]").toArray()
      .map((a) => a.attribs.href)
      .find((h) => /\/publications\/fsr\/\d{4}\/[a-z]{3}\/?$/i.test(h));
    if (!href) throw new Error("Financial Stability Review : lien de la dernière édition introuvable");
    const url = new URL("financial-stability-assessment.html", absolu(href).replace(/\/?$/, "/")).href;
    const html = await lire(url);
    return { texte: texteDe(html, url), pubDate: utc(dateSydney(preparer(html).creee)), source: url };
  }

  const CATEGORIES = { statement, minutes, presseConference, discours, monetaryPolicyReport, beigeBook };

  return async function fluxScraperRBA(categorie) {
    const fonction = CATEGORIES[categorie];
    if (!fonction) throw new Error(`Catégorie de flux RBA inconnue : "${categorie}"`);
    return await fonction();
  };
}

export const fluxScraperRBA = creerScraperFluxRBA();
