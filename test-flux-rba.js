// Tests HORS RESEAU du flux RBA, sur des extraits du balisage reel du 27/12/2026.
// Usage : node test-flux-rba.js
import assert from "node:assert/strict";
import { creerScraperFluxRBA, dateSydney, lireListeDiscours, paragraphesRBA, reponsesConference } from "./scrapers/fluxScraperRBA.js";

const B = "https://www.rba.gov.au";
const entree = (url, titre, type, date, qui) => `<div>
  <h3 class="title rss-speech-title"><a href="${url}" class="rss-speech-html"><span itemprop="headline">${titre}</span></a></h3>
  <div class="meta"><span class="date"><time class="datetime" datetime="${date}">x</time></span><span class="event-type">${type}</span></div>
  <p class="content"><strong class="author-name rss-speech-speaker">${qui}</strong>, <span>Governor</span></p>
</div>`;
const page = (corps, cree = "") => `<!DOCTYPE html><html><head>${cree ? `<meta name="dcterms.created" content="${cree}">` : ""}</head><body><nav><p>Menu</p></nav><div id="content">${corps}</div></body></html>`;

const LISTE = page(
  entree("/speeches/2026/sp-ag-2026-12-15.html", "Managing reserves", "Speech", "2026-12-15T09:30+11:00", "Christopher Kent") +
  entree("/speeches/2026/mc-gov-2026-12-08.html", "Monetary Policy Decision", "Media Conference", "2026-12-08T15:30+11:00", "Michele Bullock") +
  entree("/speeches/2026/sp-fireside.html", "Fireside", "Fireside Chat", "2026-12-01T19:15+11:00", "Michele Bullock") +
  entree("/speeches/2026/mc-gov-2026-11-03.html", "Monetary Policy Decision", "Media Conference", "2026-11-03T15:30+11:00", "Michele Bullock") +
  [1, 2, 3, 4].map((i) => entree(`/speeches/2026/sp-gov-2026-10-0${i}.html`, `S${i}`, "Speech", `2026-10-0${i}T10:00+10:00`, "Andrew Hauser")).join(""));

const CONF = page(`<h1>Media Conference</h1><div class="box-article-info"><p><strong class="rss-speech-speaker">Michele Bullock</strong></p></div>
<div class="page-transcript"><h2>Michele Bullock</h2><p>The Board decided to leave the cash rate unchanged.</p>
<h2>Effie Zahos</h2><p>Will you hike the cash rate?</p><h2>Michele Bullock</h2><p>We think we are restrictive now.</p>
<h2>More on the December 2026 monetary policy decision...</h2><p>Statement link.</p></div>`);

const MINUTES = page(`<h1>Minutes</h1><p>Hybrid – 7 and 8 December 2026</p><h2>Members participating</h2><p>Michele Bullock (Chair)</p>
<h2>Economic conditions</h2><p>Inflation remained too high.<sup>1</sup></p><table><tr><td><p>chiffres</p></td></tr></table>
<h2>Endnote</h2><p>See RBA (2026).</p>`, "2026-12-22");

const rss = (items) => `<?xml version="1.0"?><rdf:RDF xmlns:rdf="r" xmlns:dc="d">${items.map(([t, l, d]) => `<item rdf:about="${l}"><title>${t}</title><link>${l}</link><dc:date>${d}</dc:date></item>`).join("")}</rdf:RDF>`;

const PAGES = {
  [`${B}/speeches/2026/`]: LISTE,
  [`${B}/speeches/2026/mc-gov-2026-12-08.html`]: CONF,
  [`${B}/monetary-policy/rba-board-minutes/2026/2026-11-03.html`]: page("<h2>The decision</h2><p>November decision.</p>", "2026-11-17"),
  [`${B}/monetary-policy/rba-board-minutes/2026/2026-12-08.html`]: MINUTES,
  [`${B}/rss/rss-cb-media-releases.xml`]: rss([
    ["Appointments to the Payments System Board", `${B}/media-releases/2026/mr-26-35.html`, "2026-12-10T15:45+10:00"],
    ["Statement by the Monetary Policy Board: Monetary Policy Decision", `${B}/media-releases/2026/mr-26-33.html`, "2026-12-08T14:30+11:00"],
  ]),
  [`${B}/media-releases/2026/mr-26-33.html`]: page("<p>At its meeting today, the Board decided to leave the cash rate target unchanged at 4.85 per cent.</p><h2>More on the decision</h2><p>x</p>"),
  [`${B}/rss/rss-cb-smp.xml`]: rss([["Statements on Monetary Policy", `${B}/publications/smp/2026/nov/`, "2026-11-03T14:30+11:00"]]),
  [`${B}/publications/smp/2026/nov/overview.html`]: page("<h2>Overview</h2><p>Inflation is still too high.</p>"),
  [`${B}/publications/fsr/`]: page('<a href="https://www.rba.gov.au/publications/fsr/2026/oct/">Read the latest Financial Stability Review</a>'),
  [`${B}/publications/fsr/2026/oct/financial-stability-assessment.html`]: page("<p>The financial system has a good degree of resilience.</p>", "2026-10-01"),
};
for (const i of [1, 2, 3, 4]) PAGES[`${B}/speeches/2026/sp-gov-2026-10-0${i}.html`] = page(`<p>Speech ${i} on the cash rate.</p>`);
PAGES[`${B}/speeches/2026/sp-ag-2026-12-15.html`] = page('<p>Today I will talk about gold.</p><h2>Endnotes</h2><ol class="footnotes"><li>note</li></ol>');

