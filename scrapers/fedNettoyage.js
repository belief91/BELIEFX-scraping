// scrapers/fedNettoyage.js
//
// Nettoyage des textes de DISCOURS de la Fed avant le filtre mots-cles.
// Constat sur le fichier reel (state Fed du 12/12/2026, preuve d1-s28) :
// une phrase citee comme preuve contenait "...new lines of thinking.6
// Scenario Approach to Financial Stability Analysis Now I will turn to..."
// soit trois defauts de scraping :
//   1. un numero de note de bas de page colle a la phrase ("thinking.6")
//   2. un titre de section sans ponctuation, colle a la phrase suivante
//      (le filtre aplatit les retours a la ligne : un titre sans point
//      ne se separe plus de la phrase qui le suit)
//   3. des references bibliographiques (notes de bas de page) traitees
//      comme du texte du gouverneur
//
// Regles volontairement STRICTES : un paragraphe n'est ecarte que s'il
// porte une signature sans ambiguite. Un doute = on le garde (mieux
// vaut une reference en trop qu'une phrase de politique monetaire perdue).

const MOTS_BIBLIO =
  /\b(Journal of|Working Paper|Discussion Paper|NBER|FEDS Notes?|Staff Report|Staff Papers?|speech delivered|remarks at|Review of Economic|Quarterly Journal|American Economic Review|Brookings Papers?|SSRN|arXiv|doi\.org|pp\.|vol\.|No\. \d+)\b/i;
const AUTEUR_ANNEE_TITRE = /\(\d{4}[a-z]?\)\s*[,.]?\s*["“«]/;
// Reference "auteur (annee), \"titre\"" EN TETE de paragraphe : numero de note
// facultatif, "See"/"See also" facultatif, suite de noms, (AAAA), guillemet.
// Aucun mot-cle exige : ce motif est propre aux references.
const REFERENCE_EN_TETE =
  /^\s*(?:\d{1,3}[.)]?\s*)?(?:See(?: also)?\s+)?[\p{Lu}][\p{L}.,'’\u2010-\u2015\- &]{1,200}?\(\d{4}[a-z]?\),?\s*["“«]/u;
const NUMERO_NOTE = /^\s*(\d{1,3}|\[\d{1,3}\])[.)\s]\s*(See|Return to text|For |Data|Source|Note|The |This )/i;

export function estParagrapheBibliographique(texte) {
  const t = (texte || "").trim();
  if (!t) return false;
  if (/^Return to text\b/i.test(t)) return true;
  if (REFERENCE_EN_TETE.test(t)) return true;
  if (AUTEUR_ANNEE_TITRE.test(t) && MOTS_BIBLIO.test(t)) return true;
  if (/^\s*(\d{1,3}[.)]?\s*)?See\b/i.test(t) && /\(\d{4}[a-z]?\)/.test(t) && MOTS_BIBLIO.test(t)) return true;
  if (NUMERO_NOTE.test(t) && MOTS_BIBLIO.test(t) && t.length < 600) return true;
  return false;
}

const MOTS_VIDES = new Set(["of", "and", "the", "in", "to", "for", "a", "an", "on", "by", "with", "at", "from", "as", "or", "vs", "versus", "&"]);

/**
 * Titre de section : court, sans ponctuation finale, une seule "phrase",
 * et presque tous les mots significatifs en majuscule initiale
 * ("Scenario Approach to Financial Stability Analysis"). Une vraie phrase
 * se termine par une ponctuation ; "Thank you" (1 mot sur 2 en majuscule)
 * n'est pas un titre.
 */
export function estTitreDeSection(texte) {
  const t = (texte || "").trim();
  if (!t || t.length > 140) return false;
  if (/[.!?;:,”"“)]$/.test(t)) return false;
  if (/[.!?]\s+\S/.test(t)) return false;
  if (!/^[A-Z0-9]/.test(t)) return false;
  const mots = t.split(/\s+/);
  if (mots.length < 2 || mots.length > 14) return false;
  const significatifs = mots.filter((m) => !MOTS_VIDES.has(m.toLowerCase()));
  if (significatifs.length < 2) return false;
  const majuscules = significatifs.filter((m) => /^[A-Z0-9“"(]/.test(m)).length;
  return majuscules / significatifs.length >= 0.8;
}

/**
 * Numero de note colle a la fin d'une phrase : "thinking.6 Scenario..."
 * -> "thinking. Scenario...". Exige une lettre/guillemet avant le point
 * (jamais un chiffre : "3.8 percent" est intact) et une majuscule apres.
 */
export function retirerMarqueursNotes(texte) {
  return String(texte || "").replace(/(?<=[a-z”")])([.!?])\d{1,3}(?=\s+[A-Z“"(])/g, "$1");
}

export function nettoyerParagraphesDiscours(paragraphes) {
  return paragraphes.filter((p) => !estParagrapheBibliographique(p) && !estTitreDeSection(p));
}
