// test-flux-ecb.js — verifie le scraper de flux ECB HORS RESEAU.
// Fixtures : items du flux press.xml reellement observe le 18/12/2026.
// Usage : node test-flux-ecb.js
import assert from "node:assert/strict";
import { creerScraperFluxECB } from "./scrapers/fluxScraperECB.js";
import { extraireParagraphesDiscoursECB, locuteurDepuisTitre, estLienDiscoursECB } from "./scrapers/ecbDiscours.js";
import { extraireDernierFSR, extraireDernierBulletin, extraireDernierCompteRendu, extrairePubDatePage } from "./scrapers/ecbLiens.js";

const B = "https://www.ecb.europa.eu//press";
const ITEMS = [
  { titre: "Decisions taken by the Governing Council of the ECB (in addition to decisions setting interest rates)", lien: `${B}/govcdec/otherdec/2026/html/ecb.gc261218~2d21328f73.en.html`, pubDate: "Fri, 18 Dec 2026 15:00:00 +0100" },
  { titre: "ECB wage tracker at 2.7% in 2027", lien: `${B}/pr/date/2026/html/ecb.pr261218~93a5f27344.en.html`, pubDate: "Fri, 18 Dec 2026 10:00:00 +0100" },
  { titre: "Christine Lagarde, Boris Vujčić: Monetary policy statement (with Q&A)", lien: `${B}/press_conference/monetary-policy-statement/2026/html/ecb.is261217~6ec8abb070.en.html`, pubDate: "Thu, 17 Dec 2026 15:00:00 +0100" },
  { titre: "Monetary policy decisions", lien: `${B}/pr/date/2026/html/ecb.mp261217~97b834c192.en.html`, pubDate: "Thu, 17 Dec 2026 14:15:00 +0100" },
  { titre: "Frank Elderson: Interview with Milano Finanza", lien: `${B}/inter/date/2026/html/ecb.in261209~58445ec832.en.html`, pubDate: "Thu, 10 Dec 2026 08:00:00 +0100" },
  { titre: "Frank Elderson: Bank resilience in the age of AI and emerging risks to cryptography", lien: `${B}/key/date/2026/html/ecb.sp261209~e64049f200.en.html`, pubDate: "Wed, 09 Dec 2026 18:30:00 +0100" },
  { titre: "Philip R. Lane: Interview with Le Monde", lien: `${B}/inter/date/2026/html/ecb.in261208~e1478da05e.en.html`, pubDate: "Tue, 08 Dec 2026 08:30:00 +0100" },
  { titre: "Philip R. Lane: The next decade of the EU’s economic governance framework", lien: `${B}/key/date/2026/html/ecb.sp261204_1~02a5cfc894.en.pdf`, pubDate: "Fri, 04 Dec 2026 14:00:00 +0100" },
  { titre: "Boris Vujčić: The AI opportunity for the euro area and the ECB", lien: `${B}/key/date/2026/html/ecb.sp261204~b7cc128979.en.html`, pubDate: "Fri, 04 Dec 2026 09:15:00 +0100" },
  { titre: "Boris Vujčić: Effective macroprudential policy in an uncertain world", lien: `${B}/key/date/2026/html/ecb.sp261202_2~0eb24b6429.en.html`, pubDate: "Wed, 02 Dec 2026 18:30:00 +0100" },
  { titre: "Philip R. Lane: The euro yield curve: 2026 versus 2019", lien: `${B}/key/date/2026/html/ecb.sp261202_1~29936d0754.en.html`, pubDate: "Wed, 02 Dec 2026 16:00:00 +0100" },
];

// Page de discours : marqueurs de notes "[<a href=#footnote.N>N</a>]", notes en liste, titres en <h2>
const PAGE_DISCOURS = `<html><body><nav><p>Menu cookie banner</p></nav><main>
<p>Aosta, 9 December 2026</p>
<h2>AI and the changing economics of banking</h2>
<p>Inflation expectations remain anchored and monetary policy stays data dependent.[<a href="#footnote.1">1</a>]</p>
<p>Banks use AI[<a href="#footnote.3">3</a>], and 85% of banks under our supervision use generative AI.</p>
<p>Thank you for your attention.</p>
<ol><li><p>1. See Angeloni, I. and Claessens, S. (2026), “An EU Prudential Framework”, European Parliament, September.</p></li></ol>
<div class="footnotes"><p>2. For more on interest rate policy see ECB (2026), “Monetary policy statement”, Berlin.</p></div>
</main></body></html>`;

