// test-flux-boe.js — scraper de flux Bank of England, HORS RESEAU.
// Structure des pages et titres/liens du flux : observes sur bankofengland.co.uk le 21/12/2026.
// Les phrases de corps sont des phrases d'essai, sauf celles reprises de la page reelle (marquees).
// Usage : node test-flux-boe.js
import assert from "node:assert/strict";
import { creerScraperFluxBoE } from "./scrapers/fluxScraperBoE.js";
import { extraireResumeEtMinutes, extraireTranscriptionBoE, midiLondres, extrairePublieLe, estLocuteurBoE } from "./scrapers/boeSections.js";
import { locuteurDepuisItemBoE, estLienDiscoursBoE, extraireParagraphesDiscoursBoE } from "./scrapers/boeDiscours.js";

const B = "https://www.bankofengland.co.uk";
const URL_MPS = `${B}/monetary-policy-summary-and-minutes/2026/december-2026`;
const URL_INTERVIEW = `${B}/news/2026/december/the-governor-interview-transcript-17-december-2026`;

// Page « Monetary Policy Summary and minutes » : memes titres h2 que la page reelle
const PAGE_MPS = `<html><body><main>
<h1>Bank Rate maintained at 4% - December 2026 Monetary Policy Summary and Minutes</h1>
<h2>Related links</h2><p>Our latest decision explained</p>
<h2>Current Bank Rate 4%</h2><p>Next due: 4 February 2027</p>
<p>Published on 17 December 2026</p>
<h2>Monetary Policy Summary, December 2026</h2>
<p>At its meeting ending on 16 December 2026, the Monetary Policy Committee (MPC) voted by a majority of 5-4 to maintain Bank Rate at 4%. Four members voted to increase Bank Rate by 0.25 percentage points, to 4.25%.</p>
<p>The Committee will adjust Bank Rate as necessary to ensure CPI inflation returns to the 2% target in the medium term.</p>
<h2>Minutes of the Monetary Policy Committee meeting ending on 16 December 2026</h2>
<p>1: Before turning to its immediate policy decision, the Monetary Policy Committee (MPC) discussed recent developments.</p>
<h3>Global economic and financial conditions</h3>
<p>2: Global energy prices had fallen since the November Monetary Policy Report.</p>
<p><strong>Andrew Bailey:</strong> The current level of Bank Rate is appropriate for the moment.</p>
<h2>Other Monetary Policy Committee news</h2>
<p>News release Monetary Policy Committee dates for 2028</p>
</main></body></html>`;

// Transcription : etiquette en gras en debut de paragraphe, paragraphes de suite sans etiquette
const PAGE_INTERVIEW = `<html><body><main>
<h1>Transcript of the Governor's pooled broadcast interview given on 17 December 2026</h1>
<p>Published on 17 December 2026</p>
<h2>Transcript</h2>
<p><strong>Sky News:</strong> You have just decided as a committee to leave rates on hold. Can you explain why you did that?</p>
<p><strong>Governor:</strong> Well, it was a very close decision. The main reason was that the evidence did not justify a back-to-back increase in rates.</p>
<p>Energy prices have come off, but they are still well above where they were before the conflict.</p>
<p><strong>Sky News:</strong> And your forecast for inflation, you've also cut that. Can you say anything about that?</p>
<p>A second paragraph of the same question from the journalist.</p>
<p><strong>Governor:</strong> We are now looking at a peak of inflation of around 4%.</p>
<p><strong>Sky News</strong> You referred to AI. People are quite nervous about the financial system.</p>
<p><strong>Governor:</strong> We are working very intensively with the banks to put the defences up.</p>
<h2>Other news</h2><p>PRA, FCA and Lloyd's implement coordinated approach</p>
</main></body></html>`;

