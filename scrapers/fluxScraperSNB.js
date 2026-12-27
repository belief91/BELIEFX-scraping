// scrapers/fluxScraperSNB.js
//
// Flux continu de la Banque nationale suisse. Meme contrat que les autres flux :
// { texte, pubDate, source } (+ locuteur, autres pour les discours). Verifie sur snb.ch le 27/12/2026.
//
//   statement            : « Monetary policy assessment of ... » (flux mopo)
//   presseConference     : « Introductory remarks, news conference » (flux speeches)
//   minutes              : « Summary of discussion », environ 4 semaines apres la decision (hors flux RSS)
//   discours             : flux speeches, sans les remarques de conference ni les presentations d'invites
//   monetaryPolicyReport : Quarterly Bulletin, partie « Monetary policy report » (points cles)
//   beigeBook            : Quarterly Bulletin, partie « Business cycle signals » (entretiens entreprises)
//
// Le texte de la page est dans main .cms-richtext ; les graphiques et tableaux sont dans d'autres blocs.
// Sur les discours, le premier bloc est un resume (titre « Summary ») : il est retire.

import * as cheerio from "cheerio";
import { fetchAvecRetry } from "./fetchUtils.js";
import { interpreterDocument } from "./lireDocument.js";
import { assemblerDiscoursRecents } from "./fedDiscours.js";
import { lireItemsRss } from "./fluxScraperRBA.js";

const BASE = "https://www.snb.ch";
const RSS_MOPO = `${BASE}/public/rss/en/mopo`;
const RSS_DISCOURS = `${BASE}/public/rss/en/speeches`;
export const NB_DISCOURS_RECENTS_SNB = 5;
// Delai decision -> Summary : 28 jours constates (24/09 -> 22/10), les autres en secours
const DELAIS_RESUME = [28, 29, 27, 30, 31, 26, 35, 21];
const NB_DECISIONS_RESUME = 3;

const HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en;q=0.9",
};

const RE_STATEMENT = /monetary policy assessment of \d/i;
const RE_CONFERENCE = /introductory remarks/i;
const RE_HORS_DISCOURS = /introductory remarks|introduction of/i;
// _jsb : presidente du Conseil de banque (organe de surveillance, pas de politique monetaire)
const RE_AUTEUR_HORS_DIRECTION = /_jsb$/i;
const RE_FIN = /^(references|footnotes|literature)\b/i;

const propre = (t) => String(t || "").replace(/\s+/g, " ").trim();
const utc = (d) => (d && !Number.isNaN(new Date(d).getTime()) ? new Date(d).toUTCString() : null);
const parDateDesc = (a, b) => new Date(b.date) - new Date(a.date);

/** 09:30 heure de Zurich (heure d'ete geree par Intl). */
function neufHeuresTrente(jour) {
  const naif = new Date(`${jour}T09:30:00Z`);
  const heure = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Zurich", hour: "2-digit", hourCycle: "h23" }).format(naif));
  return new Date(naif.getTime() - (heure - 9) * 3600 * 1000);
}

/**
 * Paragraphes d'une page SNB. `section` : ne garder que ce qui suit le titre h2 donne
 * (le bulletin trimestriel contient deux parties dans un seul bloc).
 */
export function paragraphesSNB(html, { section = null } = {}) {
  const $ = cheerio.load(html);
  $("script, style, sup, table, figure, nav").remove();
  let blocs = $("main .cms-richtext").toArray();
  const aUnResume = $("main h2").toArray().some((h) => propre($(h).text()).toLowerCase() === "summary");
  if (aUnResume && blocs.length > 1) blocs = blocs.slice(1);

  const paragraphes = [];
  let dansSection = !section;
  for (const bloc of blocs) {
    for (const el of $(bloc).find("h2, h3, h4, h5, p, li").toArray()) {
      const texte = propre($(el).text());
      if (/^h\d$/.test(el.tagName)) {
        if (RE_FIN.test(texte)) return paragraphes;
        if (section && el.tagName === "h2") dansSection = section.test(texte);
        continue;
      }
      if (!dansSection || !texte || (el.tagName === "li" && $(el).find("p").length)) continue;
      paragraphes.push(texte);
    }
  }
  return paragraphes;
}

export function auteursSNB(html) {
  const $ = cheerio.load(html);
  return $("main .cms-box span.h-typo-small").map((_, el) => propre($(el).text())).get().filter(Boolean);
}

