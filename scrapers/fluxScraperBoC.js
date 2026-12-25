// scrapers/fluxScraperBoC.js
//
// Flux continu de la Banque du Canada. Meme contrat que les flux Fed/ECB/BoE :
// { texte, pubDate, source } (+ locuteur, autres pour les discours), 6 categories.
// Structures verifiees sur bankofcanada.ca le 25/12/2026 (flux RSS 1.0/RDF).
//
//   statement            : communique de decision (/fad-press-release-AAAA-MM-JJ/)
//   presseConference     : declaration preliminaire (opening statement), sans les questions
//   minutes              : Summary of Governing Council deliberations
//   discours             : discours recents (hors opening statements, hors /multimedia/)
//   monetaryPolicyReport : Monetary Policy Report ; beigeBook : Business Outlook Survey
//
// DATES : les flux BoC affichent l'heure d'Ottawa avec un suffixe « +00:00 » trompeur. Elles sont
// converties en UTC. La declaration est horodatee 09:45:34, AVANT le communique (09:47) : le jour d'une
// decision, communique = 09h45 et declaration >= 10h30 (heure d'Ottawa), sinon la declaration serait
// classee avant la decision et exclue du cycle.

import * as cheerio from "cheerio";
import { fetchAvecRetry } from "./fetchUtils.js";
import { lireDocument, paragraphesDepuisTexte } from "./lireDocument.js";
import { extraireParagraphesDiscoursBoE as extraireParagraphesPropres } from "./boeDiscours.js";
import { assemblerDiscoursRecents } from "./fedDiscours.js";

const BASE = "https://www.bankofcanada.ca";
const flux = (type) => `${BASE}/content_type/${type}/feed/`;
export const NB_DISCOURS_RECENTS_BOC = 5;

const RE_COMMUNIQUE = /\/fad-press-release-(\d{4}-\d{2}-\d{2})\/?$/i;
const RE_DECLARATION = /opening statement/i;

/** Heure murale d'Ottawa -> Date UTC (heure d'ete geree par Intl). */
export function dateOttawa(valeur) {
  const m = String(valeur || "").match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/);
  if (!m) return null;
  const [, a, mo, j, h, mi, s] = m.map(Number);
  const naif = Date.UTC(a, mo - 1, j, h, mi, s);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Toronto", hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(new Date(naif + 5 * 3600 * 1000));
  const p = Object.fromEntries(parts.map((x) => [x.type, Number(x.value)]));
  const decalage = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - (naif + 5 * 3600 * 1000);
  return new Date(naif - decalage);
}

export function lireItemsXml(xml) {
  const $ = cheerio.load(xml, { xmlMode: true });
  return $("item").map((_, el) => ({
    titre: $(el).find("title").first().text().trim(),
    lien: $(el).find("link").first().text().trim(),
    date: $(el).find("dc\\:date").first().text().trim() || null,
    personne: $(el).find("cb\\:nameAsWritten").first().text().trim() || null,
  })).get();
}

async function lireItemsRSS(url) {
  const response = await fetchAvecRetry(url);
  if (!response.ok) throw new Error(`Échec lecture flux RSS BoC (${url}) : HTTP ${response.status}`);
  return lireItemsXml(await response.text());
}

// Gabarits BoC : communiques et declarations ont leur texte dans .post-content ; deliberations, discours,
// MPR et BOS non (production du 25/12 : « sans texte exploitable »). On prend le premier selecteur
// qui rend du texte, au lieu de se fier a la seule presence du conteneur.
const SELECTEURS_CORPS = [".post-content p, .post-content li", "main p", ".cfct-mod-content p", "#main-content p"];

function paragraphesHtml(html) {
  for (const selecteur of SELECTEURS_CORPS) {
    const paragraphes = extraireParagraphesPropres(html, selecteur);
    if (paragraphes.length > 0) return paragraphes;
  }
  return [];
}

