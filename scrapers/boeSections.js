// scrapers/boeSections.js
//
// Lecture des pages de la Bank of England (fonctions pures, aucun reseau).
//
// Structure REELLE observee le 21/12/2026 :
//   - /monetary-policy-summary-and-minutes/2026/december-2026 : UNE page, DEUX sections
//       <h2>Monetary Policy Summary, December 2026</h2>            (la decision, ~4 paragraphes)
//       <h2>Minutes of the Monetary Policy Committee meeting ending on 16 December 2026</h2>
//     suivie de "Other Monetary Policy Committee news" (a ignorer). "Published on 17 December 2026".
//   - transcription de l'interview du Gouverneur (/news/2026/december/the-governor-interview-transcript-...) :
//       <h2>Transcript</h2> puis des paragraphes dont le debut porte le locuteur en gras :
//       "**Sky News:** question..." / "**Governor:** reponse..." ; les paragraphes suivants sans
//       etiquette continuent le meme locuteur.
//
// statement (resume) et minutes sont deux documents DISTINCTS, comme statement et minutes du FOMC
// (sur la page, un seul texte les melangeait : le dedoublonnage par hash aurait supprime l'un des deux).

import * as cheerio from "cheerio";

const MOIS_EN = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

const nettoyer = (t) => String(t || "").replace(/\s+/g, " ").trim();

/** "Published on 17 December 2026" -> { annee, mois, jour } ; null si absent. */
export function extrairePublieLe(html) {
  const texte = nettoyer(cheerio.load(html)("body").text());
  const m = texte.match(/Published on (\d{1,2}) ([A-Za-z]+) (\d{4})/);
  if (!m) return null;
  const mois = MOIS_EN.indexOf(m[2].toLowerCase());
  return mois < 0 ? null : { annee: Number(m[3]), mois: mois + 1, jour: Number(m[1]) };
}

/** 12h00 a Londres (heure d'annonce des decisions du MPC) en date UTC, heure d'ete comprise. */
export function midiLondres(annee, mois, jour) {
  const approx = new Date(Date.UTC(annee, mois - 1, jour, 12));
  const heureLondres = Number(
    new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", hourCycle: "h23" }).format(approx)
  );
  return new Date(approx.getTime() - (heureLondres - 12) * 3600 * 1000);
}

/** Date de publication d'une page BoE (RSS absent) : jour affiche + 12h00 Londres, au format RSS. */
export function pubDateDepuisPage(html) {
  const j = extrairePublieLe(html);
  return j ? midiLondres(j.annee, j.mois, j.jour).toUTCString() : null;
}

/**
 * Paragraphes par section. regles : [{ nom, debut: RegExp }] testees sur le texte des <h2>.
 * Tout autre <h2> ferme la section en cours ("Other ... news", "Related links"...).
 */
export function paragraphesParSection(html, regles) {
  const $ = cheerio.load(html);
  const sortie = {};
  let courant = null;
  $("main h2, main p").each((_, el) => {
    const texte = nettoyer($(el).text());
    if (el.tagName.toLowerCase() === "h2") {
      courant = null;
      for (const r of regles) if (r.debut.test(texte)) { courant = r.nom; sortie[courant] = sortie[courant] || []; }
      return;
    }
    if (courant && texte) sortie[courant].push(texte);
  });
  return sortie;
}

/**
 * Resume + minutes d'une page "Monetary Policy Summary and minutes".
 * Lance une erreur explicite si une section manque : jamais de doublon silencieux.
 */
export function extraireResumeEtMinutes(html) {
  const s = paragraphesParSection(html, [
    { nom: "resume", debut: /^Monetary Policy Summary\b/i },
    { nom: "minutes", debut: /^Minutes of the Monetary Policy Committee\b/i },
  ]);
  if (!s.resume?.length) throw new Error("Page MPC : section « Monetary Policy Summary » introuvable");
  if (!s.minutes?.length) throw new Error("Page MPC : section « Minutes of the Monetary Policy Committee » introuvable");
  return { resume: s.resume.join("\n\n"), minutes: s.minutes.join("\n\n") };
}

// Locuteurs dont on garde la parole dans une conference de presse / interview : le Gouverneur et les
// membres du MPC. Tout autre intervenant (journaliste, media) est une question : exclu, pour ne pas
// attribuer a la BoE la formulation d'un journaliste.
const MEMBRES_MPC = /^(?:the\s+)?(?:governor|deputy governor|chief economist|chair|andrew bailey|bailey|breeden|sarah breeden|dhingra|swati dhingra|greene|megan greene|lombardelli|clare lombardelli|mann|catherine l\.? mann|pill|huw pill|ramsden|dave ramsden|taylor|alan taylor)\b/i;

export function estLocuteurBoE(etiquette) {
  return MEMBRES_MPC.test(nettoyer(etiquette).replace(/[:]+$/, ""));
}

/**
 * Transcription (interview du Gouverneur, conference de presse) : uniquement la parole de la BoE.
 * Etiquette = debut de paragraphe en gras ("Sky News:", "Governor:") ; un paragraphe sans etiquette
 * continue le locuteur precedent. L'etiquette est retiree du texte conserve.
 */
export function extraireTranscriptionBoE(html) {
  const $ = cheerio.load(html);
  const gardes = [];
  let locuteurBoE = false;
  let dansTranscription = false;

  $("main h2, main p").each((_, el) => {
    const tag = el.tagName.toLowerCase();
    const texte = nettoyer($(el).text());
    if (tag === "h2") { dansTranscription = /^transcript\b/i.test(texte); return; }
    if (!dansTranscription || !texte) return;

    const premier = $(el).contents().first();
    const gras = premier.length && /^(strong|b)$/i.test(premier[0].tagName || "") ? nettoyer(premier.text()) : "";
    const etiquette = gras && gras.split(/\s+/).length <= 6 ? gras.replace(/:\s*$/, "") : null;

    if (etiquette) {
      locuteurBoE = estLocuteurBoE(etiquette);
      const reste = nettoyer(texte.slice(texte.indexOf(gras) + gras.length)).replace(/^[:\s]+/, "");
      if (locuteurBoE && reste) gardes.push(reste);
      return;
    }
    if (locuteurBoE) gardes.push(texte);
  });
  return gardes.join("\n\n");
}
