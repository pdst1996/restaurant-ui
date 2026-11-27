// Matches the store settings API's token grammar. Preview uses counter 1, not the next issued folio.
export function previewOrderNumber(pattern: unknown, timeZone: string, date = new Date()): string | undefined {
  if (typeof pattern !== 'string' || pattern.length > 255 || /[^A-Za-z0-9_.'-]/.test(pattern)) return
  let parts: Intl.DateTimeFormatPart[]
  try {
    parts = new Intl.DateTimeFormat('en', {
      timeZone, calendar: 'gregory', numberingSystem: 'latn', year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(date)
  } catch {
    return
  }
  const tokens = { yyyy: 'year', mm: 'month', dd: 'day' } as const
  let result = ''
  let counter = false
  for (let i = 0; i < pattern.length;) {
    if (pattern[i] === "'") {
      const end = pattern.indexOf("'", i + 1)
      if (end <= i + 1) return
      result += pattern.slice(i + 1, end)
      i = end + 1
    } else if (pattern[i] === 'c') {
      let end = i + 1
      while (pattern[end] === 'c') end++
      if (counter || end - i > 18) return
      result += '1'.padStart(end - i, '0')
      counter = true
      i = end
    } else {
      const token = (Object.keys(tokens) as (keyof typeof tokens)[]).find(key => pattern.startsWith(key, i))
      if (token) {
        result += parts.find(part => part.type === tokens[token])!.value.padStart(token.length, '0')
        i += token.length
      } else {
        result += pattern[i++]
      }
    }
  }
  return counter ? result : undefined
}
