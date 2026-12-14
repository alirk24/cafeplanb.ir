import type { ChangeEvent } from 'react'

/**
 * Usernames, contacts and passwords are Latin (product owner, 2026-11-24). Someone who types one with the keyboard
 * still in Persian gets what the same keys give in English, as they type: «شسیب» is "asdf", «۱۲۳» is "123",
 * «٬» (Shift+2) is "@". The pairs follow the standard Persian keyboard (ISIRI 9147, the "Persian (Standard)" of
 * Windows and macOS), plus Arabic digits and the Arabic forms of ی and ک. Characters not listed stay as they are.
 *
 * server/latinKeys.js holds the same table, for a page that still sends Persian; test/latinKeys.test.js keeps the
 * two equal.
 */
export const PERSIAN_KEYS = `ضq صw ثe قr فt غy عu هi خo حp ج[ چ] شa سs یd بf لg اh تj نk مl ک; گ' ظz طx زc رv ذb دn پm و, ژC آH ؟? ٬@ ٫# ﷼$ ٪% ×^ ،& ۱1 ۲2 ۳3 ۴4 ۵5 ۶6 ۷7 ۸8 ۹9 ۰0 ١1 ٢2 ٣3 ٤4 ٥5 ٦6 ٧7 ٨8 ٩9 ٠0 يd ك;`

const TO_LATIN = new Map(PERSIAN_KEYS.split(' ').map((pair) => [pair[0], pair.slice(1)]))

/** `text` with every Persian key turned into the Latin character of the same key. */
export function latinKeys(text: string) {
  return [...text].map((ch) => TO_LATIN.get(ch) ?? ch).join('')
}

/**
 * A field's onChange that keeps it in Latin keys: what was typed is turned into Latin in the field itself, and
 * the caret stays where it was (every pair is one character for one, so its place is unchanged).
 */
export function latinInput(set: (value: string) => void) {
  return (e: ChangeEvent<HTMLInputElement>) => {
    const field = e.target
    const latin = latinKeys(field.value)
    if (latin !== field.value) {
      const { selectionStart, selectionEnd } = field
      field.value = latin
      try {
        if (selectionStart !== null && selectionEnd !== null) field.setSelectionRange(selectionStart, selectionEnd)
      } catch {
        // A field type without a caret (email, number): nothing to put back.
      }
    }
    set(latin)
  }
}
