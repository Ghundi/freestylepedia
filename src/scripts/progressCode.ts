/**
 * Progress code: every trick mark of a user in one short text, for a link, a QR code or typing by hand.
 * No account and no server: the code is the progress.
 *
 * Layout (bytes):  [version] [section]* [CRC-16]
 *   section = [type] [payload length, LEB128] [payload]
 * written in Crockford base32 (0-9 and A-Z without I, L, O, U): case does not matter, I/L read as 1 and O as 0,
 * and a QR code holds it in its compact alphanumeric mode.
 *
 * Built to stay readable as the site grows (about 1000 tricks fit in one QR code):
 * - A trick is its number ("0042" → 42). Numbers are never reused or renumbered; a retired trick keeps its
 *   number (mark it in tricks.json instead of deleting it), so every code ever made keeps its meaning.
 * - New kinds of data get a new section type. Decoders skip types they do not know, so a code from a
 *   newer page still loads its marks in a tab opened before the update.
 * - A trick map stores how many bits a mark takes: a fifth kind of mark needs 3 bits, not a new version.
 * - Each trick map picks the shorter of two forms: a bit field (many marks) or the gaps between marked
 *   tricks (few marks), so a beginner's code is a few characters and a full one stays small.
 * - The version changes only if this container itself does.
 */

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const VERSION = 1

// Section types. Add new ones at the end; never change what a number means.
const SECTION_MARKS = 1       // trick → mark
const SECTION_TODO_ORDER = 2  // the order of the to-do list, when it is not by trick number

// Highest trick number a code may name: a crafted code cannot ask for an endless loop.
const MAX_TRICK = 1 << 20

/** Mark values in a code. Never change a number; a new kind of mark gets the next one. */
export const MARK = { mastered: 1, todo: 2, irrelevant: 3 } as const

export interface Progress {
  /** trick number → mark; tricks without a mark are left out */
  marks: Map<number, number>
  /** the to-do tricks in the order they were put on the list; when missing, by trick number */
  todoOrder?: number[]
}

export type ProgressCodeProblem = 'chars' | 'checksum' | 'version' | 'format'

export class ProgressCodeError extends Error {
  constructor(readonly problem: ProgressCodeProblem) {
    super(`invalid progress code (${problem})`)
  }
}

// ---------------------------------------------------------------- bits

const bitLength = (n: number): number => {
  let len = 0
  while (n >= 2 ** len) len++
  return len
}
// Elias gamma code of n ≥ 1: (bitLength − 1) zeros, then n
const gammaLength = (n: number): number => 2 * bitLength(n) - 1
// Rice code of v ≥ 0 with parameter k: v >> k in unary, then the low k bits
const riceLength = (v: number, k: number): number => Math.floor(v / 2 ** k) + 1 + k

class BitWriter {
  readonly bytes: number[] = []
  private used = 0 // bits used in the last byte

  bit(b: number): void {
    if (this.used === 0) this.bytes.push(0)
    if (b) this.bytes[this.bytes.length - 1] |= 0x80 >> this.used
    this.used = (this.used + 1) % 8
  }
  bits(value: number, count: number): void {
    for (let i = count - 1; i >= 0; i--) this.bit(Math.floor(value / 2 ** i) % 2)
  }
  gamma(n: number): void {
    const len = bitLength(n)
    for (let i = 1; i < len; i++) this.bit(0)
    this.bits(n, len)
  }
  rice(v: number, k: number): void {
    for (let q = Math.floor(v / 2 ** k); q > 0; q--) this.bit(1)
    this.bit(0)
    this.bits(v % 2 ** k, k)
  }
}

class BitReader {
  private pos = 0
  constructor(private readonly bytes: number[]) {}

  get left(): number {
    return this.bytes.length * 8 - this.pos
  }
  bit(): number {
    if (this.left <= 0) throw new ProgressCodeError('format')
    const b = (this.bytes[this.pos >> 3] >> (7 - (this.pos & 7))) & 1
    this.pos++
    return b
  }
  bits(count: number): number {
    let v = 0
    for (let i = 0; i < count; i++) v = v * 2 + this.bit()
    return v
  }
  gamma(): number {
    let zeros = 0
    while (this.bit() === 0) if (++zeros > 30) throw new ProgressCodeError('format')
    return 2 ** zeros + this.bits(zeros)
  }
  rice(k: number): number {
    let q = 0
    while (this.bit() === 1) q++
    return q * 2 ** k + this.bits(k)
  }
}

