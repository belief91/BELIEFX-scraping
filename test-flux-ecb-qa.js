// test-flux-ecb-qa.js — conference de presse ECB : questions des journalistes exclues, separateurs retires.
// Structure reproduite d'apres la page reelle ecb.is261217 (question = paragraphe entierement en gras).
// Usage : node test-flux-ecb-qa.js
import assert from "node:assert/strict";
import { creerScraperFluxECB } from "./scrapers/fluxScraperECB.js";

const URL_DECL = "https://www.ecb.europa.eu/press/press_conference/monetary-policy-statement/2026/html/ecb.is261217~6ec8abb070.en.html";
const URL_COMM = "https://www.ecb.europa.eu/press/pr/date/2026/html/ecb.mp261217~97b834c192.en.html";
const PAGE_DECL = `<html><body><main>
<p>The Governing Council today decided to raise the three key ECB interest rates by 25 basis points.</p>
<p>* * *</p>
<p><strong>My first question goes back to this level of restrictiveness. The deposit rate is now at least within touching distance of the level the ECB considers to be in the restrictive range. Do you think the burden of proof gets higher?</strong></p>
<p>I do not think the burden of proof should be higher or lower depending on the factor of whether we are at, below or above an elusive rate.</p>
<p><b>Question: </b><b>And a second question on Ukraine?</b></p>
<p>I have only the highest respect for Mr Pyshnyy.</p>
<p>Whether we are restrictive is a borderline issue, as I said.</p>
</main></body></html>`;
const PAGE_COMM = `<html><body><main>
<p><strong>Monetary policy decisions</strong> are set out below.</p>
<p>The APP and PEPP portfolios are declining at a measured and predictable pace.</p>
<p>***</p>
<p>The Governing Council stands ready to adjust all of its instruments within its mandate.</p>
</main></body></html>`;
const ITEMS = [
  { titre: "Christine Lagarde, Boris Vujčić: Monetary policy statement (with Q&A)", lien: URL_DECL, pubDate: "Thu, 17 Dec 2026 15:00:00 +0100" },
  { titre: "Monetary policy decisions", lien: URL_COMM, pubDate: "Thu, 17 Dec 2026 14:15:00 +0100" },
];
const sc = creerScraperFluxECB({ lireRSS: async () => ITEMS, lireDoc: async (u) => ({ format: "html", html: u === URL_DECL ? PAGE_DECL : PAGE_COMM }) });

let ok = 0;
const test = async (nom, fn) => { await fn(); ok++; console.log(`  ok  ${nom}`); };

await test("conference : questions des journalistes (paragraphes en gras) exclues, reponses gardees", async () => {
  const r = await sc("presseConference");
  assert.ok(!/touching distance|burden of proof gets higher|Ukraine\?/.test(r.texte), r.texte);
  assert.ok(!/Question:/.test(r.texte));
  assert.match(r.texte, /not think the burden of proof should be higher or lower/);
  assert.match(r.texte, /highest respect for Mr Pyshnyy/);
  assert.match(r.texte, /borderline issue/);
  assert.match(r.texte, /decided to raise the three key ECB interest rates/);
});

await test("separateurs '* * *' et '***' retires ; le gras partiel d'un communique est conserve", async () => {
  const r = await sc("statement");
  assert.ok(!/\*/.test(r.texte), r.texte);
  assert.match(r.texte, /Monetary policy decisions are set out below/); // gras partiel : pas une question
  assert.match(r.texte, /pace\.\n\nThe Governing Council stands ready/);
  const c = await sc("presseConference");
  assert.ok(!/\*/.test(c.texte));
});

console.log(`\n${ok} tests OK`);
