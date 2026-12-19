// scrapers/ecbDiscours.js
//
// Discours de la BCE : extraction propre du texte, locuteur et lecture de
// PLUSIEURS discours recents par passage. Miroir de scrapers/fedDiscours.js.
//
// Structure REELLE observee (flux press.xml + page ecb.sp261209, 18/12/2026) :
//   - titre RSS d'un discours : "Frank Elderson: Bank resilience in the age of AI"
//     (nom complet AVANT les deux-points) ; une interview est sous /press/inter/
//     (ecb.in...), un discours sous /press/key/ (ecb.sp<AAMMJJ>[_n]~hash).
//   - un discours peut n'exister qu'en PDF dans le flux (".en.pdf") : ignore,
//     le texte HTML est la seule source fiable.
//   - marqueur de note : "[<a href="#footnote.1">1</a>]" -> apres retrait du
//     lien il reste des crochets vides "[]".
//   - les titres de section sont des <h2>, hors du selecteur "main p".
//
// Contrairement a la Fed (surname dans l'URL), l'URL d'un discours BCE ne
// contient pas le nom du locuteur : on le tire du titre RSS.

import * as cheerio from "cheerio";
import { estNoteDeReference, nettoyerParagraphesDiscours, retirerMarqueursNotes } from "./fedNettoyage.js";
import { assemblerDiscoursRecents } from "./fedDiscours.js";

export const NB_DISCOURS_RECENTS_ECB = 5;

const SELECTEUR_NOTES = ".footnotes, [id^='footnote'], dl";

/** Un discours exploitable : page HTML anglaise ecb.sp<AAMMJJ>, jamais un PDF ni une interview. */
export function estLienDiscoursECB(lien) {
  return /\/ecb\.sp\d{6}(?:_\d+)?~[0-9a-f]+\.en\.html?$/i.test(String(lien || ""));
}

/** "https://www.ecb.europa.eu//press/..." -> "https://www.ecb.europa.eu/press/..." */
export function normaliserLienECB(lien) {
  return String(lien || "").replace(/^(https?:\/\/[^/]+)\/\/+/, "$1/");
}

/**
 * Nom de famille du locuteur depuis le titre RSS.
 *   "Philip R. Lane: The euro yield curve" -> "Lane"
 *   "Boris Vujčić: The AI opportunity ..."  -> "Vujčić"
 * Retourne null si le titre n'a pas la forme "Nom: Titre".
 */
export function locuteurDepuisTitre(titre) {
  const t = String(titre || "").trim();
  const i = t.indexOf(":");
  if (i <= 0) return null;
  const prefixe = t.slice(0, i).trim();
  if (prefixe.length > 60 || /\d/.test(prefixe)) return null;
  const premierNom = prefixe.split(",")[0].trim(); // "A, B" (plusieurs intervenants) : le premier
  const mots = premierNom.split(/\s+/).filter(Boolean);
  if (mots.length < 2) return null;
  return mots[mots.length - 1];
}

/**
 * Paragraphes propres d'une page de discours BCE : sans marqueurs de notes
 * ("[1]"), sans notes de bas de page, sans titres ni references.
 */
export function extraireParagraphesDiscoursECB(html, selecteur = "main p") {
  const $ = cheerio.load(html);
  const paragraphes = [];

  $(selecteur).each((_, el) => {
    if ($(el).closest(SELECTEUR_NOTES).length > 0) return; // zone de notes de bas de page

    const $el = $(el).clone();
    $el.find("a").each((__, a) => {
      const texteLien = $(a).text().trim();
      const href = $(a).attr("href") || "";
      if (/^\[?\d{1,3}\]?$/.test(texteLien) && (href.startsWith("#") || /foot|fn/i.test(href))) $(a).remove();
    });
    $el.find("sup").remove();
    $el.find("br").replaceWith(" ");

    const brut = $el.text().replace(/\s+/g, " ").trim();
    // crochets laisses vides par le retrait du lien de note : "AI[], and" -> "AI, and"
    const texte = retirerMarqueursNotes(brut.replace(/\s*\[\s*\]/g, "")).trim();
    if (texte.length === 0) return;
    if (estNoteDeReference(texte) && /^\s*\d{1,3}[.)]?\s/.test(texte)) return; // "12. See ..." : note
    paragraphes.push(texte);
  });

  return nettoyerParagraphesDiscours(paragraphes);
}

/**
 * Discours recents du flux RSS (HTML anglais uniquement), le plus recent
 * d'abord, avec le locuteur de chacun. Meme contrat que la Fed :
 * { texte, pubDate, source, locuteur, autres? }.
 */
export async function assemblerDiscoursRecentsECB(items, lireDiscours, nombre = NB_DISCOURS_RECENTS_ECB) {
  const discours = (items || [])
    .filter((it) => estLienDiscoursECB(it.lien))
    .map((it) => ({ ...it, lien: normaliserLienECB(it.lien) }));
  if (discours.length === 0) throw new Error("Discours : aucun discours HTML dans la fenêtre RSS actuelle");

  const locuteurParLien = new Map(discours.map((it) => [it.lien, locuteurDepuisTitre(it.titre)]));
  const resultat = await assemblerDiscoursRecents(discours, lireDiscours, nombre);

  return {
    ...resultat,
    locuteur: locuteurParLien.get(resultat.source) || null,
    ...(resultat.autres
      ? { autres: resultat.autres.map((a) => ({ ...a, locuteur: locuteurParLien.get(a.source) || null })) }
      : {}),
  };
}
