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
//   minutes              : Monetary policy account (ecb.mg...)
//   discours             : les N discours recents (ecb.sp...), avec locuteur
//   monetaryPolicyReport : Economic Bulletin ; beigeBook : Financial Stability Review
//                          (inchanges : delegues a scraperECB.js)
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
import { scraperECBAvecMeta } from "./scraperECB.js";
import { extraireParagraphesDiscoursECB, assemblerDiscoursRecentsECB, normaliserLienECB } from "./ecbDiscours.js";

const ECB_PRESS_RSS = "https://www.ecb.europa.eu/rss/press.html";

const RE_COMMUNIQUE_DECISION = /\/press\/pr\/date\/\d{4}\/html\/ecb\.mp\d{6}(?:_\d+)?~[0-9a-f]+\.en\.html?$/i;
const RE_DECLARATION = /\/press\/press_conference\/monetary-policy-statement\/\d{4}\/html\/ecb\.is\d{6}(?:_\d+)?~[0-9a-f]+\.en\.html?$/i;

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

async function lirePageHTML(url) {
  const response = await fetchAvecRetry(url);
  if (!response.ok) throw new Error(`Échec scraping page ECB (${url}) : HTTP ${response.status}`);
  return await response.text();
}

function paragraphesPage(html) {
  const $ = cheerio.load(html);
  const paragraphes = [];
  $("main p").each((_, el) => {
    const texte = $(el).text().replace(/\s+/g, " ").trim();
    if (texte.length > 0) paragraphes.push(texte);
  });
  return paragraphes.join("\n\n");
}

/**
 * @param {object} [deps] - injectables pour les tests hors reseau
 */
export function creerScraperFluxECB(deps = {}) {
  const {
    lireRSS: lireRSSBrut = () => lireItemsRSS(ECB_PRESS_RSS),
    lirePage = lirePageHTML,
    delegue = scraperECBAvecMeta,
  } = deps;

  // Les liens du flux contiennent "ecb.europa.eu//press" : normalises une fois pour toutes
  const lireRSS = async () => (await lireRSSBrut()).map((it) => ({ ...it, lien: normaliserLienECB(it.lien) }));

  async function statement() {
    const items = await lireRSS();
    const decision = items.find((it) => RE_COMMUNIQUE_DECISION.test(it.lien));
    if (!decision) throw new Error("Communiqué « Monetary policy decisions » : aucun item dans la fenêtre RSS actuelle");
    return { texte: paragraphesPage(await lirePage(decision.lien)), pubDate: decision.pubDate, source: decision.lien };
  }

  async function presseConference() {
    const items = await lireRSS();
    const declaration = items.find((it) => RE_DECLARATION.test(it.lien));
    if (!declaration) throw new Error("Monetary policy statement (with Q&A) : aucun item dans la fenêtre RSS actuelle");
    return { texte: paragraphesPage(await lirePage(declaration.lien)), pubDate: declaration.pubDate, source: declaration.lien };
  }

  async function discours() {
    const items = await lireRSS();
    return await assemblerDiscoursRecentsECB(items, async (url) => extraireParagraphesDiscoursECB(await lirePage(url)).join("\n\n"));
  }

  const CATEGORIES = {
    statement,
    presseConference,
    minutes: () => delegue("minutes"),
    discours,
    monetaryPolicyReport: () => delegue("monetaryPolicyReport"),
    beigeBook: () => delegue("beigeBook"),
  };

  return async function fluxScraperECB(categorie) {
    const fonction = CATEGORIES[categorie];
    if (!fonction) throw new Error(`Catégorie de flux ECB inconnue : "${categorie}"`);
    return await fonction();
  };
}

export const fluxScraperECB = creerScraperFluxECB();
export const CATEGORIES_FLUX_ECB = ["statement", "presseConference", "minutes", "discours", "monetaryPolicyReport", "beigeBook"];
