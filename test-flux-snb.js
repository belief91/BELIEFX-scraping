// Tests HORS RESEAU du flux SNB, sur le balisage constate le 27/12/2026.
// Usage : node test-flux-snb.js
import assert from "node:assert/strict";
import { creerScraperFluxSNB } from "./scrapers/fluxScraperSNB.js";

const B = "https://www.snb.ch/en/publications";
const page = (h1, blocs, extra = "") => `<html><body><nav><p>Menu</p></nav><main><h1>${h1}</h1>${extra}${blocs.map((b) => `<div class="cms-richtext">${b}</div>`).join("")}<div class="cms-table"><p>tableau</p></div></main></body></html>`;
const auteur = (n) => `<div class="cms-box"><span class="h-typo-small">${n}</span></div>`;
const rss = (liste) => `<rss xmlns:dc="d"><channel>${liste.map(([t, l, d]) => `<item><title>${t}</title><link>${l}</link><dc:date>${d}</dc:date></item>`).join("")}</channel></rss>`;
const discours = (id) => `${B}/communication/speeches/2026/${id}`;

const PAGES = {
  "https://www.snb.ch/public/rss/en/mopo": rss([
    ["2026-12-16 - Quarterly Bulletin 4/2026", `${B}/quarterly-bulletin/q4`, "2026-12-16T14:00:00Z"],
    ["2026-12-10 - Monetary policy assessment of 10 December 2026", `${B}/pre_20261210`, "2026-12-10T08:30:00Z"],
    ["2026-09-24 - Monetary policy assessment of 24 September 2026", `${B}/pre_20260924`, "2026-09-24T07:30:00Z"],
  ]),
  "https://www.snb.ch/public/rss/en/speeches": rss([
    ["2026-12-10 - Introductory remarks, news conference", `${B}/ref_20261210_mslanmargpe`, "2026-12-10T09:00:00Z"],
    ["2026-11-05 - Transmission and conduct of monetary policy", discours("ref_20261105_msl"), "2026-11-05T12:40:00Z"],
    ["2026-10-01 - Lecture - Introduction of Mario Draghi", discours("ref_20261001_msl"), "2026-10-01T15:30:00Z"],
    ["2026-08-26 - Macroprudential tools", discours("ref_20260826_anmar"), "2026-08-26T16:15:00Z"],
    ["2026-04-24 - Firmly anchored", discours("ref_20260424_jsb"), "2026-04-24T08:00:00Z"],
  ]),
  [`${B}/pre_20261210`]: page("Monetary policy assessment", ["<h3>SNB leaves rate unchanged</h3><p>The SNB is leaving the SNB policy rate unchanged at 0%.</p>"]),
  [`${B}/ref_20261210_mslanmargpe`]: page("Introductory remarks", ["<p>Résumé à retirer.</p>", "<h5>Monetary policy decision</h5><p>We have decided to leave the rate at 0%.</p>"], "<h2>Summary</h2>"),
  [discours("ref_20261105_msl")]: page("Transmission", ["<p>Résumé à retirer.</p>", "<p>Our main tool is the SNB policy rate.<sup>1</sup></p>"], "<h2>Summary</h2>" + auteur("Martin Schlegel")),
  [discours("ref_20260826_anmar")]: page("Tools", ["<p>Financial stability matters.</p>"], auteur("Antoine Martin")),
  [`${B}/communication/summaries/zus_20261022`]: page("Monetary policy assessment of September 2026: Summary of discussion", ["<h4>Monetary policy decision</h4><p>The Governing Board deemed current monetary conditions appropriate.</p>"]),
  [`${B}/quarterly-bulletin/q4`]: page("Quarterly Bulletin 4/2026", ["<h2>Monetary policy report</h2><h4>Key points</h4><ul><li>Inflation had risen further.</li></ul><h2>Business cycle signals</h2><ul><li>Companies expect wages to rise 1.5%.</li></ul>"]),
};
const lire = (pages) => async (url) => {
  if (pages[url]) return pages[url];
  throw Object.assign(new Error(`404 ${url}`), { status: 404 });
};
const scraper = (pages = PAGES, date = "2026-12-27T00:00:00Z") => creerScraperFluxSNB({ lire: lire(pages), maintenant: () => new Date(date) });

let ok = 0;
const test = async (nom, fn) => { await fn(); ok++; console.log(`  ok  ${nom}`); };

await test("statement puis conference, dans l'ordre", async () => {
  const s = await scraper()("statement");
  const c = await scraper()("presseConference");
  assert.match(s.source, /pre_20261210/);
  assert.doesNotMatch(s.texte, /tableau|Menu/);
  assert.equal(c.texte, "We have decided to leave the rate at 0%.");
  assert.ok(new Date(s.pubDate) < new Date(c.pubDate));
});
await test("minutes : Summary de septembre tant que celui de decembre n'est pas publie", async () => {
  const m = await scraper()("minutes");
  assert.match(m.source, /zus_20261022/);
  assert.equal(m.pubDate, "Thu, 22 Oct 2026 07:30:00 GMT");
});
await test("minutes : le Summary de decembre est pris des sa publication", async () => {
  const pages = { ...PAGES, [`${B}/communication/summaries/zus_20270107`]: page("December 2026: Summary of discussion", ["<p>December discussion.</p>"]) };
  const m = await scraper(pages, "2027-01-08T00:00:00Z")("minutes");
  assert.match(m.source, /zus_20270107/);
  assert.equal(m.pubDate, "Thu, 07 Jan 2027 08:30:00 GMT");
});
await test("minutes : une page d'erreur en 200 n'est pas acceptee ; une panne 503 remonte", async () => {
  const pages = { ...PAGES, [`${B}/communication/summaries/zus_20270107`]: page("Page not found", ["<p>Sorry.</p>"]) };
  assert.match((await scraper(pages, "2027-01-08T00:00:00Z")("minutes")).source, /zus_20261022/);
  const s = creerScraperFluxSNB({ maintenant: () => new Date("2026-12-27T00:00:00Z"), lire: async (u) => { if (u.includes("zus_")) throw Object.assign(new Error("503"), { status: 503 }); return lire(PAGES)(u); } });
  await assert.rejects(s("minutes"), /503/);
});
await test("discours : sans conference, invite ni Conseil de banque ; locuteurs ; resume et notes retires", async () => {
  const d = await scraper()("discours");
  assert.equal(d.locuteur, "Schlegel");
  assert.equal(d.texte, "Our main tool is the SNB policy rate.");
  assert.deepEqual(d.autres.map((a) => a.locuteur), ["Martin"]);
});
await test("bulletin : les deux parties sont separees", async () => {
  assert.equal((await scraper()("monetaryPolicyReport")).texte, "Inflation had risen further.");
  assert.equal((await scraper()("beigeBook")).texte, "Companies expect wages to rise 1.5%.");
});
console.log(`${ok}/6 tests reussis`);
