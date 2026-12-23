// scrapers/fluxScraperECB.js
//
// Scraper du FLUX CONTINU de la BCE. Miroir de scrapers/testScraperFed.js :
// meme contrat { texte, pubDate, source } (+ `autres`, `locuteur` pour les
// discours), memes 6 categories, utilise par /scrape/central-bank-meta.
//
// ISOLE de scrapers/scraperECB.js (production par evenement, texte seul) :
// ce fichier ne le modifie pas et ne change aucun de ses comportements.
//
// Equivalences avec la Fed (verifiees sur le flux press.xml du 18/12/2026) :
//   statement            : communique "Monetary policy decisions" (ecb.mp<AAMMJJ>),
//                          la decision de taux = le "FOMC statement"
//   presseConference     : "Monetary policy statement (with Q&A)" (ecb.is<AAMMJJ>),
//                          la declaration de la Presidente + questions-reponses
//   minutes              : Monetary policy account (ecb.mg...) : RSS puis page de decouverte
//   discours             : les N discours recents (ecb.sp...), avec locuteur
//   monetaryPolicyReport : Economic Bulletin ; beigeBook : Financial Stability Review
//                          (pages de decouverte + vraie date, voir scrapers/ecbLiens.js,
//                          comme fedLiens.js)
//
// TOUS FORMATS : chaque document est lu selon son format reel (HTML, PDF, TXT) via
// scrapers/lireDocument.js ; les liens acceptent .html, .pdf et .txt.
//
// Decision et conference sont deux documents distincts, comme statement et
// conference de presse a la Fed. Avec l'ancien mapping (meme page pour les
// deux), le dedoublonnage par hash faisait disparaitre la conference.
//
// PAS DE REPLI statement -> page de la declaration : si le communique est sorti
// de la fenetre RSS, la categorie echoue (erreur normale, ignoree par le flux)
// au lieu d'enregistrer la declaration comme un second "statement" plus recent,
// qui deplacerait bc_reference et relancerait une analyse IA inutile.

import * as cheerio from "cheerio";
import { fetchAvecRetry } from "./fetchUtils.js";
import { lireDocument, paragraphesDepuisTexte, EXTENSIONS_DOCUMENT } from "./lireDocument.js";
import { extraireParagraphesDiscoursDocument, assemblerDiscoursRecentsECB, normaliserLienECB } from "./ecbDiscours.js";
import { extraireDernierFSR, extraireDernierBulletin, extraireDernierCompteRendu, extrairePubDatePage } from "./ecbLiens.js";

const ECB_PRESS_RSS = "https://www.ecb.europa.eu/rss/press.html";
// Pages de decouverte (equivalents de mpr_default.htm / beige-book-default.htm de la Fed)
const ECB_ACCOUNTS_INDEX = "https://www.ecb.europa.eu/press/accounts/html/index.en.html";
const ECB_BULLETIN_INDEX = "https://www.ecb.europa.eu/press/economic-bulletin/html/index.en.html";
const ECB_FSR_INDEX = "https://www.ecb.europa.eu/press/financial-stability-publications/fsr/html/index.en.html";

const ecbListesAnnuelles = (annee) => [
  `https://www.ecb.europa.eu/press/accounts/${annee}/html/index_include.en.html`,
  `https://www.ecb.europa.eu/press/govcdec/mopo/${annee}/html/index_include.en.html`,
];

// Tous formats : une meme publication peut etre servie en HTML, PDF ou TXT.
const EXT = EXTENSIONS_DOCUMENT;
const RE_COMMUNIQUE_DECISION = new RegExp(`\\/press\\/pr\\/date\\/\\d{4}\\/(?:html|pdf)\\/ecb\\.mp\\d{6}(?:_\\d+)?~[0-9a-f]+\\.en\\.(?:${EXT})$`, "i");
const RE_DECLARATION = new RegExp(`\\/press\\/press_conference\\/monetary-policy-statement\\/\\d{4}\\/(?:html|pdf)\\/ecb\\.is\\d{6}(?:_\\d+)?~[0-9a-f]+\\.en\\.(?:${EXT})$`, "i");
const RE_COMPTE_RENDU = new RegExp(`\\/press\\/accounts\\/\\d{4}\\/(?:html|pdf)\\/ecb\\.mg\\d{6}~[0-9a-f]+\\.en\\.(?:${EXT})$`, "i");

