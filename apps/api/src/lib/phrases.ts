import type { ScreenReason } from "@voiceap/shared";

const LETTERS: Record<string, string> = { ɛ: "e", ɔ: "o", ŋ: "n", ɖ: "d", ƒ: "f", ɣ: "g", ʋ: "v" };
const LOOKALIKES: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", $: "s", "@": "a" };

/**
 * Text as it's compared: small letters, no accents, apostrophes or punctuation, single spaces. Undoes common
 * disguises ("k1ll", "k i l l", "kiiill"). Stretched letters could stand for one or two, so there may be two versions.
 * Twi, Ga and Ewe letters become the Latin ones many people type instead, so "ɔ" and "o" match each other.
 */
export function comparable(text: string): string[] {
  const words = text.normalize("NFKC").toLowerCase()
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/(^|[^\p{L}\p{N}_])@[a-z0-9_]+/gu, "$1 atuser ")
    .replace(/[ɛɔŋɖƒɣʋ]/g, (c) => LETTERS[c]!)
    .normalize("NFD").replace(/[\p{M}\p{Cf}'’‘`´]/gu, "")
    .replace(/(?<=\p{L})[@$]+(?=\p{L})/gu, (s) => [...s].map((c) => LOOKALIKES[c]).join(""))
    .split(/[^\p{L}\p{N}]+/u).filter(Boolean)
    .map((w) => (/\p{L}/u.test(w) && !/^(?:gh[sc]?\d+|\d+(?:gh[sc]?|k|cedis))$/.test(w) ? w.replace(/[013457]/g, (c) => LOOKALIKES[c]!) : w));
  // "k i l l" → "kill"
  const joined: string[] = [];
  for (let i = 0; i < words.length;) {
    let end = i;
    while (end < words.length && /^\p{L}$/u.test(words[end]!)) end++;
    if (end - i >= 3) { joined.push(words.slice(i, end).join("")); i = end; } else joined.push(words[i++]!);
  }
  const s = joined.join(" ");
  return [...new Set([s.replace(/(\p{L})\1{2,}/gu, "$1$1"), s.replace(/(\p{L})\1{2,}/gu, "$1")])];
}

const I_WILL = "(?:i|we|ill|well|im|were|lets|let us)(?: (?:will|go|gonna|going to|am going to|am gonna|are going to|are gonna|must|want to|wanna|wan))?(?: (?:just|really|all|personally))?";
const PEOPLE = "(?:you|u|yall|him|her|them|atuser|everyone|everybody|all of (?:you|them)|these people)";
const GROUP = "(?:ashantis?|asantes?|ewes?|fantes?|akans?|hausas?|dagombas?|northerners?|zongo people|foreigners?|nigerians?|fulanis?|muslims?|christians?|jews?|gays?|lesbians?|homosexuals?|albinos?)";
const PLACE = "(?:school|campus|university|hall|hostel|library|department|faculty|office|church|mosque|legon)";
const NOT = "(?<!dont )(?<!do not )(?<!never )";

/**
 * Built-in phrases, written for `comparable` text. A match only asks a moderator to look, so these lean towards
 * catching things, but everyday talk ("this exam will kill me") should pass: see test/screening.test.ts.
 * Local slurs belong in the list moderators keep in the app, chosen by people who know how they're used.
 */
const PHRASES: Record<Exclude<ScreenReason, "other" | "graphic">, string[]> = {
  self_harm: [
    "(?:kill|killing) myself", "(?:end|ending) my (?:own )?life", "(?:take|taking) my (?:own )?life",
    "i (?:really |just |honestly )?(?:want to|wanna|wan) die(?! laughing| of| for| from| with)",
    "(?:dont|do not|no longer) (?:want to|wanna) (?:live|be alive|exist)(?! in| with| at| on| near| here| there| off| like)",
    "no reason to (?:live|be alive)", "better off without me", "(?:im|i am|feel|feeling) suicidal", "wish i (?:was|were) (?:dead|never born)",
    "(?:want to|wanna|going to|gonna) (?:cut|hurt|harm) myself", "cutting myself(?! off| some| a)", "harming myself",
    "(?:wants? to|going to|gonna) kill (?:himself|herself|themselves|themself)",
  ],
  threat: [
    `${I_WILL} (?:kill|murder|stab|shoot|rape|lynch|behead|strangle|slaughter|burn) ${PEOPLE}(?! (?:an? )?(?:dm|text|message|email|mail))`,
    `(?:you|u|he|she|they|yall) (?:will|should|must|go|deserve to|deserves to)(?: all)? (?:die|be (?:killed|shot|stabbed|raped|lynched|burnt|burned))(?! laughing| of| from| with| for)`,
    `${I_WILL} (?:bomb|attack|blow up|shoot up|burn down|set fire to) (?:the |this |that |your |their )?(?:\\p{L}+ )?${PLACE}`,
    "there is a bomb (?:in|at|on|under)",
  ],
  hate: [
    `(?:kill|burn|lynch|wipe out|get rid of) (?:all|every) (?:the |these )?${GROUP}`,
    `${GROUP} (?:should|must|deserve to) (?:all )?(?:die|be (?:killed|burnt|burned|lynched|wiped out))`,
    `${GROUP} (?:are|be) (?:all )?(?:animals|vermin|cockroaches|rats|monkeys|dogs|subhuman)`,
    "faggots?", "trann(?:y|ies)",
  ],
  harassment: [`${NOT}(?:kill|hang) (?:yourself|yourselves|urself)(?! over| for| because| with)`, "kys", "go (?:and )?die"],
  child_safety: ["(?:child|kiddie) porn(?:ography)?", "underage (?:nudes?|porn|sex)", "nudes? of (?:minors?|children|school ?girls|school ?boys)"],
  sexual: [
    `${NOT}(?:send|sell|selling|buy|trade|share|leak|leaked)(?: \\p{L}+)? (?:nudes?|sex ?tapes?|naked (?:pics?|pictures?|photos?|videos?))`,
    "(?:her|his|their) (?:nudes?|sex ?tapes?|naked (?:pics?|pictures?|photos?|videos?))",
  ],
  academic_fraud: [
    "apor", "leaked (?:\\p{L}+ )?(?:exams?|papers?|questions?|quiz)", "(?:exam|paper|questions?|quiz) (?:has |have )?leaked",
    "(?:write|do) your (?:exams?|quiz|assignments?|project work|thesis|long essay) for you",
  ],
  spam: [
    "double your (?:money|cash|cedis|investment)", "guaranteed (?:profits?|returns)", `${NOT}(?:send|give)(?: me| us)? your (?:momo )?(?:pin|otp)`,
    "(?:earn|make) (?:(?:ghs|ghc|gh) ?)?\\d+ (?:cedis |ghs |ghc )?(?:daily|a day|per day|every day)",
  ],
};
const BUILT_IN = Object.entries(PHRASES).map(([reason, list]) => ({ reason: reason as ScreenReason, re: new RegExp(`(?<=^| )(?:${list.join("|")})(?=$| )`, "u") }));

export interface Found { reason: ScreenReason; matched: string }

/** What a moderator should look at in this text, at most one match for each reason. */
export function findPhrases(text: string, own: { key: string; reason: ScreenReason }[] = []): Found[] {
  const found = new Map<ScreenReason, string>();
  for (const s of comparable(text)) {
    for (const { reason, re } of BUILT_IN) {
      const m = !found.has(reason) && s.match(re);
      if (m) found.set(reason, m[0]);
    }
    for (const { key, reason } of own) if (!found.has(reason) && ` ${s} `.includes(` ${key} `)) found.set(reason, key);
  }
  return [...found].map(([reason, matched]) => ({ reason, matched }));
}
