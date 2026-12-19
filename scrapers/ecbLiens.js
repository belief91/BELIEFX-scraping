// scrapers/ecbLiens.js
//
// Miroir de scrapers/fedLiens.js pour la BCE : trouve le DERNIER document de
// chaque publication periodique a partir du HTML d'une page de decouverte, sans
// dependre de l'ordre d'affichage (tri explicite), et lit la VRAIE date de
// publication dans la page du document. Fonctions pures (aucun reseau).
//
// Correspondances (memes categories que la Fed) :
//   monetaryPolicyReport : Economic Bulletin   (equivalent du MPR / Beige Book)
//   beigeBook            : Financial Stability Review
//   minutes              : Monetary policy account (ecb.mg<AAMMJJ>)
//
// Verifie le 19/12/2026 : l'URL d'un FSR est .../fsr/html/ecb.fsr202611~e03b919d36.en.html
// et sa page porte <meta property="article:published_time" content="2026-11-18">.
// Les comptes rendus ont la forme .../accounts/2026/html/ecb.mg260122~5ca84e0f51.en.html.
// NON verifie sur page reelle : le nommage des liens de l'Economic Bulletin (on accepte
// eb202608.en.html ET ecb.eb202608~hash.en.html) et la presence de la meta de date sur
// les pages Bulletin/compte rendu (sinon : erreur explicite, jamais de date inventee).
//
// Sans pubDate, bc-daily-package ignore le document : on prefere donc echouer
// bruyamment que renvoyer un document sans date.
//
// Formats : les liens HTML et PDF sont reconnus ; a numero egal la version HTML est
// preferee (sa date de publication est lisible dans la page, pas celle d'un PDF).

import * as cheerio from "cheerio";

const BASE_ECB = "https://www.ecb.europa.eu";

function urlAbsolue(href) {
  if (/^https?:\/\//i.test(href)) return href.replace(/^(https?:\/\/[^/]+)\/\/+/, "$1/");
  return `${BASE_ECB}${href.startsWith("/") ? "" : "/"}${href}`;
}

/** "2026-11-18" -> "Wed, 18 Nov 2026 00:00:00 GMT" (jour seul, comme fedLiens.pubDateJour). */
export function pubDateDepuisJour(aaaa, mm, jj) {
  return new Date(Date.UTC(Number(aaaa), Number(mm) - 1, Number(jj))).toUTCString();
}

/** Date de publication reelle lue dans la page du document. null si absente. */
export function extrairePubDatePage(html) {
  const $ = cheerio.load(html);
  const brut =
    $('meta[property="article:published_time"]').attr("content") ||
    $('meta[name="article:published_time"]').attr("content") ||
    "";
  const m = brut.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? pubDateDepuisJour(m[1], m[2], m[3]) : null;
}

// Le plus recent ; a numero egal, la version HTML est preferee au PDF.
function plusRecent(candidats, cle, erreur) {
  if (candidats.length === 0) throw new Error(erreur);
  return candidats.sort((a, b) => b[cle] - a[cle] || Number(a.pdf) - Number(b.pdf))[0];
}

function liens(html) {
  const $ = cheerio.load(html);
  const hrefs = [];
  $("a").each((_, el) => {
    const href = $(el).attr("href");
    if (href) hrefs.push(href);
  });
  return hrefs;
}

/** FSR le plus recent : .../fsr/html/ecb.fsrAAAAMM~hash.en.html (tri par AAAAMM). */
export function extraireDernierFSR(html) {
  const candidats = [];
  for (const href of liens(html)) {
    const m = href.match(/\/fsr\/(?:html|pdf)\/ecb\.fsr(\d{4})(\d{2})~[0-9a-f]+\.en\.(html|pdf)$/i);
    if (m) candidats.push({ url: urlAbsolue(href), cle: Number(m[1] + m[2]), pdf: /pdf/i.test(m[3]) });
  }
  return plusRecent(candidats, "cle", "Financial Stability Review : aucun lien ecb.fsrAAAAMM~hash.en.html sur la page de decouverte").url;
}

/** Economic Bulletin le plus recent : eb202608.en.html ou ecb.eb202608~hash.en.html (tri par AAAANN). */
export function extraireDernierBulletin(html) {
  const candidats = [];
  for (const href of liens(html)) {
    const m = href.match(/\/economic-bulletin\/(?:html|pdf)\/(?:ecb\.)?eb(\d{4})(\d{2})(?:~[0-9a-f]+)?\.en\.(html|pdf)$/i);
    if (m) candidats.push({ url: urlAbsolue(href), cle: Number(m[1] + m[2]), pdf: /pdf/i.test(m[3]) });
  }
  return plusRecent(candidats, "cle", "Economic Bulletin : aucun lien ebAAAANN.en.html sur la page de decouverte").url;
}

/** Compte rendu le plus recent : .../accounts/AAAA/html/ecb.mgAAMMJJ~hash.en.html. Date = celle du nom. */
export function extraireDernierCompteRendu(html) {
  const candidats = [];
  for (const href of liens(html)) {
    const m = href.match(/\/press\/accounts\/\d{4}\/(?:html|pdf)\/ecb\.mg(\d{2})(\d{2})(\d{2})~[0-9a-f]+\.en\.(html|pdf)$/i);
    if (m) candidats.push({ url: urlAbsolue(href), cle: Number(m[1] + m[2] + m[3]), aa: m[1], mm: m[2], jj: m[3], pdf: /pdf/i.test(m[4]) });
  }
  const d = plusRecent(candidats, "cle", "Compte rendu : aucun lien ecb.mgAAMMJJ~hash.en.html sur la page de decouverte");
  return { url: d.url, pubDate: pubDateDepuisJour(`20${d.aa}`, d.mm, d.jj) };
}
