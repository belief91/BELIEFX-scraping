// scrapers/fedLiens.js
//
// Extraction du DERNIER document Beige Book / Monetary Policy Report a
// partir du HTML des pages de decouverte de la Fed. Fonctions pures
// (pas de reseau) : testables sur un HTML fige.
//
// Pourquoi ce fichier (constat verifie sur les vraies pages, 10/12/2026) :
//
// 1. Beige Book (beige-book-default.htm) : le tableau liste les parutions
//    de l'annee de la PLUS ANCIENNE a la PLUS RECENTE (14 janvier ->
//    25 novembre). L'ancien code prenait le PREMIER lien contenant
//    "beigebook" : il renvoyait donc toujours beigebook202601-summary.htm
//    (janvier 2026) au lieu de beigebook202611-summary.htm (25 novembre).
//
// 2. Monetary Policy Report (mpr_default.htm) : deux defauts cumules.
//    - Depuis 2025 le lien "HTML" de la page ne s'appelle plus
//      "...-mpr-summary.htm" mais "...-mpr-statement.htm" (et ce dernier
//      est le texte generique "Statement on Longer Run Goals", pas le
//      resume). L'ancien filtre "mpr-summary.htm" ne trouvait donc plus
//      rien apres 2024.
//    - Dans une meme annee, mars est liste avant juillet : le premier
//      lien trouve etait 2024-03-mpr-summary.htm (mars 2024).
//    Le vrai resume du rapport le plus recent est
//    {AAAA}-{MM}-mpr-summary.htm (present dans le menu de la page du
//    rapport) ; on l'obtient a partir du rapport le plus recent trouve.
//
// Dans les deux cas on choisit explicitement le plus recent (tri), sans
// dependre de l'ordre d'affichage de la page, et on retourne une vraie
// date de publication (tiree du nom du PDF de la meme ligne) pour que le
// document puisse etre pris en compte par bc-daily-package (qui exclut
// les documents sans pubDate).

import * as cheerio from "cheerio";

const BASE_FED = "https://www.federalreserve.gov";

function urlAbsolue(href) {
  if (href.startsWith("http")) return href;
  return `${BASE_FED}${href.startsWith("/") ? "" : "/"}${href}`;
}

// 14h00 heure de New York (heure de parution du Beige Book) -> format RSS (GMT)
function pubDateBeigeBook(aaaammjj) {
  const a = Number(aaaammjj.slice(0, 4));
  const m = Number(aaaammjj.slice(4, 6));
  const j = Number(aaaammjj.slice(6, 8));
  for (const decalage of [5, 4]) { // EST (UTC-5) puis EDT (UTC-4)
    const t = new Date(Date.UTC(a, m - 1, j, 14 + decalage));
    const heureNY = Number(
      new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hour12: false }).format(t)
    );
    if (heureNY === 14) return t.toUTCString();
  }
  return new Date(Date.UTC(a, m - 1, j, 19)).toUTCString();
}

// Date seule (pas d'heure fiable sur la page) -> minuit GMT
function pubDateJour(aaaammjj) {
  const a = Number(aaaammjj.slice(0, 4));
  const m = Number(aaaammjj.slice(4, 6));
  const j = Number(aaaammjj.slice(6, 8));
  return new Date(Date.UTC(a, m - 1, j)).toUTCString();
}

/**
 * Beige Book : retourne { url, pubDate } du numero le plus recent.
 * Les liens de resume ont la forme beigebookAAAANN-summary.htm (NN =
 * rang dans l'annee) ; le PDF de la meme ligne porte la date exacte
 * (BeigeBook_AAAAMMJJ.pdf).
 */
export function extraireDernierBeigeBook(html) {
  const $ = cheerio.load(html);
  const candidats = [];
  let courant = null;

  $("a").each((_, el) => {
    const href = $(el).attr("href") || "";
    const resume = href.match(/beigebook(\d{4})(\d{2})-summary\.htm/i);
    if (resume) {
      courant = { url: urlAbsolue(href), annee: Number(resume[1]), rang: Number(resume[2]), date: null };
      candidats.push(courant);
      return;
    }
    const pdf = href.match(/BeigeBook_(\d{8})\.pdf/i);
    if (pdf && courant && !courant.date) courant.date = pdf[1];
  });

  if (candidats.length === 0) {
    throw new Error("Beige Book : aucun lien de resume (beigebookAAAANN-summary.htm) trouve sur la page de decouverte");
  }

  // Tri par date du PDF quand elle est connue partout, sinon par (annee, rang)
  const toutesDates = candidats.every((c) => c.date);
  candidats.sort((a, b) =>
    toutesDates ? Number(b.date) - Number(a.date) : b.annee - a.annee || b.rang - a.rang
  );

  const dernier = candidats[0];
  return { url: dernier.url, pubDate: dernier.date ? pubDateBeigeBook(dernier.date) : null };
}

/**
 * Monetary Policy Report : retourne { url, pubDate } du resume du rapport
 * le plus recent. Reconnait les deux nommages de la page (…-mpr-summary.htm
 * jusqu'en 2024, …-mpr-statement.htm ensuite) et en deduit l'URL du resume.
 */
export function extraireDernierMPR(html) {
  const $ = cheerio.load(html);
  const candidats = [];
  let courant = null;

  $("a").each((_, el) => {
    const href = $(el).attr("href") || "";
    const rapport = href.match(/(\d{4})-(\d{2})-mpr-(?:summary|statement)\.htm/i);
    if (rapport) {
      courant = { annee: Number(rapport[1]), mois: Number(rapport[2]), date: null };
      candidats.push(courant);
      return;
    }
    const pdf = href.match(/(\d{8})_mprfullreport\.pdf/i);
    if (pdf && courant && !courant.date) courant.date = pdf[1];
  });

  if (candidats.length === 0) {
    throw new Error("Monetary Policy Report : aucun rapport (AAAA-MM-mpr-summary|statement.htm) trouve sur la page de decouverte");
  }

  candidats.sort((a, b) => b.annee - a.annee || b.mois - a.mois);
  const dernier = candidats[0];
  const mm = String(dernier.mois).padStart(2, "0");
  return {
    url: `${BASE_FED}/monetarypolicy/${dernier.annee}-${mm}-mpr-summary.htm`,
    pubDate: dernier.date ? pubDateJour(dernier.date) : null,
  };
}