async function lireItemsRSS(url) {
  const response = await fetchAvecRetry(url);
  if (!response.ok) throw new Error(`Échec lecture flux RSS ECB (${url}) : HTTP ${response.status}`);
  const xml = await response.text();
  const $ = cheerio.load(xml, { xmlMode: true });

  const items = [];
  $("item").each((_, el) => {
    items.push({
      titre: $(el).find("title").text().trim(),
      lien: normaliserLienECB($(el).find("link").text().trim()),
      pubDate: $(el).find("pubDate").first().text().trim() || $(el).find("dc\\:date").first().text().trim() || null,
    });
  });
  return items;
}

// Separateurs de section ("* * *", "***", "---") : jamais du contenu. Laisses tels quels, ils se
// retrouvaient colles aux phrases voisines ("... securities. *** The Governing Council ...").
const RE_SEPARATEUR = /^[\s*•·–—_=-]{2,}$/;

/**
 * Paragraphes d'une page. sansQuestions : retire les QUESTIONS DES JOURNALISTES de la conference
 * de presse. Sur la page reelle (ecb.is261217, 21/12/2026) chaque question est un paragraphe
 * ENTIEREMENT en gras, suivi de la reponse de la Presidente en texte normal. Sans ce filtre, une
 * question comme "The deposit rate is now at least within touching distance of the level the ECB
 * considers to be in the restrictive range" etait retenue puis citee comme preuve d'une position
 * de la BCE alors que c'est la formulation d'un journaliste.
 */
function paragraphesPage(html, { sansQuestions = false } = {}) {
  const $ = cheerio.load(html);
  const paragraphes = [];
  $("main p").each((_, el) => {
    const texte = $(el).text().replace(/\s+/g, " ").trim();
    if (texte.length === 0 || RE_SEPARATEUR.test(texte)) return;
    if (sansQuestions && texte.length > 20) {
      const gras = $(el).find("strong, b").text().replace(/\s+/g, " ").trim();
      if (gras.length >= 0.9 * texte.length) return; // question d'un journaliste
    }
    paragraphes.push(texte);
  });
  return paragraphes.join("\n\n");
}

/** Texte d'un document lu, quel que soit son format (voir lireDocument.js). */
function texteDocument(doc, options) {
  return doc.format === "html" ? paragraphesPage(doc.html, options) : paragraphesDepuisTexte(doc.texte).join("\n\n");
}

/** Page de decouverte : toujours du HTML. */
function htmlDocument(doc, url) {
  if (doc.format !== "html") throw new Error(`Page de découverte attendue en HTML (${url}) : format reçu ${doc.format}`);
  return doc.html;
}

/**
 * @param {object} [deps] - injectables pour les tests hors reseau (lireRSS, lireDoc)
 */
