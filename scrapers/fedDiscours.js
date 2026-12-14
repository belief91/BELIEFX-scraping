// scrapers/fedDiscours.js
//
// Discours de la Fed : extraction propre du texte et lecture de PLUSIEURS
// discours recents par passage.
//
// Pourquoi plusieurs : l'ancien scraper ne lisait que le premier item du
// flux RSS a chaque passage (4 par jour). Deux discours publies entre deux
// passages = un discours perdu, alors que c'est precisement dans les
// discours individuels que se voit une derive de ton avant la decision.
// On lit donc les N discours les plus recents ; la deduplication par hash
// et par URL (bc_documents) evite tout doublon cote flux.

import * as cheerio from "cheerio";
import { nettoyerParagraphesDiscours, retirerMarqueursNotes } from "./fedNettoyage.js";

export const NB_DISCOURS_RECENTS = 5;

/**
 * Paragraphes propres d'une page de discours : sans marqueurs de notes
 * (<sup>, ancres numeriques), sans titres de section, sans references
 * bibliographiques.
 */
export function extraireParagraphesDiscours(html, selecteur = "#article p") {
  const $ = cheerio.load(html);
  const paragraphes = [];

  $(selecteur).each((_, el) => {
    const $el = $(el).clone();
    $el.find("sup").remove();
    $el.find("a").each((__, a) => {
      const texteLien = $(a).text().trim();
      const href = $(a).attr("href") || "";
      if (/^\[?\d{1,3}\]?$/.test(texteLien) && (href.startsWith("#") || /foot|fn/i.test(href))) $(a).remove();
    });
    const texte = retirerMarqueursNotes($el.text().replace(/\s+/g, " ").trim());
    if (texte.length > 0) paragraphes.push(texte);
  });

  return nettoyerParagraphesDiscours(paragraphes);
}

/**
 * Lit le discours le plus recent (obligatoire : son echec fait echouer la
 * categorie, comme avant) et jusqu'a nombre-1 discours precedents
 * (facultatifs : un echec isole est ignore, jamais bloquant).
 * Retourne { texte, pubDate, source, autres? } - `autres` n'existe que s'il
 * y a au moins un discours supplementaire, ce qui garde le contrat
 * historique { texte, pubDate, source } inchange pour les consommateurs.
 */
export async function assemblerDiscoursRecents(items, lireDiscours, nombre = NB_DISCOURS_RECENTS) {
  if (!Array.isArray(items) || items.length === 0) throw new Error("Discours : aucun item dans le flux");

  const [premier, ...suivants] = items;
  const principal = {
    texte: await lireDiscours(premier.lien),
    pubDate: premier.pubDate || null,
    source: premier.lien,
  };

  const vus = new Set([premier.lien]);
  const candidats = [];
  for (const item of suivants) {
    if (candidats.length >= nombre - 1) break;
    if (!item.lien || vus.has(item.lien)) continue;
    vus.add(item.lien);
    candidats.push(item);
  }

  const lectures = await Promise.allSettled(candidats.map((item) => lireDiscours(item.lien)));
  const autres = [];
  lectures.forEach((lecture, i) => {
    if (lecture.status === "fulfilled" && lecture.value) {
      autres.push({ texte: lecture.value, pubDate: candidats[i].pubDate || null, source: candidats[i].lien });
    }
  });

  return autres.length > 0 ? { ...principal, autres } : principal;
}
