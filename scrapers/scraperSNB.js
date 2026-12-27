// scrapers/scraperSNB.js
//
// Route par evenement (/scrape/central-bank) : meme lecture que le flux continu, texte seul.

import { fluxScraperSNB } from "./fluxScraperSNB.js";

export async function scraperSNB(categorie) {
  return (await fluxScraperSNB(categorie)).texte;
}
