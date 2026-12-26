// scrapers/fluxScraperBoJ.js
//
// Flux continu de la Banque du Japon. Meme contrat que les flux Fed/ECB/BoE/BoC :
// { texte, pubDate, source } (+ locuteur, autres pour les discours), 6 categories.
// Structures verifiees sur boj.or.jp le 26/12/2026.
//
//   statement            : decision de politique monetaire (jamais les annexes « (Reference) »)
//   minutes              : Minutes of the Monetary Policy Meeting
//   presseConference     : conference reguliere du Gouverneur apres la reunion (japonais -> DeepL),
//                          questions des journalistes exclues
//   discours             : 5 discours recents des membres du Policy Board (PDF « Full Text »)
//   monetaryPolicyReport : Outlook Report, « The Bank's View » ; beigeBook : Summary of Opinions
//
// Les index annuels de la nouvelle annee renvoient 404 en janvier : repli sur l'annee precedente.

import * as cheerio from "cheerio";
import { fetchAvecRetry } from "./fetchUtils.js";
import { lireDocument, paragraphesDepuisTexte } from "./lireDocument.js";
import { assemblerDiscoursRecents } from "./fedDiscours.js";

const BASE = "https://www.boj.or.jp";
export const NB_DISCOURS_RECENTS_BOJ = 5;

const INDEX = {
  statement: (a) => `${BASE}/en/mopo/mpmdeci/state_${a}/index.htm`,
  minutes: (a) => `${BASE}/en/mopo/mpmsche_minu/minu_${a}/index.htm`,
  opinions: (a) => `${BASE}/en/mopo/mpmsche_minu/opinion_${a}/index.htm`,
  outlook: () => `${BASE}/en/mopo/outlook/index.htm`,
  discours: (a) => `${BASE}/en/about/press/koen_${a}/index.htm`,
  conference: (a) => `${BASE}/about/press/kaiken_${a}/index.htm`,
};

const MOIS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

/** « Dec. 18, 2026 » ou « 2026年12月 1日 » + heure de Tokyo -> Date UTC. */
export function dateTokyo(valeur, heure = "12:00") {
  const v = String(valeur || "").replace(/\s+/g, " ").trim();
  const [h, m] = heure.split(":").map(Number);
  const ja = v.match(/(\d{4})年\s*(\d{1,2})月\s*(\d{1,2})日/);
  if (ja) return new Date(Date.UTC(+ja[1], +ja[2] - 1, +ja[3], h - 9, m));
  const en = v.match(/^([A-Za-z]{3})[A-Za-z]*\.? (\d{1,2}), (\d{4})/);
  if (!en || !(en[1].toLowerCase() in MOIS)) return null;
  return new Date(Date.UTC(+en[3], MOIS[en[1].toLowerCase()], +en[2], h - 9, m));
}

/** Lignes d'un tableau d'index BoJ, dans l'ordre de la page (plus recent d'abord). */
export function lireLignes(html) {
  const $ = cheerio.load(html);
  return $("table tr").map((_, tr) => {
    const cellules = $(tr).children("td").map((__, td) => $(td).text().replace(/\s+/g, " ").trim()).get();
    const href = $(tr).find("a[href]").first().attr("href");
    if (cellules.length < 2 || !href) return null;
    return { cellules, lien: new URL(href, BASE).href };
  }).get();
}

/** Lien « Full Text » (PDF) d'une page de discours, ou null. */
export function lienTexteIntegral(html) {
  const $ = cheerio.load(html);
  const liens = $('a[href*="/data/"][href$=".pdf"]').map((_, a) => ({ href: $(a).attr("href"), texte: $(a).text() })).get();
  const choisi = liens.find((l) => /full text/i.test(l.texte)) || liens[0];
  return choisi ? new URL(choisi.href, BASE).href : null;
}

