// scrapers/scraperBoJ.js
// Route historique /scrape/central-bank (texte seul). Elle delegue au scraper de flux : l'ancienne
// version prenait l'annexe « (Reference) » comme statement et ne lisait que l'en-tete des discours.

import { fluxScraperBoJ } from "./fluxScraperBoJ.js";

export async function scraperBoJ(categorie) {
  const { texte } = await fluxScraperBoJ(categorie);
  return texte;
}