const lire = (pages) => async (url) => {
  if (pages[url]) return pages[url];
  throw Object.assign(new Error(`404 ${url}`), { status: 404 });
};
const scraper = (pages = PAGES) => creerScraperFluxRBA({ lire: lire(pages), maintenant: () => new Date("2026-12-27T00:00:00Z") });

let ok = 0;
const test = async (nom, fn) => { await fn(); ok++; console.log(`  ok  ${nom}`); };

await test("dates : heure murale de Sydney, ete et hiver, suffixe ignore", () => {
  assert.equal(dateSydney("2026-12-08T14:30+10:00").toISOString(), "2026-12-08T03:30:00.000Z");
  assert.equal(dateSydney("2026-06-16T14:30").toISOString(), "2026-06-16T04:30:00.000Z");
});
await test("liste annuelle : type, date, auteur", () => {
  const l = lireListeDiscours(LISTE);
  assert.equal(l.length, 8);
  assert.deepEqual([l[0].type, l[0].personne], ["Speech", "Christopher Kent"]);
});
await test("statement : ignore les autres communiques, anterieur a la conference", async () => {
  const s = await scraper()("statement");
  const c = await scraper()("presseConference");
  assert.match(s.source, /mr-26-33/);
  assert.doesNotMatch(s.texte, /^x$/m);
  assert.ok(new Date(s.pubDate) < new Date(c.pubDate));
});
await test("conference : sans les questions des journalistes", async () => {
  const c = await scraper()("presseConference");
  assert.equal(c.texte, "The Board decided to leave the cash rate unchanged.\n\nWe think we are restrictive now.");
  assert.deepEqual(reponsesConference(CONF).length, 2);
});
await test("minutes : derniere reunion, sans presences, tableaux ni notes", async () => {
  const m = await scraper()("minutes");
  assert.match(m.source, /2026-12-08/);
  assert.equal(m.texte, "Hybrid – 7 and 8 December 2026\n\nInflation remained too high.");
  assert.match(m.pubDate, /22 Dec 2026/);
});
await test("minutes pas encore publiees (404) : reunion precedente", async () => {
  const pages = { ...PAGES };
  delete pages[`${B}/monetary-policy/rba-board-minutes/2026/2026-12-08.html`];
  assert.match((await scraper(pages)("minutes")).source, /2026-11-03/);
});
await test("minutes : une panne serveur n'est pas maquillee en ancien document", async () => {
  const s = creerScraperFluxRBA({
    maintenant: () => new Date("2026-12-27T00:00:00Z"),
    lire: async (u) => { if (u.includes("minutes")) throw Object.assign(new Error("503"), { status: 503 }); return lire(PAGES)(u); },
  });
  await assert.rejects(s("minutes"), /503/);
});
await test("discours : 5 « Speech » seulement, locuteurs nommes", async () => {
  const d = await scraper()("discours");
  assert.equal(d.locuteur, "Kent");
  assert.equal(d.autres.length, 4);
  assert.equal(d.autres[0].locuteur, "Hauser");
  assert.doesNotMatch(d.texte, /note/);
});
await test("SMP (Overview) et FSR (derniere edition, pas le flux RSS perime)", async () => {
  const smp = await scraper()("monetaryPolicyReport");
  assert.match(smp.source, /nov\/overview\.html$/);
  const fsr = await scraper()("beigeBook");
  assert.match(fsr.source, /2026\/oct\/financial-stability-assessment/);
  assert.match(fsr.pubDate, /01 Oct 2026/);
});
await test("page sans texte : erreur explicite ; paragraphes vides ignores", async () => {
  assert.deepEqual(paragraphesRBA(page("<p>  </p>")), []);
  await assert.rejects(scraper({ ...PAGES, [`${B}/publications/smp/2026/nov/overview.html`]: page("") })("monetaryPolicyReport"), /sans texte/);
});
console.log(`${ok}/10 tests reussis`);
