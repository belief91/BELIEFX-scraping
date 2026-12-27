// scrapers/scraperRBA.js
//
// Route par evenement (/scrape/central-bank) : meme lecture que le flux continu, texte seul.
// L'ancienne version lisait l'index du SMP (sans contenu), une FSR perimee et declarait la
// conference de presse « non applicable ».

import { fluxScraperRBA } from "./fluxScraperRBA.js";

export async function scraperRBA(categorie) {
  return (await fluxScraperRBA(categorie)).texte;
}