// Pages de decouverte / documents periodiques (structure de liens reelle ; bruit de navigation inclus)
const NAV = `<a href="/press/pubbydate/html/index.en.html">Browse all</a><a href="/mopo/decisions/html/index.en.html">Decisions</a>`;
const INDEX_FSR = `<html><body>${NAV}<a href="/press/financial-stability-publications/fsr/html/ecb.fsr202605~aaaaaaaaaa.en.html">May 2026</a><a href="/press/financial-stability-publications/fsr/html/ecb.fsr202611~e03b919d36.en.html">Nov 2026</a><a href="/press/financial-stability-publications/fsr/html/ecb.fsr202511~bbbbbbbbbb.en.html">Nov 2025</a></body></html>`;
const INDEX_EB = `<html><body>${NAV}<a href="/press/economic-bulletin/html/eb202607.en.html">7/2026</a><a href="/press/economic-bulletin/html/eb202608.en.html">8/2026</a><a href="/press/economic-bulletin/html/eb202606.en.html">6/2026</a></body></html>`;
const INDEX_COMPTES = `<html><body>${NAV}<a href="/press/accounts/2026/html/ecb.mg260122~5ca84e0f51.en.html">Jan</a><a href="/press/accounts/2026/html/ecb.mg261126~cccccccccc.en.html">Nov</a><a href="/press/accounts/2025/html/ecb.mg251218~dddddddddd.en.html">Dec 2025</a></body></html>`;
const AVEC_DATE = (d) => `<html><head><meta property="article:published_time" content="${d}"></head><body><main><p>Financial stability risks remain elevated.</p></main></body></html>`;
const PAGES = new Map([
  ["https://www.ecb.europa.eu/press/financial-stability-publications/fsr/html/index.en.html", INDEX_FSR],
  ["https://www.ecb.europa.eu/press/financial-stability-publications/fsr/html/ecb.fsr202611~e03b919d36.en.html", AVEC_DATE("2026-11-18")],
  ["https://www.ecb.europa.eu/press/economic-bulletin/html/index.en.html", INDEX_EB],
  ["https://www.ecb.europa.eu/press/economic-bulletin/html/eb202608.en.html", "<html><body><main><p>Bulletin sans meta de date.</p></main></body></html>"],
  ["https://www.ecb.europa.eu/press/accounts/html/index.en.html", INDEX_COMPTES],
  ["https://www.ecb.europa.eu/press/accounts/2026/html/ecb.mg261126~cccccccccc.en.html", "<html><body><main><p>The Governing Council discussed inflation.</p></main></body></html>"],
]);
const lirePage = async (url) => PAGES.get(url) ?? PAGE_DISCOURS;

let ok = 0;
const test = async (nom, fn) => { await fn(); ok++; console.log(`  ok  ${nom}`); };

const scraper = creerScraperFluxECB({ lireRSS: async () => ITEMS, lirePage });

await test("statement = communique de decision ecb.mp (pas la declaration)", async () => {
  const r = await scraper("statement");
  assert.equal(r.source, "https://www.ecb.europa.eu/press/pr/date/2026/html/ecb.mp261217~97b834c192.en.html");
  assert.equal(r.pubDate, "Thu, 17 Dec 2026 14:15:00 +0100");
});

await test("presseConference = declaration avec Q&A ecb.is, document distinct du statement", async () => {
  const r = await scraper("presseConference");
  assert.match(r.source, /ecb\.is261217~6ec8abb070\.en\.html$/);
  assert.equal(r.pubDate, "Thu, 17 Dec 2026 15:00:00 +0100");
  const s = await scraper("statement");
  assert.notEqual(r.source, s.source);
  assert.ok(new Date(r.pubDate) >= new Date(s.pubDate), "la conference doit etre dans le cycle du statement");
});

await test("discours : HTML anglais seulement, ni PDF ni interview, locuteur par discours", async () => {
  const r = await scraper("discours");
  assert.match(r.source, /ecb\.sp261209/);
  assert.equal(r.locuteur, "Elderson");
  const sources = [r.source, ...r.autres.map((a) => a.source)];
  assert.equal(sources.length, 4);
  assert.ok(sources.every((s) => /ecb\.sp\d{6}(_\d)?~[0-9a-f]+\.en\.html$/.test(s)), sources.join("\n"));
  assert.ok(sources.every((s) => !s.includes("//press") && !s.endsWith(".pdf") && !s.includes("/inter/")));
  assert.deepEqual(r.autres.map((a) => a.locuteur), ["Vujčić", "Vujčić", "Lane"]);
  assert.equal(r.pubDate, "Wed, 09 Dec 2026 18:30:00 +0100");
});