const BRUIT = /^(?:Not to be released until|Please contact the Secretariat|Please credit the source|\(English translation prepared)/i;

/** Texte anglais d'un PDF BoJ : puces retirees (elles empechaient le decoupage en phrases). */
export function nettoyerAnglais(texte) {
  return paragraphesDepuisTexte(String(texte || "").replace(/[⚫●•▪]/g, "\n\n"))
    .filter((p) => !BRUIT.test(p))
    .join("\n\n");
}

function decouperJa(texte, max = 1500) {
  const morceaux = [];
  let courant = "";
  for (const phrase of texte.split(/(?<=。)/)) {
    if (courant && courant.length + phrase.length > max) {
      morceaux.push(courant);
      courant = "";
    }
    courant += phrase;
  }
  if (courant) morceaux.push(courant);
  return morceaux;
}

/** Transcription japonaise -> paragraphes des seules REPONSES (（答）), lignes du PDF recollees. */
export function extraireReponsesJa(texte) {
  const lignes = String(texte || "").replace(/\r/g, "").split("\n").map((l) => l.trim())
    .filter((l) => l && !/^\d{1,3}$/.test(l) && !/^-+\s*\d+\s+of\s+\d+\s*-+$/i.test(l) && !/^以[\s　]*上$/.test(l));
  const blocs = lignes.join("").split(/([（(]\s*[問答]\s*[）)])/);
  const reponses = [];
  for (let i = 1; i < blocs.length; i += 2) {
    if (blocs[i].includes("答") && blocs[i + 1]) reponses.push(...decouperJa(blocs[i + 1].trim()));
  }
  return reponses;
}

let traducteur = null;
async function traduireDeepL(paragraphes) {
  if (!process.env.DEEPL_API_KEY) throw new Error("DEEPL_API_KEY manquante : conférence BoJ (japonais) non traduite");
  if (!traducteur) {
    const deepl = await import("deepl-node");
    traducteur = new deepl.Translator(process.env.DEEPL_API_KEY);
  }
  const sortie = [];
  for (let i = 0; i < paragraphes.length; i += 10) {
    const resultats = await traducteur.translateText(paragraphes.slice(i, i + 10), "ja", "en-US");
    resultats.forEach((r) => sortie.push(r.text));
  }
  return sortie;
}

async function lirePageHttp(url) {
  const response = await fetchAvecRetry(url);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Échec lecture page BoJ (${url}) : HTTP ${response.status}`);
  return response.text();
}

export function creerScraperFluxBoJ(deps = {}) {
  const { lirePage = lirePageHttp, lireDoc = lireDocument, traduire = traduireDeepL, maintenant = () => new Date() } = deps;
  // Une conference = environ 19 000 caracteres DeepL et le flux passe 4 fois par jour : on ne
  // retraduit pas un document deja traduit tant que le service tourne.
  const traductions = new Map();

  async function lignes(type, motif) {
    const annee = new Date(maintenant().getTime() + 9 * 3600 * 1000).getUTCFullYear();
    const urls = [...new Set([INDEX[type](annee), INDEX[type](annee - 1)])];
    for (const url of urls) {
      const html = await lirePage(url);
      if (!html) continue;
      const trouvees = lireLignes(html).filter(motif);
      if (trouvees.length) return trouvees;
    }
    throw new Error(`BoJ ${type} : aucun document trouvé (${urls.join(" , ")})`);
  }

  async function lireTexteAnglais(url) {
    const doc = await lireDoc(url);
    if (doc.format === "html") throw new Error(`Document BoJ attendu en PDF (${url})`);
    const texte = nettoyerAnglais(doc.texte);
    if (!texte) throw new Error(`Document BoJ sans texte exploitable (${url})`);
    return texte;
  }

  async function dernier(type, motif, heure) {
    const [ligne] = await lignes(type, motif);
    const date = dateTokyo(ligne.cellules[0], heure);
    return { texte: await lireTexteAnglais(ligne.lien), pubDate: date ? date.toUTCString() : null, source: ligne.lien };
  }

  async function presseConference() {
    const [ligne] = await lignes("conference", (l) => /^総裁定例記者会見/.test(l.cellules[1]) && /\.pdf$/i.test(l.lien));
    if (!traductions.has(ligne.lien)) {
      const doc = await lireDoc(ligne.lien);
      const reponses = extraireReponsesJa(doc.texte);
      if (!reponses.length) throw new Error(`Conférence BoJ : aucune réponse （答） trouvée (${ligne.lien})`);
      traductions.set(ligne.lien, (await traduire(reponses)).join("\n\n"));
    }
    const date = dateTokyo(ligne.cellules[0], "17:00");
    return { texte: traductions.get(ligne.lien), pubDate: date ? date.toUTCString() : null, source: ligne.lien };
  }

  async function lireDiscours(url) {
    const page = await lirePage(url);
    if (!page) throw new Error(`Discours BoJ introuvable (${url})`);
    const integral = lienTexteIntegral(page);
    if (!integral) throw new Error(`Discours BoJ sans texte intégral (${url})`);
    return lireTexteAnglais(integral);
  }

  async function discours() {
    const candidats = await lignes("discours", (l) => /Governor|Member of the Policy Board/i.test(l.cellules[1]) && /\/koen_\d{4}\//.test(l.lien));
    const retenus = [];
    let premiereErreur = null;
    for (const l of candidats) {
      if (retenus.length >= NB_DISCOURS_RECENTS_BOJ) break;
      try {
        const texte = await lireDiscours(l.lien);
        const date = dateTokyo(l.cellules[0], "10:30");
        const nom = l.cellules[1].split(/[\s,]+/)[0];
        retenus.push({ lien: l.lien, texte, pubDate: date ? date.toUTCString() : null, locuteur: nom.charAt(0) + nom.slice(1).toLowerCase() });
      } catch (error) {
        premiereErreur ||= error;
      }
    }
    if (!retenus.length) throw premiereErreur || new Error("Discours BoJ : aucun discours lisible");
    const parLien = new Map(retenus.map((r) => [r.lien, r]));
    const resultat = await assemblerDiscoursRecents(retenus, async (url) => parLien.get(url).texte, NB_DISCOURS_RECENTS_BOJ);
    const nom = (url) => parLien.get(url)?.locuteur || null;
    return {
      ...resultat,
      locuteur: nom(resultat.source),
      ...(resultat.autres ? { autres: resultat.autres.map((a) => ({ ...a, locuteur: nom(a.source) })) } : {}),
    };
  }

  const CATEGORIES = {
    statement: () => dernier("statement", (l) => /^(?:Statement on Monetary Policy|Change in the Guideline for Money Market Operations)/i.test(l.cellules[1]), "12:00"),
    minutes: () => dernier("minutes", (l) => /\/g\d{6}\.pdf$/i.test(l.lien), "08:50"),
    presseConference,
    discours,
    monetaryPolicyReport: () => dernier("outlook", (l) => /\/gor\d{4}a\.pdf$/i.test(l.lien), "12:00"),
    beigeBook: () => dernier("opinions", (l) => /\/opi\d{6}\.pdf$/i.test(l.lien), "08:50"),
  };

  return async function fluxScraperBoJ(categorie) {
    const fonction = CATEGORIES[categorie];
    if (!fonction) throw new Error(`Catégorie de flux BoJ inconnue : "${categorie}"`);
    return await fonction();
  };
}

export const fluxScraperBoJ = creerScraperFluxBoJ();