export function creerScraperFluxECB(deps = {}) {
  const {
    lireRSS: lireRSSBrut = () => lireItemsRSS(ECB_PRESS_RSS),
    lireDoc = lireDocument,
  } = deps;

  // Les liens du flux contiennent "ecb.europa.eu//press" : normalises une fois pour toutes
  const lireRSS = async () => (await lireRSSBrut()).map((it) => ({ ...it, lien: normaliserLienECB(it.lien) }));

  async function statement() {
    const items = await lireRSS();
    const decision = items.find((it) => RE_COMMUNIQUE_DECISION.test(it.lien));
    if (!decision) throw new Error("Communiqué « Monetary policy decisions » : aucun item dans la fenêtre RSS actuelle");
    return { texte: texteDocument(await lireDoc(decision.lien)), pubDate: decision.pubDate, source: decision.lien };
  }

  async function presseConference() {
    const items = await lireRSS();
    const declaration = items.find((it) => RE_DECLARATION.test(it.lien));
    if (!declaration) throw new Error("Monetary policy statement (with Q&A) : aucun item dans la fenêtre RSS actuelle");
    return { texte: texteDocument(await lireDoc(declaration.lien), { sansQuestions: true }), pubDate: declaration.pubDate, source: declaration.lien };
  }

  async function discours() {
    const items = await lireRSS();
    return await assemblerDiscoursRecentsECB(items, async (url) => extraireParagraphesDiscoursDocument(await lireDoc(url)).join("\n\n"));
  }

  // La page d'index des comptes rendus charge sa liste en JavaScript : son HTML ne contient aucun
  // lien (constat du 23/12/2026, aucun compte rendu ingere). Les listes annuelles
  // "index_include" sont, elles, en HTML statique. Annee precedente : debut janvier.
  async function decouvrirCompteRendu() {
    const annee = new Date().getUTCFullYear();
    const pages = [ECB_ACCOUNTS_INDEX, ...[annee, annee - 1].flatMap((a) => ecbListesAnnuelles(a))];
    const echecs = [];
    for (const page of pages) {
      try {
        return extraireDernierCompteRendu(htmlDocument(await lireDoc(page), page));
      } catch (err) {
        echecs.push(`${page} : ${err.message}`);
      }
    }
    throw new Error(`Compte rendu introuvable. ${echecs.join(" | ")}`);
  }

  // Comptes rendus : RSS d'abord (lien exact, meme fenetre que statement), puis page de
  // decouverte. Date = celle du nom du fichier (ecb.mgAAMMJJ).
  async function minutes() {
    const items = await lireRSS();
    const compteRendu = items.find((it) => RE_COMPTE_RENDU.test(it.lien));
    if (compteRendu) return { texte: texteDocument(await lireDoc(compteRendu.lien)), pubDate: compteRendu.pubDate, source: compteRendu.lien };
    const { url, pubDate } = await decouvrirCompteRendu();
    return { texte: texteDocument(await lireDoc(url)), pubDate, source: url };
  }

  // Publications periodiques : dernier numero de la page de decouverte + vraie date de la page.
  async function publicationPeriodique(urlIndex, extraireLien, nom) {
    const url = extraireLien(htmlDocument(await lireDoc(urlIndex), urlIndex));
    const doc = await lireDoc(url);
    // La date vient de la meta de la page HTML ; un PDF n'en porte pas : erreur plutot que date inventee
    const pubDate = doc.format === "html" ? extrairePubDatePage(doc.html) : null;
    if (!pubDate) throw new Error(`${nom} : date de publication introuvable dans ${url} (format ${doc.format}) : document ignore plutot que date inventee`);
    return { texte: texteDocument(doc), pubDate, source: url };
  }

  const CATEGORIES = {
    statement,
    presseConference,
    minutes,
    discours,
    monetaryPolicyReport: () => publicationPeriodique(ECB_BULLETIN_INDEX, extraireDernierBulletin, "Economic Bulletin"),
    beigeBook: () => publicationPeriodique(ECB_FSR_INDEX, extraireDernierFSR, "Financial Stability Review"),
  };

  return async function fluxScraperECB(categorie) {
    const fonction = CATEGORIES[categorie];
    if (!fonction) throw new Error(`Catégorie de flux ECB inconnue : "${categorie}"`);
    return await fonction();
  };
}

export const fluxScraperECB = creerScraperFluxECB();
export const CATEGORIES_FLUX_ECB = ["statement", "presseConference", "minutes", "discours", "monetaryPolicyReport", "beigeBook"];
