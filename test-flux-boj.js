// test-flux-boj.js — scraper de flux BoJ, HORS RESEAU. Structures observees sur boj.or.jp le 26/12/2026.
// Usage : node test-flux-boj.js
import assert from "node:assert/strict";
import { creerScraperFluxBoJ, extraireReponsesJa, dateTokyo, nettoyerAnglais } from "./scrapers/fluxScraperBoJ.js";

const ligne = (date, titre, href) => `<tr><td>${date}</td><td><a href="${href}">${titre}</a></td></tr>`;
const table = (...l) => `<table>${l.join("")}</table>`;
const PAGES = {
  state_2026: table(
    ligne("Dec. 18, 2026", "(Reference) Change in the Guideline for Money Market Operations", "/x/k261218b.pdf"),
    ligne("Dec. 18, 2026", "Change in the Guideline for Money Market Operations", "/x/k261218a.pdf")),
  kaiken_2026: table(
    ligne("2026年12月 1日", "総裁記者会見（11月30日）", "/x/kk261201a.pdf"),
    ligne("2026年12月21日", "総裁定例記者会見（12月18日）", "/x/kk261221a.pdf")),
};
let traductions = 0;
const sc = creerScraperFluxBoJ({
  maintenant: () => new Date("2027-01-05T00:00:00Z"), // index 2027 absents : repli sur 2026
  lirePage: async (u) => PAGES[u.split("/").at(-2)] || null,
  lireDoc: async (u) => ({ format: "pdf", texte: u.includes("kk") ? "（問）\n質問です。\n（答）\n政策金利を引き上\nげました。\n-- 1 of 2 --\n以　上" : "The Bank will raise the rate." }),
  traduire: async (p) => { traductions++; return p.map((x) => `EN:${x}`); },
});

const s = await sc("statement");
assert.match(s.source, /k261218a\.pdf$/);
assert.equal(s.pubDate, "Fri, 18 Dec 2026 03:00:00 GMT");
const c = await sc("presseConference");
await sc("presseConference");
assert.equal(c.texte, "EN:政策金利を引き上げました。");
assert.equal(traductions, 1);
assert.deepEqual(extraireReponsesJa("（問）\nなぜ。\n（答）\nそうです。"), ["そうです。"]);
assert.equal(dateTokyo("Sept. 28, 2026", "08:50").toISOString(), "2026-09-27T23:50:00.000Z");
assert.equal(nettoyerAnglais("⚫ A.\n⚫ B."), "A.\n\nB.");
await assert.rejects(sc("minutes"), /aucun document/);
console.log("test-flux-boj : OK");