// ---------------------------------------------------------------- trick maps

// Payload: [sparse: 1 bit] [bits per mark − 1: 3 bits], then
//   bit field: [last trick number n: gamma] [n marks, for tricks 1..n]
//   gaps:      [k: 4 bits] [count + 1: gamma] [count × (gap − 1: Rice k, mark)]
function encodeTrickMap(entries: Array<[number, number]>): number[] {
  const width = Math.max(1, bitLength(Math.max(...entries.map(([, mark]) => mark))))
  const last = entries[entries.length - 1][0]
  const gaps = entries.map(([n], i) => n - (i ? entries[i - 1][0] : 0))

  const fieldBits = gammaLength(last) + last * width
  let bestK = 0
  let gapBits = Infinity
  for (let k = 0; k < 16; k++) {
    const bits = 4 + gammaLength(entries.length + 1) + gaps.reduce((sum, gap) => sum + riceLength(gap - 1, k) + width, 0)
    if (bits < gapBits) { gapBits = bits; bestK = k }
  }

  const w = new BitWriter()
  const sparse = gapBits < fieldBits
  w.bit(sparse ? 1 : 0)
  w.bits(width - 1, 3)
  if (sparse) {
    w.bits(bestK, 4)
    w.gamma(entries.length + 1)
    entries.forEach(([, mark], i) => { w.rice(gaps[i] - 1, bestK); w.bits(mark, width) })
  } else {
    const marks = new Map(entries)
    w.gamma(last)
    for (let n = 1; n <= last; n++) w.bits(marks.get(n) ?? 0, width)
  }
  return w.bytes
}

function decodeTrickMap(payload: number[]): Map<number, number> {
  const r = new BitReader(payload)
  const marks = new Map<number, number>()
  const sparse = r.bit() === 1
  const width = r.bits(3) + 1
  if (sparse) {
    const k = r.bits(4)
    const count = r.gamma() - 1
    if (count * (1 + width) > r.left) throw new ProgressCodeError('format')
    let n = 0
    for (let i = 0; i < count; i++) {
      n += r.rice(k) + 1
      if (n > MAX_TRICK) throw new ProgressCodeError('format')
      const mark = r.bits(width)
      if (mark) marks.set(n, mark)
    }
  } else {
    const last = r.gamma()
    if (last > MAX_TRICK || last * width > r.left) throw new ProgressCodeError('format')
    for (let n = 1; n <= last; n++) {
      const mark = r.bits(width)
      if (mark) marks.set(n, mark)
    }
  }
  return marks
}

// An order of known tricks as a Lehmer code: each one's place among those not yet placed, sorted by number.
function encodeOrder(order: number[]): number[] {
  const rest = [...order].sort((a, b) => a - b)
  const w = new BitWriter()
  for (const n of order) {
    const i = rest.indexOf(n)
    w.bits(i, bitLength(rest.length - 1))
    rest.splice(i, 1)
  }
  return w.bytes
}

function decodeOrder(payload: number[], tricks: number[]): number[] {
  const rest = [...tricks].sort((a, b) => a - b)
  const r = new BitReader(payload)
  const order: number[] = []
  while (rest.length) {
    const i = r.bits(bitLength(rest.length - 1))
    if (i >= rest.length) throw new ProgressCodeError('format')
    order.push(rest.splice(i, 1)[0])
  }
  return order
}

// ---------------------------------------------------------------- container

function crc16(bytes: number[]): number {
  // CRC-16/CCITT-FALSE: catches every typo in one character and almost all others
  let crc = 0xffff
  for (const byte of bytes) {
    crc ^= byte << 8
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff
  }
  return crc
}

function toBase32(bytes: number[]): string {
  let out = ''
  let buffer = 0
  let bits = 0
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte
    bits += 8
    while (bits >= 5) {
      bits -= 5
      out += ALPHABET[(buffer >> bits) & 31]
    }
    buffer &= (1 << bits) - 1
  }
  if (bits) out += ALPHABET[(buffer << (5 - bits)) & 31]
  return out
}

