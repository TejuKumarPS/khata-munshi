/** Indian mobile numbers. They are kept and sent as +91XXXXXXXXXX, one way only. */

const MOBILE = /^(?:0|91)?([6-9]\d{9})$/

/** "098765 43210" and "+91-9876543210" both give "+919876543210". Null if it is not a mobile number. */
export function normalizePhone(raw: string): string | null {
  const ten = MOBILE.exec(raw.replace(/\D/g, ''))?.[1]
  return ten ? `+91${ten}` : null
}

/** How a number is shown: "98765 43210". */
export const showPhone = (phone: string) => {
  const ten = phone.replace(/^\+91/, '')
  return `${ten.slice(0, 5)} ${ten.slice(5)}`
}

// Together, as 5 and 5, or one digit at a time. Looser grouping would swallow amounts like "700 800 9000".
const SPOKEN = /(?<!\d)(?:\+?91[\s-]?|0)?([6-9]\d{4}[\s-]?\d{5}|[6-9](?:[\s-]\d){9})(?!\d)/

/** Takes a spoken phone number out of a sentence, so it is never read as an amount. */
export function takePhone(text: string): { phone: string | null; rest: string } {
  const digits = text.replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966))
  const found = SPOKEN.exec(digits)
  if (!found) return { phone: null, rest: text }
  return {
    phone: normalizePhone(found[0]),
    rest: `${text.slice(0, found.index)} ${text.slice(found.index + found[0].length)}`,
  }
}
