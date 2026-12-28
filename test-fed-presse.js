// Tests hors reseau du nettoyage de la conference de presse Fed. node test-fed-presse.js
import assert from "node:assert";
import { nettoyerTranscriptionFed, retirerMentionEmbargo } from "./scrapers/fedPresse.js";

const brut = `December 9, 2026 Chairman Warsh’s Press Conference PRELIMINARY
Page 1 of 2
Transcript of Chairman Warsh’s Press Conference
December 9, 2026
CHAIRMAN WARSH. Good day. Inflation remains
elevated.

December 9, 2026 Chairman Warsh’s Press Conference PRELIMINARY
Page 2 of 2
We will act.
MICHELLE SMITH. We'll start with Edna.
ZACHARY HALASCHAK. Zach Halaschak, Washington Examiner. Payroll growth has
slowed, but claims are very low.
CHAIRMAN WARSH. So, it's above zero. The U.S. economy is strong.`;

const t = nettoyerTranscriptionFed(brut);
assert.strictEqual(t, "Good day. Inflation remains elevated. We will act.\n\nSo, it's above zero. The U.S. economy is strong.");
assert.strictEqual(nettoyerTranscriptionFed("Opening remarks\nRates are unchanged."), "Opening remarks Rates are unchanged.");
assert.strictEqual(retirerMentionEmbargo("For release at 2:00 p.m. EST\n\nThe Committee decided."), "The Committee decided.");
assert.strictEqual(retirerMentionEmbargo("The Committee decided."), "The Committee decided.");
assert.strictEqual(retirerMentionEmbargo("December 09, 2026\n\nFor release at 2:00 p.m. EST\n\nThe Committee decided."), "The Committee decided.");
console.log("test-fed-presse : OK");