async function lirePageHttp(url) {
  const response = await fetchAvecRetry(url, { headers: HEADERS });
  if (!response.ok) {
    const erreur = new Error(`Échec téléchargement SNB (${url}) : HTTP ${response.status}`);
    erreur.status = response.status;
    throw erreur;
  }
  const octets = Buffer.from(await response.arrayBuffer());
  const doc = await interpreterDocument({ url, contentType: response.headers.get("content-type") || "", octets });
  return doc.format === "html" ? doc.html : doc.texte;
}

export function creerScraperFluxSNB(deps = {}) {
  const { lire = lirePageHttp, maintenant = () => new Date() } = deps;

  const texteDe = (html, url, options) => {
    const texte = paragraphesSNB(html, options).join("\n\n");
    if (!texte) throw new Error(`Page SNB sans texte exploitable (${url})`);
    return texte;
  };

  async function items(flux, filtre, libelle) {
    const liste = lireItemsRss(await lire(flux)).filter(filtre).sort(parDateDesc);
    if (liste.length === 0) throw new Error(`${libelle} : aucun item dans le flux SNB`);
    return liste;
  }

  async function document(item, options) {
    return { texte: texteDe(await lire(item.lien), item.lien, options), pubDate: utc(item.date), source: item.lien };
  }

  const statement = async () =>
    document((await items(RSS_MOPO, (it) => RE_STATEMENT.test(it.titre) && !/summary/i.test(it.titre), "Décision"))[0]);

  const presseConference = async () =>
    document((await items(RSS_DISCOURS, (it) => RE_CONFERENCE.test(it.titre), "Conférence de presse"))[0]);

  async function minutes() {
    const decisions = (await items(RSS_MOPO, (it) => RE_STATEMENT.test(it.titre), "Décision")).slice(0, NB_DECISIONS_RESUME);
    for (const decision of decisions) {
      for (const delai of DELAIS_RESUME) {
        const date = new Date(`${decision.date.slice(0, 10)}T00:00:00Z`);
        date.setUTCDate(date.getUTCDate() + delai);
        if (date > maintenant()) continue; // pas encore publie
        const jour = date.toISOString().slice(0, 10);
        const url = `${BASE}/en/publications/communication/summaries/zus_${jour.replaceAll("-", "")}`;
        let html;
        try {
          html = await lire(url);
        } catch (error) {
          if (error.status === 404) continue;
          throw error;
        }
        // garde-fou contre une page d'erreur servie en 200
        if (!/summary of (the )?discussion/i.test(cheerio.load(html)("h1").text())) continue;
        return { texte: texteDe(html, url), pubDate: utc(neufHeuresTrente(jour)), source: url };
      }
    }
    throw new Error(`Summary of discussion SNB introuvable pour les ${decisions.length} dernières décisions`);
  }

  async function discours() {
    const liste = (await items(
      RSS_DISCOURS,
      (it) => !RE_HORS_DISCOURS.test(it.titre) && !RE_AUTEUR_HORS_DIRECTION.test(it.lien),
      "Discours"
    )).map((it) => ({ ...it, pubDate: utc(it.date) }));
    const noms = new Map();
    const resultat = await assemblerDiscoursRecents(liste, async (url) => {
      const html = await lire(url);
      noms.set(url, auteursSNB(html)[0]?.split(/\s+/).pop() || null);
      return texteDe(html, url);
    }, NB_DISCOURS_RECENTS_SNB);
    return {
      ...resultat,
      locuteur: noms.get(resultat.source) || null,
      ...(resultat.autres ? { autres: resultat.autres.map((a) => ({ ...a, locuteur: noms.get(a.source) || null })) } : {}),
    };
  }

  const bulletin = async (section) =>
    document((await items(RSS_MOPO, (it) => /quarterly bulletin/i.test(it.titre), "Quarterly Bulletin"))[0], { section });

  const CATEGORIES = {
    statement,
    minutes,
    presseConference,
    discours,
    monetaryPolicyReport: () => bulletin(/monetary policy report/i),
    beigeBook: () => bulletin(/business cycle signals/i),
  };

  return async function fluxScraperSNB(categorie) {
    const fonction = CATEGORIES[categorie];
    if (!fonction) throw new Error(`Catégorie de flux SNB inconnue : "${categorie}"`);
    return await fonction();
  };
}

export const fluxScraperSNB = creerScraperFluxSNB();
