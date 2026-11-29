import { describe, expect, it } from 'vitest'
import QRCode from 'qrcode'
import { decodeProgress, encodeProgress, groupCode, MARK, ProgressCodeError, type Progress } from '../../src/scripts/progressCode'

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const marks = (entries: Array<[number, number]>): Progress => ({ marks: new Map(entries) })
const roundTrip = (p: Progress) => decodeProgress(encodeProgress(p))

// deterministic pseudo-random numbers, so a size check means the same thing on every run
function random(seed: number) {
  return () => {
    seed = (seed * 1103515245 + 12345) % 2 ** 31
    return seed / 2 ** 31
  }
}
// `tricks` tricks, each marked with the given chances (mastered, todo, not interested)
function userWith(tricks: number, [m, t, i]: [number, number, number], seed = 1): Progress {
  const rnd = random(seed)
  const map = new Map<number, number>()
  for (let n = 1; n <= tricks; n++) {
    const r = rnd()
    if (r < m) map.set(n, MARK.mastered)
    else if (r < m + t) map.set(n, MARK.todo)
    else if (r < m + t + i) map.set(n, MARK.irrelevant)
  }
  return { marks: map }
}
const qrVersion = (code: string) =>
  QRCode.create(`https://freestylepedia.org/de/MyProgress#p=${code}`, { errorCorrectionLevel: 'H' }).version

function problemOf(input: string) {
  try {
    decodeProgress(input)
  } catch (e) {
    return e instanceof ProgressCodeError ? e.problem : 'other error'
  }
  return 'no error'
}

// Builds a code by hand from container bytes, for formats this page cannot write itself.
function crc16(bytes: number[]) {
  let crc = 0xffff
  for (const b of bytes) {
    crc ^= b << 8
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff
  }
  return crc
}
function codeFromBytes(body: number[]) {
  const bytes = [...body, crc16(body) >> 8, crc16(body) & 0xff]
  let bits = bytes.map(b => b.toString(2).padStart(8, '0')).join('')
  bits += '0'.repeat((5 - (bits.length % 5)) % 5)
  return bits.match(/.{5}/g)!.map(b => ALPHABET[parseInt(b, 2)]).join('')
}
// the container bytes of a code (version, sections), without the checksum
function bytesOf(code: string) {
  const bits = [...code].map(c => ALPHABET.indexOf(c).toString(2).padStart(5, '0')).join('')
  const bytes = bits.match(/.{8}/g)!.map(b => parseInt(b, 2))
  return bytes.slice(0, -2)
}