const NEWS = [
  { titre: "Transcript of the Governor's pooled broadcast interview given on 17 December 2026", lien: URL_INTERVIEW, pubDate: "Thu, 17 Dec 2026 13:30:00 +0000" },
  { titre: "Bank Rate maintained at 4% - December 2026 Monetary Policy Summary and Minutes", lien: URL_MPS, pubDate: "Thu, 17 Dec 2026 12:00:00 +0000" },
  { titre: "Exchange of letters between the Governor and the Chancellor regarding CPI Inflation - December 2026", lien: `${B}/letter/2026/cpi-inflation-december-2026`, pubDate: "Thu, 17 Dec 2026 12:00:00 +0000" },
  { titre: "Bank rate increased to 4% - November 2026 Monetary Policy Summary and Minutes", lien: `${B}/monetary-policy-summary-and-minutes/2026/november-2026`, pubDate: "Thu, 05 Nov 2026 12:00:00 +0000" },
];
const SPEECHES = [
  { titre: "Sparks catching and damp squibs: where could we be really wrong? – speech by Sarah Breeden", lien: `${B}/speech/2026/december/sarah-breeden-speech-at-the-society-of-professional-economists-annual-conference`, pubDate: "Tue, 01 Dec 2026 09:30:00 +0000" },
  { titre: "Transparency and predictability: a foundation for monetary policy", lien: `${B}/speech/2026/november/katharine-braddick-speech-at-the-uk-finance-annual-dinner`, pubDate: "Tue, 24 Nov 2026 18:00:00 +0000" },
  { titre: "The low-gear labour market − speech by Clare Lombardelli", lien: `${B}/speech/2026/november/clare-lombardelli-speech-at-the-bank-watchers-conference`, pubDate: "Tue, 10 Nov 2026 12:00:00 +0000" },
  { titre: "Robustness − speech by Huw Pill", lien: `${B}/-/media/boe/files/speech/2026/speech-given-by-huw-pill.pdf`, pubDate: "Tue, 24 Mar 2026 10:00:00 +0000" },
];
const PAGE_DISCOURS = `<html><body><main>
<p>Given at the Society of Professional Economists Annual Conference</p>
<p>Published on 01 December 2026</p>
<p>Where could we be wrong about inflation, and how would we know?</p>
<p>Figure 1: Market implied paths for policy rates</p>
<p>Source: Albuquerque et al. (2026).</p>
<p>Notes: The left panel is estimated using a model proposed in Kaminska et al. (2018).</p>
<p>Inflation expectations remain elevated and monetary policy needs to stay restrictive.<sup>1</sup></p>
<p>Wage growth is moderating, which supports the disinflation process.[<a href="#footnote.2">2</a>]</p>
</main></body></html>`;

const PAGES = new Map([[URL_MPS, PAGE_MPS], [URL_INTERVIEW, PAGE_INTERVIEW]]);
const lireDoc = async (url) => {
  if (url.endsWith(".pdf")) return { format: "pdf", texte: "Robustness\n\nBank Rate policy must remain restrictive while inflation persists.\n\n1\n" };
  const html = PAGES.get(url) ?? PAGE_DISCOURS;
  return { format: "html", html };
};
const lireRSS = async (url) => (url.endsWith("/news") ? NEWS : url.endsWith("/speeches") ? SPEECHES : []);
const maintenant = () => new Date("2026-12-21T08:00:00Z");
const sc = creerScraperFluxBoE({ lireRSS, lireDoc, maintenant });

let ok = 0;
const test = async (nom, fn) => { await fn(); ok++; console.log(`  ok  ${nom}`); };

await test("statement et minutes : deux documents distincts issus de la meme page, sections bien separees", async () => {
  const s = await sc("statement");
  const m = await sc("minutes");
  assert.equal(s.source, URL_MPS);
  assert.equal(m.source, URL_MPS);
  assert.match(s.texte, /voted by a majority of 5-4 to maintain Bank Rate at 4%/);
  assert.ok(!/Before turning to its immediate policy decision|Other Monetary|Related links/.test(s.texte), s.texte);
  assert.match(m.texte, /Before turning to its immediate policy decision/);
  assert.match(m.texte, /Andrew Bailey: The current level of Bank Rate is appropriate/);
  assert.ok(!/voted by a majority of 5-4|Monetary Policy Committee dates for 2028/.test(m.texte));
  assert.notEqual(s.texte, m.texte);
  assert.equal(s.pubDate, "Thu, 17 Dec 2026 12:00:00 +0000");
});

await test("page hors fenetre RSS : URL mensuelle previsible, date = 'Published on' a 12h00 Londres", async () => {
  const vide = creerScraperFluxBoE({ lireRSS: async () => [], lireDoc, maintenant });
  const s = await vide("statement");
  assert.equal(s.source, URL_MPS);
  assert.equal(s.pubDate, "Thu, 17 Dec 2026 12:00:00 GMT");
  assert.equal(midiLondres(2026, 7, 30).toISOString(), "2026-07-30T11:00:00.000Z"); // heure d'ete : 12h00 = 11h00 UTC
  assert.equal(midiLondres(2026, 12, 17).toISOString(), "2026-12-17T12:00:00.000Z");
  assert.deepEqual(extrairePublieLe(PAGE_MPS), { annee: 2026, mois: 12, jour: 17 });
});

await test("section manquante : erreur explicite (jamais le meme texte dans les deux categories)", async () => {
  assert.throws(() => extraireResumeEtMinutes("<main><h2>Monetary Policy Summary, X</h2><p>Texte.</p></main>"), /Minutes/);
  assert.throws(() => extraireResumeEtMinutes("<main><h2>Autre</h2><p>Texte.</p></main>"), /Summary/);
});