function fromBase32(text: string): number[] {
  const bytes: number[] = []
  let buffer = 0
  let bits = 0
  for (const ch of text) {
    const v = ALPHABET.indexOf(ch)
    if (v < 0) throw new ProgressCodeError('chars')
    buffer = (buffer << 5) | v
    bits += 5
    if (bits >= 8) {
      bits -= 8
      bytes.push((buffer >> bits) & 0xff)
    }
    buffer &= (1 << bits) - 1
  }
  // what is left must be the zero padding of the last character: a character too many or a typo there is not
  if (bits >= 5 || buffer !== 0) throw new ProgressCodeError('format')
  return bytes
}

function addSection(out: number[], type: number, payload: number[]): void {
  out.push(type)
  let len = payload.length
  do {
    const low = len & 0x7f
    len >>>= 7
    out.push(len ? low | 0x80 : low)
  } while (len)
  out.push(...payload)
}

/** The progress as a code (no separators; see `groupCode` for display). */
export function encodeProgress(progress: Progress): string {
  const entries = [...progress.marks]
    .filter(([n, mark]) => Number.isInteger(n) && n >= 1 && n <= MAX_TRICK && Number.isInteger(mark) && mark > 0 && mark < 256)
    .sort((a, b) => a[0] - b[0])
  const out = [VERSION]
  if (entries.length) addSection(out, SECTION_MARKS, encodeTrickMap(entries))

  // the to-do list's order decides the next trick; written only when it is not by trick number
  const todo = entries.filter(([, mark]) => mark === MARK.todo).map(([n]) => n)
  const order = [...new Set([...(progress.todoOrder ?? []).filter(n => todo.includes(n)), ...todo])]
  if (order.some((n, i) => n !== todo[i])) addSection(out, SECTION_TODO_ORDER, encodeOrder(order))

  const crc = crc16(out)
  out.push(crc >> 8, crc & 0xff)
  return toBase32(out)
}

/**
 * The code in what the user pasted or typed: a whole transfer link, or the code with or without
 * separators, in any case. Throws ProgressCodeError for anything that is not a valid code.
 */
export function decodeProgress(input: string): Progress {
  const fromLink = /[#?&]p=([^&#\s]*)/i.exec(input)
  const text = (fromLink ? fromLink[1] : input).toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1')
  const bytes = fromBase32(text)
  if (bytes.length < 3) throw new ProgressCodeError('format')
  const body = bytes.slice(0, -2)
  if (crc16(body) !== bytes[bytes.length - 2] * 256 + bytes[bytes.length - 1]) throw new ProgressCodeError('checksum')
  if (body[0] !== VERSION) throw new ProgressCodeError(body[0] > VERSION ? 'version' : 'format')

  // the first section of each type counts; types this page does not know are skipped
  const sections = new Map<number, number[]>()
  let pos = 1
  while (pos < body.length) {
    const type = body[pos++]
    let len = 0
    for (let shift = 0; ; shift += 7) {
      if (pos >= body.length || shift > 21) throw new ProgressCodeError('format')
      const byte = body[pos++]
      len += (byte & 0x7f) * 2 ** shift
      if (!(byte & 0x80)) break
    }
    if (pos + len > body.length) throw new ProgressCodeError('format')
    if (!sections.has(type)) sections.set(type, body.slice(pos, pos + len))
    pos += len
  }

  const marksPayload = sections.get(SECTION_MARKS)
  const marks = marksPayload ? decodeTrickMap(marksPayload) : new Map<number, number>()
  const orderPayload = sections.get(SECTION_TODO_ORDER)
  const todo = [...marks].filter(([, mark]) => mark === MARK.todo).map(([n]) => n)
  return orderPayload ? { marks, todoOrder: decodeOrder(orderPayload, todo) } : { marks }
}

/** The code in groups of four, easier to read out and type: "1A2B-3C4D-5E". */
export function groupCode(code: string): string {
  return code.match(/.{1,4}/g)?.join('-') ?? ''
}
