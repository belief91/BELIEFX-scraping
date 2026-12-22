// scrapers/fluxScraperBoE.js
//
// Scraper du FLUX CONTINU de la Bank of England. Miroir de fluxScraperECB.js / testScraperFed.js :
// contrat { texte, pubDate, source } (+ `autres`, `locuteur` pour les discours), 6 categories,
// utilise par /scrape/central-bank-meta. ISOLE de scrapers/scraperBoE.js (production par evenement).
//
// Equivalences avec la Fed (sources verifiees le 21/12/2026) :
//   statement            : section « Monetary Policy Summary » de la page « Monetary Policy Summary and minutes »
//                          (la decision et ses motifs = le FOMC statement)
//   minutes              : section « Minutes of the Monetary Policy Committee meeting... » de la MEME page.
//                          Deux documents distincts (la page les publie ensemble : sans separation, le
//                          dedoublonnage par hash supprimerait l'un des deux)
//   presseConference     : transcription de la conference de presse ou de l'interview du Gouverneur
//                          (mois sans rapport : interview collective apres la decision), SANS les questions
//                          des journalistes
//   discours             : les N discours recents du flux /rss/speeches, avec locuteur
//   monetaryPolicyReport : Monetary Policy Report (page) ; beigeBook : Agents' summary of business conditions
//
// Dates : celles du flux RSS (avec heure) ; a defaut, « Published on JJ Mois AAAA » a 12h00 Londres.
// TOUS FORMATS : documents lus selon leur format reel (HTML, PDF, TXT) via scrapers/lireDocument.js.

import * as cheerio from "cheerio";
import { fetchAvecRetry } from "./fetchUtils.js";
import { lireDocument, paragraphesDepuisTexte } from "./lireDocument.js";
import { assemblerDiscoursRecentsBoE, extraireParagraphesDiscoursDocumentBoE } from "./boeDiscours.js";
import { extraireResumeEtMinutes, extraireTranscriptionBoE, pubDateDepuisPage } from "./boeSections.js";

const BASE = "https://www.bankofengland.co.uk";
const RSS_NEWS = `${BASE}/rss/news`;
const RSS_SPEECHES = `${BASE}/rss/speeches`;
const RSS_PUBLICATIONS = `${BASE}/rss/publications`;

const MOIS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const RE_PAGE_MPS = /\/monetary-policy-summary-and-minutes\/\d{4}\/[a-z]+-\d{4}\/?$/i;

async function lireItemsRSS(url) {
  const response = await fetchAvecRetry(url);
  if (!response.ok) throw new Error(`Échec lecture flux RSS BoE (${url}) : HTTP ${response.status}`);
  const $ = cheerio.load(await response.text(), { xmlMode: true });
  const items = [];
  $("item").each((_, el) => {
    items.push({
      titre: $(el).find("title").first().text().trim(),
      lien: $(el).find("link").first().text().trim(),
      pubDate: $(el).find("pubDate").first().text().trim() || null,
    });
  });
  return items;
}

function paragraphesPage(html) {
  const $ = cheerio.load(html);
  const p = [];
  $("main p").each((_, el) => {
    const t = $(el).text().replace(/\s+/g, " ").trim();
    if (t) p.push(t);
  });
  return p.join("\n\n");
}

const parDateDesc = (a, b) => (Date.parse(b.pubDate || "") || 0) - (Date.parse(a.pubDate || "") || 0);