await test("nettoyage : marqueurs de notes, crochets vides, notes et date d'en-tete retires", async () => {
  const p = extraireParagraphesDiscoursECB(PAGE_DISCOURS);
  assert.deepEqual(p, [
    "Inflation expectations remain anchored and monetary policy stays data dependent.",
    "Banks use AI, and 85% of banks under our supervision use generative AI.",
    "Thank you for your attention.",
  ]);
});

await test("statement absent de la fenetre RSS : erreur, JAMAIS de repli sur la declaration", async () => {
  const sansCommunique = creerScraperFluxECB({ lireRSS: async () => ITEMS.filter((i) => !i.lien.includes("ecb.mp")), lirePage });
  await assert.rejects(() => sansCommunique("statement"), /aucun item/);
});

await test("minutes : lien du compte rendu dans le RSS si present, sinon page de decouverte (le plus recent par date)", async () => {
  const dansRss = creerScraperFluxECB({
    lireRSS: async () => [{ titre: "Account", lien: `${B}/accounts/2026/html/ecb.mg261126~cccccccccc.en.html`, pubDate: "Thu, 26 Nov 2026 10:00:00 +0100" }],
    lirePage,
  });
  const a = await dansRss("minutes");
  assert.match(a.source, /ecb\.mg261126/);
  assert.equal(a.pubDate, "Thu, 26 Nov 2026 10:00:00 +0100");
  const r = await scraper("minutes"); // aucun compte rendu dans ITEMS -> page de decouverte
  assert.match(r.source, /ecb\.mg261126~cccccccccc/);
  assert.equal(r.pubDate, "Thu, 26 Nov 2026 00:00:00 GMT");
  assert.match(r.texte, /Governing Council discussed inflation/);
});

await test("FSR : numero le plus recent (tri explicite) + vraie date lue dans la page", async () => {
  const r = await scraper("beigeBook");
  assert.match(r.source, /ecb\.fsr202611~e03b919d36/);
  assert.equal(r.pubDate, "Wed, 18 Nov 2026 00:00:00 GMT");
});

await test("Economic Bulletin : numero le plus recent ; sans date de publication dans la page -> erreur, jamais de date inventee", async () => {
  await assert.rejects(() => scraper("monetaryPolicyReport"), /date de publication introuvable/);
});

await test("ecbLiens : tri, deux nommages du Bulletin, erreurs explicites, liens de navigation ignores", async () => {
  assert.match(extraireDernierFSR(INDEX_FSR), /ecb\.fsr202611~e03b919d36\.en\.html$/);
  assert.match(extraireDernierBulletin(INDEX_EB), /eb202608\.en\.html$/);
  assert.match(extraireDernierBulletin(`<a href="/press/economic-bulletin/html/ecb.eb202609~abc123.en.html">x</a>${INDEX_EB}`), /ecb\.eb202609~abc123/);
  assert.equal(extraireDernierCompteRendu(INDEX_COMPTES).pubDate, "Thu, 26 Nov 2026 00:00:00 GMT");
  assert.throws(() => extraireDernierFSR(`<html>${NAV}</html>`), /aucun lien/);
  assert.throws(() => extraireDernierCompteRendu("<html></html>"), /aucun lien/);
  assert.equal(extrairePubDatePage(AVEC_DATE("2026-11-18")), "Wed, 18 Nov 2026 00:00:00 GMT");
  assert.equal(extrairePubDatePage("<html></html>"), null);
});

await test("categorie inconnue refusee", async () => {
  await assert.rejects(() => scraper("nimporte"), /inconnue/);
});

await test("locuteurDepuisTitre / estLienDiscoursECB", async () => {
  assert.equal(locuteurDepuisTitre("Philip R. Lane: The euro yield curve: 2026 versus 2019"), "Lane");
  assert.equal(locuteurDepuisTitre("Christine Lagarde, Boris Vujčić: Monetary policy statement (with Q&A)"), "Lagarde");
  assert.equal(locuteurDepuisTitre("Monetary policy decisions"), null);
  assert.equal(locuteurDepuisTitre("ECB wage tracker at 2.7% in 2027"), null);
  assert.equal(estLienDiscoursECB(ITEMS[7].lien), false); // PDF
  assert.equal(estLienDiscoursECB(ITEMS[4].lien), false); // interview
  assert.equal(estLienDiscoursECB(ITEMS[5].lien), true);
});

console.log(`\n${ok} tests OK`);