export function texteDocumentBoC(doc) {
  const paragraphes = doc.format === "html" ? paragraphesHtml(doc.html) : paragraphesDepuisTexte(doc.texte);
  // note de calendrier : contient « overnight rate » et passerait le filtre sans rien dire de la politique
  return paragraphes.filter((p) => !/^(?:The next scheduled date|Information note)/i.test(p)).join("\n\n");
}

const parDateDesc = (a, b) => String(b.date || "").localeCompare(String(a.date || ""));
const utc = (d) => (d ? d.toUTCString() : null);
const aHeure = (jourIso, heure) => dateOttawa(`${jourIso.slice(0, 10)}T${heure}`);

export function creerScraperFluxBoC(deps = {}) {
  const { lireRSS = lireItemsRSS, lireDoc = lireDocument } = deps;

  async function lireTexte(url) {
    const texte = texteDocumentBoC(await lireDoc(url));
    if (!texte) throw new Error(`Page BoC sans texte exploitable (${url})`);
    return texte;
  }

  async function dernier(type, motif, nom, dater = (it) => dateOttawa(it.date)) {
    const item = (await lireRSS(flux(type))).filter(motif).sort(parDateDesc)[0];
    if (!item) throw new Error(`${nom} : aucun item dans le flux`);
    return { texte: await lireTexte(item.lien), pubDate: utc(dater(item)), source: item.lien };
  }

  async function discours() {
    const items = (await lireRSS(flux("speeches")))
      .filter((it) => it.personne && !RE_DECLARATION.test(it.titre) && !it.lien.includes("/multimedia/"))
      .sort(parDateDesc);
    // Un meme discours parait deux fois (texte integral + resume redige) : meme auteur, meme jour ->
    // on ne garde que le plus long.
    const groupes = new Map();
    let premiereErreur = null;
    for (const it of items) {
      try {
        const texte = await lireTexte(it.lien);
        const cle = `${it.personne}|${String(it.date).slice(0, 10)}`;
        const garde = groupes.get(cle);
        if (!garde || texte.length > garde.texte.length) groupes.set(cle, { ...it, texte });
      } catch (error) {
        premiereErreur ||= error;
      }
    }
    const retenus = [...groupes.values()].sort(parDateDesc).map((it) => ({ ...it, pubDate: utc(dateOttawa(it.date)) }));
    if (retenus.length === 0) throw premiereErreur || new Error("Discours : aucun discours dans le flux");
    const parLien = new Map(retenus.map((it) => [it.lien, it]));
    const resultat = await assemblerDiscoursRecents(retenus, async (url) => parLien.get(url).texte, NB_DISCOURS_RECENTS_BOC);
    const nom = (url) => parLien.get(url)?.personne.split(/\s+/).pop() || null;
    return {
      ...resultat,
      locuteur: nom(resultat.source),
      ...(resultat.autres ? { autres: resultat.autres.map((a) => ({ ...a, locuteur: nom(a.source) })) } : {}),
    };
  }

  const CATEGORIES = {
    statement: () => dernier("press-releases", (it) => RE_COMMUNIQUE.test(it.lien), "Communiqué de décision",
      (it) => aHeure(it.lien.match(RE_COMMUNIQUE)[1], "09:45:00")),
    presseConference: () => dernier("speeches", (it) => RE_DECLARATION.test(it.titre), "Opening statement",
      (it) => new Date(Math.max(dateOttawa(it.date), aHeure(it.date, "10:30:00")))),
    minutes: () => dernier("summary-of-deliberations", (it) => /deliberations/i.test(it.titre), "Summary of deliberations"),
    discours,
    monetaryPolicyReport: () => dernier("mpr", (it) => /monetary policy report/i.test(it.titre), "Monetary Policy Report"),
    beigeBook: () => dernier("bos", (it) => /business outlook survey/i.test(it.titre), "Business Outlook Survey"),
  };

  return async function fluxScraperBoC(categorie) {
    const fonction = CATEGORIES[categorie];
    if (!fonction) throw new Error(`Catégorie de flux BoC inconnue : "${categorie}"`);
    return await fonction();
  };
}

export const fluxScraperBoC = creerScraperFluxBoC();