export function creerScraperFluxBoE(deps = {}) {
  const {
    lireRSS = lireItemsRSS,
    lireDoc = lireDocument,
    maintenant = () => new Date(),
  } = deps;

  const htmlDe = (doc, url) => {
    if (doc.format !== "html") throw new Error(`Page attendue en HTML (${url}) : format reçu ${doc.format}`);
    return doc.html;
  };
  const texteDe = (doc) => (doc.format === "html" ? paragraphesPage(doc.html) : paragraphesDepuisTexte(doc.texte).join("\n\n"));

  // ── page « Monetary Policy Summary and minutes » (RSS d'abord, puis URL mensuelle) ──────────
  async function pageResumeMinutes() {
    const items = (await lireRSS(RSS_NEWS)).sort(parDateDesc);
    const item = items.find((it) => RE_PAGE_MPS.test(it.lien) || /monetary policy summary/i.test(it.titre));
    if (item) return { url: item.lien, pubDate: item.pubDate };
    // Hors fenetre RSS : la page a une URL previsible /monetary-policy-summary-and-minutes/AAAA/mois-AAAA
    const ref = maintenant();
    for (let k = 0; k < 4; k++) {
      const d = new Date(Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth() - k, 1));
      const url = `${BASE}/monetary-policy-summary-and-minutes/${d.getUTCFullYear()}/${MOIS[d.getUTCMonth()]}-${d.getUTCFullYear()}`;
      try {
        const doc = await lireDoc(url);
        if (doc.format === "html" && pubDateDepuisPage(doc.html)) return { url, pubDate: null, doc };
      } catch { /* mois sans reunion : suivant */ }
    }
    throw new Error("Monetary Policy Summary : introuvable dans le flux RSS et dans les 4 derniers mois");
  }

  async function sectionMPC(cle) {
    const { url, pubDate, doc: dejaLu } = await pageResumeMinutes();
    const html = htmlDe(dejaLu || (await lireDoc(url)), url);
    const sections = extraireResumeEtMinutes(html);
    return { texte: sections[cle], pubDate: pubDate || pubDateDepuisPage(html), source: url };
  }

  async function presseConference() {
    const items = (await lireRSS(RSS_NEWS)).sort(parDateDesc);
    const item = items.find((it) => /transcript.*(press conference|interview)|press conference.*transcript/i.test(it.titre));
    if (!item) throw new Error("Transcription conférence de presse / interview du Gouverneur : aucun item dans la fenêtre RSS actuelle");
    const doc = await lireDoc(item.lien);
    const texte = doc.format === "html" ? extraireTranscriptionBoE(doc.html) : texteDe(doc);
    if (!texte) throw new Error(`Transcription vide après retrait des questions (${item.lien})`);
    return { texte, pubDate: item.pubDate || (doc.format === "html" ? pubDateDepuisPage(doc.html) : null), source: item.lien };
  }

  async function discours() {
    const items = await lireRSS(RSS_SPEECHES);
    return assemblerDiscoursRecentsBoE(items, async (url) => extraireParagraphesDiscoursDocumentBoE(await lireDoc(url)).join("\n\n"));
  }

  // ── publications periodiques : RSS publications, avec URL previsible pour le Monetary Policy Report ──
  async function publication(motif, nom, urlsPrevisibles = () => []) {
    const items = (await lireRSS(RSS_PUBLICATIONS)).sort(parDateDesc);
    const item = items.find((it) => motif.test(it.titre));
    if (item) {
      const doc = await lireDoc(item.lien);
      return { texte: texteDe(doc), pubDate: item.pubDate || (doc.format === "html" ? pubDateDepuisPage(doc.html) : null), source: item.lien };
    }
    for (const url of urlsPrevisibles(maintenant())) {
      try {
        const doc = await lireDoc(url);
        const pubDate = doc.format === "html" ? pubDateDepuisPage(doc.html) : null;
        if (pubDate) return { texte: texteDe(doc), pubDate, source: url };
      } catch { /* pas de publication ce mois-la */ }
    }
    throw new Error(`${nom} : aucun item dans la fenêtre RSS actuelle`);
  }

  // Rapports de politique monetaire : fevrier, avril, juillet, novembre (verifie : fevrier/juillet/novembre 2026)
  const urlsMpr = (ref) => {
    const sortie = [];
    for (const annee of [ref.getUTCFullYear(), ref.getUTCFullYear() - 1]) {
      for (const mois of ["november", "july", "april", "february"]) sortie.push(`${BASE}/monetary-policy-report/${annee}/${mois}-${annee}`);
    }
    return sortie;
  };

  const CATEGORIES = {
    statement: () => sectionMPC("resume"),
    minutes: () => sectionMPC("minutes"),
    presseConference,
    discours,
    monetaryPolicyReport: () => publication(/^monetary policy report\b/i, "Monetary Policy Report", urlsMpr),
    beigeBook: () => publication(/agents['’]\s+summary of business conditions/i, "Agents' summary of business conditions"),
  };

  return async function fluxScraperBoE(categorie) {
    const fonction = CATEGORIES[categorie];
    if (!fonction) throw new Error(`Catégorie de flux BoE inconnue : "${categorie}"`);
    return await fonction();
  };
}

export const fluxScraperBoE = creerScraperFluxBoE();
export const CATEGORIES_FLUX_BOE = ["statement", "minutes", "presseConference", "discours", "monetaryPolicyReport", "beigeBook"];
