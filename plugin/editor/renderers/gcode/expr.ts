/** Expressions in CNC programs, evaluated without eval: Fanuc custom macro B and LinuxCNC RS274NGC
 *  (`[#1 * 2 + SIN[30]]`, `#<name>`, EQ/NE/GT/GE/LT/LE/AND/OR/XOR/MOD, `ATAN[a]/[b]`, `**`) and
 *  Siemens Sinumerik (`R1*2+SIN(30)`, `==` `<>` `<` `>` `<=` `>=`, DIV, MOD, NOT, user variables, R[1]).
 *  Angles are in degrees. Undefined parameters read as 0 and are reported through `onUndefined`. */

export interface Scope {
  /** `#5`, `#<name>`; for Sinumerik `R5` arrives as 'R5' and a user variable as its upper-case name. */
  get(key: number | string): number | undefined
  onUndefined?(key: number | string): void
}

type Tok =
  | { t: 'num'; v: number }
  | { t: 'op'; v: string }
  | { t: 'id'; v: string }
  | { t: 'param' } // '#'
  | { t: 'name'; v: string } // #<name>
  | { t: 'open'; v: '[' | '(' }
  | { t: 'close'; v: ']' | ')' }
  | { t: 'comma' }

export class ExprError extends Error {}

const WORD_OPS = new Set(['EQ', 'NE', 'GT', 'GE', 'LT', 'LE', 'AND', 'OR', 'XOR', 'MOD', 'DIV', 'NOT', 'B_AND', 'B_OR', 'B_XOR', 'B_NOT'])

export function tokenize(src: string): Tok[] {
  const out: Tok[] = []
  let i = 0
  const n = src.length
  while (i < n) {
    const c = src.charCodeAt(i)
    if (c === 32 || c === 9 || c === 13 || c === 10) {
      i++
      continue
    }
    // number
    if ((c >= 48 && c <= 57) || (c === 46 && i + 1 < n && src.charCodeAt(i + 1) >= 48 && src.charCodeAt(i + 1) <= 57)) {
      let j = i
      while (j < n && ((src.charCodeAt(j) >= 48 && src.charCodeAt(j) <= 57) || src.charCodeAt(j) === 46)) j++
      out.push({ t: 'num', v: Number(src.slice(i, j)) })
      i = j
      continue
    }
    if (c === 35) {
      // '#'
      if (src[i + 1] === '<') {
        const e = src.indexOf('>', i + 2)
        if (e < 0) throw new ExprError('unterminated #<name>')
        out.push({ t: 'name', v: src.slice(i + 2, e).replace(/\s+/g, '').toLowerCase() })
        i = e + 1
        continue
      }
      out.push({ t: 'param' })
      i++
      continue
    }
    if (c === 91 || c === 40) {
      out.push({ t: 'open', v: c === 91 ? '[' : '(' })
      i++
      continue
    }
    if (c === 93 || c === 41) {
      out.push({ t: 'close', v: c === 93 ? ']' : ')' })
      i++
      continue
    }
    if (c === 44) {
      out.push({ t: 'comma' })
      i++
      continue
    }
    const two = src.slice(i, i + 2)
    if (two === '**' || two === '==' || two === '<>' || two === '<=' || two === '>=' || two === '!=') {
      out.push({ t: 'op', v: two === '!=' ? '<>' : two })
      i += 2
      continue
    }
    if ('+-*/<>='.includes(src[i])) {
      out.push({ t: 'op', v: src[i] })
      i++
      continue
    }
    if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 36) {
      let j = i + 1
      while (j < n && /[A-Za-z0-9_$]/.test(src[j])) j++
      const w = src.slice(i, j).toUpperCase()
      out.push(WORD_OPS.has(w) ? { t: 'op', v: w } : { t: 'id', v: w })
      i = j
      continue
    }
    if (c === 34 || c === 39) {
      // a string: not a number; skip it
      const e = src.indexOf(src[i], i + 1)
      i = e < 0 ? n : e + 1
      out.push({ t: 'num', v: 0 })
      continue
    }
    throw new ExprError(`unexpected "${src[i]}"`)
  }
  return out
}

const RAD = Math.PI / 180

const BIN: Record<string, [number, (a: number, b: number) => number]> = {
  OR: [1, (a, b) => (a || b ? 1 : 0)],
  XOR: [1, (a, b) => (!!a !== !!b ? 1 : 0)],
  B_OR: [1, (a, b) => a | b],
  B_XOR: [1, (a, b) => a ^ b],
  AND: [2, (a, b) => (a && b ? 1 : 0)],
  B_AND: [2, (a, b) => a & b],
  EQ: [3, (a, b) => (Math.abs(a - b) < 1e-9 ? 1 : 0)],
  '==': [3, (a, b) => (Math.abs(a - b) < 1e-9 ? 1 : 0)],
  NE: [3, (a, b) => (Math.abs(a - b) >= 1e-9 ? 1 : 0)],
  '<>': [3, (a, b) => (Math.abs(a - b) >= 1e-9 ? 1 : 0)],
  GT: [3, (a, b) => (a > b ? 1 : 0)],
  '>': [3, (a, b) => (a > b ? 1 : 0)],
  GE: [3, (a, b) => (a >= b ? 1 : 0)],
  '>=': [3, (a, b) => (a >= b ? 1 : 0)],
  LT: [3, (a, b) => (a < b ? 1 : 0)],
  '<': [3, (a, b) => (a < b ? 1 : 0)],
  LE: [3, (a, b) => (a <= b ? 1 : 0)],
  '<=': [3, (a, b) => (a <= b ? 1 : 0)],
  '+': [4, (a, b) => a + b],
  '-': [4, (a, b) => a - b],
  '*': [5, (a, b) => a * b],
  '/': [5, (a, b) => (b === 0 ? NaN : a / b)],
  MOD: [5, (a, b) => (b === 0 ? NaN : a - b * Math.floor(a / b))],
  DIV: [5, (a, b) => (b === 0 ? NaN : Math.trunc(a / b))],
  '**': [6, (a, b) => Math.pow(a, b)]
}