describe('progress code', () => {
  it('round-trips no marks, one mark and every kind of mark', () => {
    expect(roundTrip(marks([])).marks).toEqual(new Map())
    expect(roundTrip(marks([[42, MARK.mastered]])).marks).toEqual(new Map([[42, MARK.mastered]]))
    const all = marks([[1, MARK.mastered], [2, MARK.todo], [3, MARK.irrelevant], [94, MARK.mastered], [1000, MARK.todo]])
    expect(roundTrip(all).marks).toEqual(all.marks)
  })

  it('uses only characters that are easy to read and fit the QR alphanumeric mode', () => {
    const code = encodeProgress(userWith(500, [0.3, 0.1, 0.1]))
    expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]+$/)
  })

  it('round-trips sparse and dense users of 1000 tricks', () => {
    for (const odds of [[0.01, 0, 0], [0.05, 0.02, 0.01], [0.2, 0.05, 0.05], [0.5, 0.2, 0.2], [1, 0, 0], [0.34, 0.33, 0.33]] as const) {
      const p = userWith(1000, odds as [number, number, number], 7)
      expect(roundTrip(p).marks).toEqual(p.marks)
    }
  })

  it('stays short: a few characters for a beginner, about 50 for every one of today’s tricks', () => {
    expect(encodeProgress(marks([])).length).toBe(5)
    expect(encodeProgress(marks([[3, MARK.mastered], [17, MARK.mastered], [42, MARK.todo]])).length).toBeLessThanOrEqual(16)
    // only mastered marks take 1 bit per trick
    expect(encodeProgress(userWith(94, [1, 0, 0])).length).toBeLessThanOrEqual(32)
    expect(encodeProgress(userWith(94, [0.34, 0.33, 0.33])).length).toBeLessThanOrEqual(52)
  })

  it('fits 1000 tricks into one QR code a phone can read off a screen', () => {
    // worst case: every one of 1000 tricks marked, all three kinds mixed (version 19: 93 modules)
    const full = encodeProgress(userWith(1000, [0.34, 0.33, 0.33]))
    expect(full.length).toBeLessThanOrEqual(420)
    expect(qrVersion(full)).toBeLessThanOrEqual(19)
    // a keen skater: 150 mastered, 30 to do, 50 not interested out of 1000
    const keen = encodeProgress(userWith(1000, [0.15, 0.03, 0.05]))
    expect(keen.length).toBeLessThan(full.length * 0.75)
    expect(qrVersion(keen)).toBeLessThanOrEqual(16)
    // a beginner: 10 mastered out of 1000 takes no bigger a QR code than all of today's 94 tricks
    // (the link without a code already needs version 5)
    expect(qrVersion(encodeProgress(userWith(1000, [0.01, 0, 0])))).toBeLessThanOrEqual(qrVersion(encodeProgress(userWith(94, [0.34, 0.33, 0.33]))))
  })

  it('keeps the to-do order, and leaves it out when it is by trick number', () => {
    const p: Progress = { marks: new Map([[5, MARK.todo], [9, MARK.todo], [2, MARK.todo], [1, MARK.mastered]]), todoOrder: [9, 2, 5] }
    expect(roundTrip(p).todoOrder).toEqual([9, 2, 5])
    const byNumber = encodeProgress({ ...p, todoOrder: [2, 5, 9] })
    expect(byNumber).toBe(encodeProgress({ marks: p.marks }))
    expect(decodeProgress(byNumber).todoOrder).toBeUndefined()
  })

  it('cleans a to-do order that does not match the marks', () => {
    // 7 is not on the to-do list, 9 is listed twice, 5 is missing: it goes last
    const p: Progress = { marks: new Map([[5, MARK.todo], [9, MARK.todo], [2, MARK.todo]]), todoOrder: [9, 7, 9, 2] }
    expect(roundTrip(p).todoOrder).toEqual([9, 2, 5])
  })

  it('leaves out marks it cannot store', () => {
    const p = marks([[0, MARK.mastered], [-3, MARK.todo], [1.5, MARK.todo], [4, 0], [8, MARK.irrelevant]])
    expect(roundTrip(p).marks).toEqual(new Map([[8, MARK.irrelevant]]))
  })

  it('reads a code typed by hand: any case, groups, spaces, I/L for 1 and O for 0', () => {
    const p = userWith(94, [0.3, 0.1, 0.1])
    const code = encodeProgress(p)
    const typed = groupCode(code).toLowerCase().replace(/1/g, 'l').replace(/0/g, 'o').replace(/-/g, ' - ')
    expect(decodeProgress(typed).marks).toEqual(p.marks)
    expect(decodeProgress(`  ${code}\n`).marks).toEqual(p.marks)
  })

  it('reads the code out of a whole transfer link', () => {
    const p = marks([[1, MARK.mastered], [2, MARK.todo]])
    const code = encodeProgress(p)
    expect(decodeProgress(`https://freestylepedia.org/de/MyProgress#p=${code}`).marks).toEqual(p.marks)
    expect(decodeProgress(`#p=${code}`).marks).toEqual(p.marks)
  })

  it('groups a code in fours', () => {
    expect(groupCode('ABCDEFGHJK')).toBe('ABCD-EFGH-JK')
    expect(groupCode('')).toBe('')
  })

  it('catches every single typo and a swap of two characters', () => {
    const code = encodeProgress(userWith(94, [0.3, 0.1, 0.1]))
    for (let i = 0; i < code.length; i++) {
      const other = ALPHABET[(ALPHABET.indexOf(code[i]) + 1 + (i % 31)) % 32]
      expect(problemOf(code.slice(0, i) + other + code.slice(i + 1)), `typo at ${i}`).not.toBe('no error')
    }
    for (let i = 0; i + 1 < code.length; i++) {
      if (code[i] === code[i + 1]) continue
      const swapped = code.slice(0, i) + code[i + 1] + code[i] + code.slice(i + 2)
      expect(problemOf(swapped), `swap at ${i}`).not.toBe('no error')
    }
  })

  it('rejects codes that are cut off, too long or not a code', () => {
    const code = encodeProgress(userWith(94, [0.3, 0.1, 0.1]))
    expect(problemOf(code.slice(0, -1))).not.toBe('no error')
    expect(problemOf(code.slice(0, 10))).not.toBe('no error')
    expect(problemOf(code + 'A')).not.toBe('no error')
    expect(problemOf('')).toBe('format')
    expect(problemOf('ÄÖÜ!')).toBe('chars')
    expect(problemOf('U'.repeat(10))).toBe('chars')
  })

  it('says when a code comes from a newer version of the format', () => {
    expect(problemOf(codeFromBytes([2]))).toBe('version')
    expect(problemOf(codeFromBytes([0]))).toBe('format')
  })

  it('skips sections it does not know, so a code from a newer page still loads its marks', () => {
    const body = bytesOf(encodeProgress(marks([[3, MARK.mastered], [4, MARK.todo]])))
    // an unknown section (type 200, 3 bytes) before and after the known ones
    const newer = [body[0], 200, 3, 9, 9, 9, ...body.slice(1), 201, 1, 7]
    expect(decodeProgress(codeFromBytes(newer)).marks).toEqual(new Map([[3, MARK.mastered], [4, MARK.todo]]))
  })

  it('stores more bits per trick when there are more kinds of marks, without a new version', () => {
    // a later page with a 5th kind of mark writes 3 bits per trick; this decoder passes the value on
    const p = marks([[1, 5], [2, MARK.mastered], [40, MARK.irrelevant]])
    expect(bytesOf(encodeProgress(p))[0]).toBe(1)
    expect(roundTrip(p).marks).toEqual(p.marks)
  })

  it('refuses crafted codes that claim more data than they hold', () => {
    // a marks section claiming 100 bytes with 2 present
    expect(problemOf(codeFromBytes([1, 1, 100, 0, 0]))).toBe('format')
    // a bit field claiming 2^20 tricks with 1 bit each: bit field, width 1, gamma(2^20), then 3 bits
    expect(problemOf(codeFromBytes([1, 1, 6, 0, 0, 0, 0x80, 0, 0]))).toBe('format')
    // gaps claiming 1000 marks
    expect(problemOf(codeFromBytes([1, 1, 3, 0b10000000, 0b00000000, 0b01111101]))).toBe('format')
    // an unfinished length
    expect(problemOf(codeFromBytes([1, 1, 0x80]))).toBe('format')
  })
})
