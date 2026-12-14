/**
 * Usernames, contacts and passwords are Latin (product owner, 2026-11-24). Someone who types one with the keyboard
 * still in Persian gets what the same keys give in English: «شسیب» is "asdf", «۱۲۳» is "123", «٬» (Shift+2) is
 * "@". The pairs follow the standard Persian keyboard (ISIRI 9147, the "Persian (Standard)" of Windows and
 * macOS), plus Arabic digits and the Arabic forms of ی and ک that some keyboards send. Characters not listed
 * stay as they are.
 *
 * web/src/latinKeys.ts holds the same table for the fields themselves; test/latinKeys.test.js keeps the two equal.
 */
export const PERSIAN_KEYS = `ضq صw ثe قr فt غy عu هi خo حp ج[ چ] شa سs یd بf لg اh تj نk مl ک; گ' ظz طx زc رv ذb دn پm و, ژC آH ؟? ٬@ ٫# ﷼$ ٪% ×^ ،& ۱1 ۲2 ۳3 ۴4 ۵5 ۶6 ۷7 ۸8 ۹9 ۰0 ١1 ٢2 ٣3 ٤4 ٥5 ٦6 ٧7 ٨8 ٩9 ٠0 يd ك;`

const TO_LATIN = new Map(PERSIAN_KEYS.split(' ').map((pair) => [pair[0], pair.slice(1)]))

// Back the other way, for passwords saved before the fields were Latin: each key's Persian letter (ی and ک,
// not their Arabic forms) and each digit's Persian form.
const pairs = PERSIAN_KEYS.split(' ').filter((pair) => !'يك١٢٣٤٥٦٧٨٩٠'.includes(pair[0]))
const LETTER_TO_PERSIAN = new Map(pairs.filter((p) => !/\d/.test(p[1])).map((p) => [p.slice(1), p[0]]))
const DIGIT_TO_PERSIAN = new Map(pairs.filter((p) => /\d/.test(p[1])).map((p) => [p.slice(1), p[0]]))

/** `text` with every Persian key turned into the Latin character of the same key. */
export function latinKeys(text) {
  return [...String(text ?? '')].map((ch) => TO_LATIN.get(ch) ?? ch).join('')
}

const spell = (text, table) => [...text].map((ch) => table.get(ch) ?? ch).join('')

/** `latin` with each key's Persian letter in place of its Latin one; digits stay Latin. */
export function persianLetters(latin) {
  return spell(latin, LETTER_TO_PERSIAN)
}

/**
 * The ways a password now typed as `latin` may have been saved before the fields turned Persian keys into Latin
 * ones: all its letters in Persian, all its digits in Persian, or both. A password that mixed the two keyboards
 * letter by letter is not covered; its owner sets a new one.
 */
export function persianSpellings(latin) {
  const letters = persianLetters(latin)
  const digits = spell(latin, DIGIT_TO_PERSIAN)
  const both = spell(letters, DIGIT_TO_PERSIAN)
  return [...new Set([letters, digits, both])].filter((spelling) => spelling !== latin)
}
