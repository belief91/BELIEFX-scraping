// scrapers/fedPresse.js
//
// Nettoyage de la transcription PDF de la conference de presse du FOMC.
// Constat (28/12/2026, state Fed en production) : le texte brut du PDF partait tel quel a
// l'analyse. Les QUESTIONS DES JOURNALISTES etaient lues comme des propos de la Fed (une
// question du Washington Examiner etait affichee comme preuve) et les en-tetes de page
// coupaient les phrases. Seules les prises de parole du president sont conservees.
// Fonction pure, sans reseau.

const EN_TETE = /^.*Press Conference\s+(?:PRELIMI?NARY|FINAL)\s*$/i;
const PAGE = /^(?:Page\s+\d+\s+of\s+\d+|--\s*\d+\s+of\s+\d+\s*--)$/i;

// Prise de parole : au moins deux mots en capitales suivis d'un point, en debut de ligne
// ("CHAIRMAN WARSH.", "CHAIR POWELL.", "MICHELLE SMITH.", "NICK TIMIRAOS.")
const MOT = "(?:(?:Mc|Mac|De)?[A-Z][A-Z’'\\-]+|[A-Z]\\.)";
const ORATEUR = new RegExp(`^(${MOT}(?:[ \\t]+${MOT}){1,3})\\.(?=\\s|$)`);
const PRESIDENT = /^(?:VICE[ \-])?CHAIR/;

const aplatir = (lignes) => lignes.join(" ").replace(/\s+/g, " ").trim();

export function nettoyerTranscriptionFed(texte) {
  const lignes = String(texte || "")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !EN_TETE.test(l) && !PAGE.test(l));

  const tours = [];
  let courant = null;
  for (const ligne of lignes) {
    const m = ligne.match(ORATEUR);
    if (m) {
      courant = { orateur: m[1], lignes: [ligne.slice(m[0].length).trim()] };
      tours.push(courant);
    } else if (courant) {
      courant.lignes.push(ligne);
    }
  }

  const president = tours.filter((t) => PRESIDENT.test(t.orateur)).map((t) => aplatir(t.lignes)).filter(Boolean);
  // Format inconnu (aucune prise de parole du president reconnue) : on garde le texte sans ses en-tetes
  return president.length > 0 ? president.join("\n\n") : aplatir(lignes);
}

/** Retire la mention d'embargo en tete du communique, precedee ou non de la date. */
export function retirerMentionEmbargo(texte) {
  return String(texte || "").replace(/^\s*(?:[A-Z][a-z]+ \d{1,2}, \d{4}\s+)?For (?:immediate )?release(?: at [^\n]*?[ECMP][SD]T)?\s*/, "");
}
