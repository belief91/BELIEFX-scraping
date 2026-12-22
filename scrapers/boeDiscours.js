// scrapers/boeDiscours.js
//
// Discours de la Bank of England : locuteur, texte propre, lecture de PLUSIEURS discours recents.
// Miroir de scrapers/fedDiscours.js et scrapers/ecbDiscours.js. Source : flux /rss/speeches.
//
// Structure REELLE observee (flux speeches + pages, 21/12/2026) :
//   - lien : /speech/2026/december/sarah-breeden-speech-at-the-society-of-professional-economists-annual-conference
//     Le nom n'est dans le lien que pour certains discours ("remarks-at-the-edinburgh-chamber-of-commerce" n'en
//     a pas) : le locuteur vient d'abord du titre RSS ("... − speech by Clare Lombardelli", "Remarks by Huw Pill"),
//     puis du debut du lien.
//   - une page de discours contient, avant et apres le texte, des lignes de metadonnees ("Given at ...",
//     "Published on ...") et, autour des graphiques, "Figure n", "Source(s) :", "Notes :" : retirees.
//   - une meme allocution peut exister en PDF (/-/media/boe/files/speech/...pdf) : lue via lireDocument.js.

import * as cheerio from "cheerio";
import { estNoteDeReference, nettoyerParagraphesDiscours, retirerMarqueursNotes } from "./fedNettoyage.js";
import { assemblerDiscoursRecents } from "./fedDiscours.js";
import { paragraphesDepuisTexte } from "./lireDocument.js";

export const NB_DISCOURS_RECENTS_BOE = 5;

const RE_LIEN_DISCOURS = /bankofengland\.co\.uk\/(?:speech\/\d{4}\/[a-z]+\/[^/?#]+|-\/media\/boe\/files\/speech\/[^?#]+\.pdf)\/?$/i;

export function estLienDiscoursBoE(lien) {
  return RE_LIEN_DISCOURS.test(String(lien || ""));
}

const PARTICULES = /^(?:de|van|von|der|di|da|le|la)$/i;

function nomDeFamille(nom) {
  const mots = String(nom).replace(/[.,;]+$/g, "").split(/\s+/).filter(Boolean);
  if (mots.length === 0) return null;
  let i = mots.length - 1;
  while (i > 0 && PARTICULES.test(mots[i - 1])) i--; // "de Cos" : garder la particule avec le nom
  return mots.slice(i).join(" ");
}

/**
 * Nom de famille du locuteur d'un discours BoE.
 *   titre : "The low-gear labour market − speech by Clare Lombardelli" -> "Lombardelli"
 *           "Homophones – Remarks by Huw Pill" -> "Pill"
 *   lien  : /speech/2026/november/clare-lombardelli-speech-at-... -> "Lombardelli" (si le titre n'en donne pas)
 * null si ni l'un ni l'autre : la verification des noms ne couvre alors pas ce discours.
 */
export function locuteurDepuisItemBoE({ titre, lien }) {
  const t = String(titre || "").trim();
  const m = t.match(/(?:speech|remarks|lecture|keynote|address|statement|testimony|fireside chat|interview)\s+(?:by|from|with)\s+(?:(?:Mr|Ms|Mrs|Dr|Professor|Prof|Sir|Dame|Lord)\.?\s+)?(.+?)\s*$/i);
  if (m) {
    const nom = nomDeFamille(m[1].split(/\s+(?:at|on|to|in|for)\s+/i)[0]);
    if (nom) return nom;
  }
  const slug = (String(lien || "").match(/\/speech\/\d{4}\/[a-z]+\/([^/?#]+)/i) || [])[1] || "";
  const s = slug.match(/^((?:[a-z]+-){1,3}[a-z]+?)-(?:speech|remarks|fireside|panel|lecture|keynote|opening|closing|nomura|conference)\b/i);
  if (s) {
    const mots = s[1].split("-").filter((x) => x.length > 1 || /^[a-z]$/i.test(x));
    // un nom : 2 a 4 mots ("catherine-l-mann", "jon-hall") ; sinon pas un nom
    if (mots.length >= 2 && mots.length <= 4) return nomDeFamille(mots.join(" ").replace(/\b([a-z])/g, (c) => c.toUpperCase()));
  }
  return null;
}

const LIGNES_A_IGNORER = [
  /^Given at\b/i,
  /^Published on\b/i,
  /^(?:Source|Sources|Notes?|Footnotes?)\s*[:.]/i,
  /^(?:Figure|Chart|Table|Box)\s*\d+/i,
  /^Latest observation/i,
  /AI-generated content may be incorrect/i,
  /^The image shows\b/i,
];

export function extraireParagraphesDiscoursBoE(html, selecteur = "main p") {
  const $ = cheerio.load(html);
  const paragraphes = [];
  $(selecteur).each((_, el) => {
    const $el = $(el).clone();
    $el.find("a").each((__, a) => {
      const t = $(a).text().trim();
      const href = $(a).attr("href") || "";
      if (/^\[?\d{1,3}\]?$/.test(t) && (href.startsWith("#") || /foot|fn/i.test(href))) $(a).remove();
    });
    $el.find("sup").remove();
    const brut = $el.text().replace(/\s+/g, " ").trim();
    const texte = retirerMarqueursNotes(brut.replace(/\s*\[\s*\]/g, "")).trim();
    if (!texte || LIGNES_A_IGNORER.some((r) => r.test(texte))) return;
    if (estNoteDeReference(texte) && /^\s*\d{1,3}[.)]?\s/.test(texte)) return;
    paragraphes.push(texte);
  });
  return nettoyerParagraphesDiscours(paragraphes);
}

export function extraireParagraphesDiscoursTexteBoe(texte) {
  const sansAppels = (p) => p.replace(/([.!?;:])\d{1,3}(?=\s|$)/g, "$1");
  const paragraphes = paragraphesDepuisTexte(texte)
    .map((p) => retirerMarqueursNotes(sansAppels(p)).trim())
    .filter((p) => p && !LIGNES_A_IGNORER.some((r) => r.test(p)) && !(estNoteDeReference(p) && /^\s*\d{1,3}[.)]?\s/.test(p)));
  return nettoyerParagraphesDiscours(paragraphes);
}

export function extraireParagraphesDiscoursDocumentBoE(doc) {
  return doc.format === "html" ? extraireParagraphesDiscoursBoE(doc.html) : extraireParagraphesDiscoursTexteBoe(doc.texte);
}

/** Discours recents du flux /rss/speeches : { texte, pubDate, source, locuteur, autres? }. */
export async function assemblerDiscoursRecentsBoE(items, lireDiscours, nombre = NB_DISCOURS_RECENTS_BOE) {
  const discours = (items || []).filter((it) => estLienDiscoursBoE(it.lien));
  if (discours.length === 0) throw new Error("Discours : aucun discours dans la fenêtre RSS actuelle");
  const locuteurParLien = new Map(discours.map((it) => [it.lien, locuteurDepuisItemBoE(it)]));
  const resultat = await assemblerDiscoursRecents(discours, lireDiscours, nombre);
  return {
    ...resultat,
    locuteur: locuteurParLien.get(resultat.source) || null,
    ...(resultat.autres ? { autres: resultat.autres.map((a) => ({ ...a, locuteur: locuteurParLien.get(a.source) || null })) } : {}),
  };
}
