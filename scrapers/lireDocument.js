// scrapers/lireDocument.js
//
// Lecture d'un document QUEL QUE SOIT SON FORMAT : HTML, PDF, texte brut.
// Le format est decide sur le CONTENU (signature %PDF, balises HTML), puis sur le
// Content-Type, puis sur l'extension de l'URL : une URL en ".html" qui renvoie un PDF,
// ou un ".pdf" servi en text/html, est lu correctement.
//
// Retourne toujours { format, html } pour une page HTML, ou { format, texte } pour un PDF
// ou un texte brut. Aucune extraction par categorie ici : voir paragraphesDepuisTexte()
// pour remettre en paragraphes le texte d'un PDF ou d'un .txt.

import { createRequire } from "module";
import { fetchAvecRetry } from "./fetchUtils.js";

const require = createRequire(import.meta.url);

export const FORMATS_SUPPORTES = ["html", "pdf", "txt"];

/** Extensions de liens acceptees par les scrapers, tous formats confondus. */
export const EXTENSIONS_DOCUMENT = "html?|pdf|txt";

function enTexte(octets) {
  return Buffer.from(octets).toString("utf8").replace(/^\uFEFF/, "");
}

/** Detecte le format d'apres le contenu d'abord, puis Content-Type, puis extension. */
export function detecterFormat({ url = "", contentType = "", octets }) {
  const debut = enTexte(octets.subarray ? octets.subarray(0, 1024) : octets.slice(0, 1024)).trimStart();
  if (debut.startsWith("%PDF")) return "pdf";
  if (/^<(?:!doctype html|html|head|body|\?xml)/i.test(debut) || /<(?:html|body|main|article|p)[\s>]/i.test(debut)) return "html";
  const ct = String(contentType).toLowerCase();
  if (ct.includes("pdf")) return "pdf";
  if (ct.includes("html")) return "html";
  if (ct.startsWith("text/plain")) return "txt";
  const ext = (String(url).split(/[?#]/)[0].match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase();
  if (ext === "pdf") return "pdf";
  if (ext === "txt" || ext === "text") return "txt";
  return "html";
}

async function extraireTextePDF(octets) {
  const { PDFParse } = require("pdf-parse");
  const parser = new PDFParse({ data: Buffer.from(octets) });
  try {
    const resultat = await parser.getText();
    return String(resultat.text || "").trim();
  } finally {
    await parser.destroy();
  }
}

/** Interprete des octets deja telecharges (pur, testable hors reseau). */
export async function interpreterDocument({ url, contentType, octets }) {
  const format = detecterFormat({ url, contentType, octets });
  if (format === "pdf") {
    const texte = await extraireTextePDF(octets);
    if (!texte) throw new Error(`PDF sans texte extractible (document scanne ?) : ${url}`);
    return { format, texte };
  }
  if (format === "txt") return { format, texte: enTexte(octets).trim() };
  return { format, html: enTexte(octets) };
}

/** Telecharge puis interprete. */
export async function lireDocument(url) {
  const response = await fetchAvecRetry(url);
  if (!response.ok) throw new Error(`Échec téléchargement (${url}) : HTTP ${response.status}`);
  const octets = Buffer.from(await response.arrayBuffer());
  return interpreterDocument({ url, contentType: response.headers.get("content-type") || "", octets });
}

/**
 * Remet en paragraphes un texte de PDF / .txt : lignes d'une meme phrase recollees,
 * cesures de fin de ligne retirees, numeros de page et en-tetes/pieds repetes supprimes.
 */
// Mots qui, suivis d'un tiret, forment un vrai terme compose ("data-dependent",
// "meeting-by-meeting") : le tiret de fin de ligne est alors conserve. Sinon c'est une
// cesure typographique ("infla-" + "tion") et on recolle le mot.
const DEBUT_COMPOSE = /^(?:data|meeting|medium|long|short|second|price|wage|cross|non|post|pre|euro|high|low|well|so|ex|anti|self|mid|real|year|time|risk|policy|rate|three|two|one|four|five|six|by|up|down|over|under)$/i;

export function paragraphesDepuisTexte(texte) {
  const lignes = String(texte || "").replace(/\r/g, "").split("\n").map((l) => l.trim());

  // Lignes repetees sur plusieurs pages (en-tetes / pieds de page) : >= 3 occurrences, courtes
  const compte = new Map();
  for (const l of lignes) if (l && l.length < 90) compte.set(l, (compte.get(l) || 0) + 1);
  const repetees = new Set([...compte].filter(([, n]) => n >= 3).map(([l]) => l));

  const estNumeroPage = (l) =>
    /^(?:page\s+)?\d{1,3}(?:\s*(?:of|\/)\s*\d{1,3})?$/i.test(l) || /^-\s*\d{1,3}\s*-$/.test(l) || /^--\s*\d+\s+of\s+\d+\s*--$/i.test(l);

  const paragraphes = [];
  let courant = [];
  const clore = () => {
    if (courant.length) paragraphes.push(courant.join(" ").replace(/\s+/g, " ").trim());
    courant = [];
  };

  for (const l of lignes) {
    if (!l) { clore(); continue; }
    if (estNumeroPage(l) || repetees.has(l)) continue;
    const precedente = courant[courant.length - 1];
    if (precedente && /[A-Za-zÀ-ÿ]-$/.test(precedente) && /^[a-zà-ÿ]/.test(l)) {
      const motAvant = (precedente.slice(0, -1).match(/([A-Za-zÀ-ÿ]+)$/) || [])[1] || "";
      courant[courant.length - 1] = DEBUT_COMPOSE.test(motAvant)
        ? precedente + l //            terme compose : "data-" + "dependent" -> "data-dependent"
        : precedente.slice(0, -1) + l; // cesure : "infla-" + "tion" -> "inflation"
    } else {
      courant.push(l);
    }
  }
  clore();
  return paragraphes.filter(Boolean);
}