await test("conference/interview : questions des journalistes exclues, etiquettes retirees, suites de paragraphes attribuees", async () => {
  const r = await sc("presseConference");
  assert.equal(r.source, URL_INTERVIEW);
  assert.equal(r.pubDate, "Thu, 17 Dec 2026 13:30:00 +0000");
  assert.ok(!/Sky News|Can you explain why|you've also cut|journalist|referred to AI|nervous/.test(r.texte), r.texte);
  assert.ok(!/Governor:/.test(r.texte));
  assert.match(r.texte, /^Well, it was a very close decision/);
  assert.match(r.texte, /Energy prices have come off/); // suite non etiquetee de la reponse du Gouverneur
  assert.match(r.texte, /peak of inflation of around 4%/);
  assert.match(r.texte, /working very intensively with the banks/);
  assert.ok(!/PRA, FCA/.test(r.texte));
  assert.equal(estLocuteurBoE("Governor"), true);
  assert.equal(estLocuteurBoE("Huw Pill"), true);
  assert.equal(estLocuteurBoE("Faisal Islam, BBC"), false);
});

await test("discours : feed /rss/speeches, HTML et PDF lus, locuteur par discours, metadonnees et notes retirees", async () => {
  const r = await sc("discours");
  assert.equal(r.source, SPEECHES[0].lien);
  assert.equal(r.locuteur, "Breeden");
  assert.deepEqual(r.autres.map((a) => a.locuteur), ["Braddick", "Lombardelli", "Pill"]);
  assert.ok(r.autres.some((a) => a.source.endsWith(".pdf")), "le discours en PDF doit etre lu");
  assert.match(r.texte, /Inflation expectations remain elevated/);
  assert.ok(!/Given at|Published on|Figure 1|Source:|Notes:|\[2\]/.test(r.texte), r.texte);
  assert.ok(!/restrictive\.1$/m.test(r.texte));
  assert.match(r.autres[2].texte, /Bank Rate policy must remain restrictive/);
});

await test("locuteurDepuisItemBoE : titre puis lien ; liens de discours", async () => {
  assert.equal(locuteurDepuisItemBoE({ titre: "Homophones – Remarks by Huw Pill", lien: `${B}/speech/2026/september/remarks-at-the-edinburgh-chamber-of-commerce` }), "Pill");
  assert.equal(locuteurDepuisItemBoE({ titre: "Financial conditions: what’s priced in? − speech by Catherine L. Mann", lien: `${B}/speech/2026/october/catherine-mann-nomura-investor-conference` }), "Mann");
  assert.equal(locuteurDepuisItemBoE({ titre: "Un titre sans auteur", lien: `${B}/speech/2026/may/un-titre-seul` }), null);
  assert.equal(estLienDiscoursBoE(`${B}/speech/2026/october/catherine-mann-nomura-investor-conference`), true);
  assert.equal(estLienDiscoursBoE(`${B}/news/2026/december/statement-announcing-governors-interview`), false);
  assert.equal(estLienDiscoursBoE(`${B}/-/media/boe/files/speech/2026/speech-given-by-huw-pill.pdf`), true);
});

await test("Monetary Policy Report : RSS publications, sinon URL previsible ; Agents' summary : erreur si hors fenetre", async () => {
  const pageMpr = `<html><body><main><p>Published on 05 November 2026</p><p>The Monetary Policy Committee projects CPI inflation to peak in 2027.</p></main></body></html>`;
  const URL_MPR = `${B}/monetary-policy-report/2026/november-2026`;
  const avecRss = creerScraperFluxBoE({
    lireRSS: async (u) => (u.endsWith("/publications") ? [{ titre: "Monetary Policy Report - November 2026", lien: URL_MPR, pubDate: "Thu, 05 Nov 2026 12:00:00 +0000" }] : []),
    lireDoc: async () => ({ format: "html", html: pageMpr }), maintenant,
  });
  const a = await avecRss("monetaryPolicyReport");
  assert.equal(a.pubDate, "Thu, 05 Nov 2026 12:00:00 +0000");
  const sansRss = creerScraperFluxBoE({
    lireRSS: async () => [],
    lireDoc: async (u) => { if (u === URL_MPR) return { format: "html", html: pageMpr }; throw new Error("404"); }, maintenant,
  });
  const b = await sansRss("monetaryPolicyReport");
  assert.equal(b.source, URL_MPR);
  assert.equal(b.pubDate, "Thu, 05 Nov 2026 12:00:00 GMT");
  await assert.rejects(() => sansRss("beigeBook"), /aucun item/);
  await assert.rejects(() => sc("nimporte"), /inconnue/);
});

await test("extraireTranscriptionBoE : hors section « Transcript », rien n'est retenu", async () => {
  assert.equal(extraireTranscriptionBoE("<main><h2>Autre</h2><p><strong>Governor:</strong> Texte.</p></main>"), "");
  assert.ok(extraireParagraphesDiscoursBoE(PAGE_DISCOURS).length >= 2);
});

console.log(`\n${ok} tests OK`);