const FN1: Record<string, (a: number) => number> = {
  SIN: (a) => Math.sin(a * RAD),
  COS: (a) => Math.cos(a * RAD),
  TAN: (a) => Math.tan(a * RAD),
  ASIN: (a) => Math.asin(a) / RAD,
  ACOS: (a) => Math.acos(a) / RAD,
  ATAN: (a) => Math.atan(a) / RAD,
  SQRT: Math.sqrt,
  SQR: Math.sqrt,
  ABS: Math.abs,
  ROUND: (a) => Math.sign(a) * Math.round(Math.abs(a)),
  RND: (a) => Math.sign(a) * Math.round(Math.abs(a)),
  FIX: Math.floor,
  FUP: Math.ceil,
  TRUNC: Math.trunc,
  ROUNDUP: Math.ceil,
  LN: Math.log,
  EXP: Math.exp,
  BIN: (a) => parseInt(String(Math.trunc(a)), 16),
  BCD: (a) => parseInt(String(Math.trunc(a)), 10)
}
const FN2: Record<string, (a: number, b: number) => number> = {
  ATAN2: (a, b) => Math.atan2(a, b) / RAD,
  POT: (a, b) => (b === undefined ? a * a : Math.pow(a, b)),
  MINVAL: Math.min,
  MAXVAL: Math.max
}

/** Evaluates `src`. Sinumerik R parameters (`R5`, `R[5]`) and user variables resolve through scope. */
export function evaluate(src: string, scope: Scope): number {
  const toks = tokenize(src)
  let p = 0
  const peek = () => toks[p]
  const next = () => toks[p++]
  const expectClose = () => {
    const t = next()
    if (!t || t.t !== 'close') throw new ExprError('missing closing bracket')
  }
  const read = (key: number | string): number => {
    const v = scope.get(key)
    if (v === undefined) {
      scope.onUndefined?.(key)
      return 0
    }
    return v
  }
  const primary = (): number => {
    const t = next()
    if (!t) throw new ExprError('unexpected end')
    if (t.t === 'num') return t.v
    if (t.t === 'op' && (t.v === '-' || t.v === '+')) {
      const v = unaryOperand()
      return t.v === '-' ? -v : v
    }
    if (t.t === 'op' && (t.v === 'NOT' || t.v === 'B_NOT')) {
      const v = unaryOperand()
      return t.v === 'NOT' ? (v ? 0 : 1) : ~v
    }
    if (t.t === 'open') {
      const v = expr(0)
      expectClose()
      return v
    }
    if (t.t === 'param') {
      const v = primary()
      return read(Math.round(v))
    }
    if (t.t === 'name') return read(t.v)
    if (t.t === 'id') {
      const id = t.v
      const nt = peek()
      if (nt && nt.t === 'open') {
        next()
        // a function or an indexed R parameter (R[5])
        if (id === 'R' && nt.v === '[') {
          const i = expr(0)
          expectClose()
          return read(`R${Math.round(i)}`)
        }
        if (id === 'EXISTS') {
          const t2 = next()
          let ok = false
          if (t2?.t === 'name') ok = scope.get(t2.v) !== undefined
          else if (t2?.t === 'param') ok = scope.get(Math.round(primary())) !== undefined
          expectClose()
          return ok ? 1 : 0
        }
        const a = expr(0)
        let b: number | undefined
        if (peek()?.t === 'comma') {
          next()
          b = expr(0)
        }
        expectClose()
        // Fanuc ATAN[a]/[b]
        if (id === 'ATAN' && b === undefined && peek()?.t === 'op' && (peek() as { v: string }).v === '/' && toks[p + 1]?.t === 'open') {
          next()
          next()
          const d = expr(0)
          expectClose()
          return Math.atan2(a, d) / RAD
        }
        if (b !== undefined && FN2[id]) return FN2[id](a, b)
        if (id === 'ATAN' && b !== undefined) return Math.atan2(a, b) / RAD
        const f = FN1[id] ?? (FN2[id] ? (x: number) => FN2[id](x, undefined as unknown as number) : undefined)
        if (!f) throw new ExprError(`unknown function ${id}`)
        return f(a)
      }
      if (/^R\d+$/.test(id)) return read(id)
      if (id === 'PI' || id === '$PI') return Math.PI
      if (id === 'TRUE') return 1
      if (id === 'FALSE') return 0
      return read(id)
    }
    throw new ExprError('unexpected token')
  }
  // A unary sign applies to the operand that follows it (-2**2 = 4, as in RS274NGC).
  const unaryOperand = (): number => primary()
  const expr = (minPrec: number): number => {
    let left = primary()
    for (;;) {
      const t = peek()
      if (!t || t.t !== 'op') break
      const op = BIN[t.v]
      if (!op || op[0] < minPrec) break
      next()
      // ** is right-associative
      const right = expr(t.v === '**' ? op[0] : op[0] + 1)
      left = op[1](left, right)
    }
    return left
  }
  const v = expr(0)
  if (p < toks.length) throw new ExprError('trailing input')
  return v
}
