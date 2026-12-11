// CSV helpers of the table mode. One physical line is one row: a quoted field that spans lines
// shows as two rows (the Text mode shows the file exactly).

/** The delimiter the sample lines agree on most: tab for .tsv, else comma, semicolon, tab or pipe. */
export function sniffDelimiter(lines: string[], name = ''): string {
  if (/\.tsv$/i.test(name)) return '\t'
  if (/\.psv$/i.test(name)) return '|'
  const cands = [',', ';', '\t', '|']
  let best = ','
  let bestScore = -1
  for (const d of cands) {
    const counts = lines.filter((l) => l.length).map((l) => parseCsvLine(l, d).length)
    if (!counts.length) continue
    const first = counts[0]
    if (first < 2) continue
    const same = counts.filter((c) => c === first).length
    const score = same * 100 + first
    if (score > bestScore) {
      bestScore = score
      best = d
    }
  }
  return best
}

/** Splits one line into fields (RFC 4180 quoting, "" for a quote inside a quoted field). */
export function parseCsvLine(line: string, d: string): string[] {
  const out: string[] = []
  let i = 0
  let field = ''
  let quoted = false
  while (i < line.length) {
    const c = line[i]
    if (quoted) {
      if (c === '"') {
        if (line[i + 1] === '"') {
          field += '"'
          i += 2
          continue
        }
        quoted = false
        i++
        continue
      }
      field += c
      i++
      continue
    }
    if (c === '"' && field === '') {
      quoted = true
      i++
      continue
    }
    if (c === d) {
      out.push(field)
      field = ''
      i++
      continue
    }
    field += c
    i++
  }
  out.push(field)
  return out
}
