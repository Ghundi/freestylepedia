import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, getActivePinia, setActivePinia } from 'pinia'
import { useIrrelevantStore, useMasteredStore, useTodoStore } from '../../src/scripts/store'
import { applyProgress, applyTransferHash, applyTransferQuery, countMarks, importCode, isKnownTrickId, progressCode, progressLink, usePendingImport } from '../../src/scripts/transfer'
import { decodeProgress, MARK } from '../../src/scripts/progressCode'

describe('transfer link', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('returns null when the query carries no progress', () => {
    expect(applyTransferQuery({ q: 'x' })).toBeNull()
  })

  it('adds known ids to both lists and returns the query without them', () => {
    localStorage.setItem('mastered', JSON.stringify(['0010']))
    const rest = applyTransferQuery({ mastered: '0001,trick0003,9999,', todo: '0042', tab: 'a' })
    expect(rest).toEqual({ tab: 'a' })
    expect(useMasteredStore().list).toEqual(['0010', '0001', '0003'])
    expect(useTodoStore().list).toEqual(['0042'])
  })

  it('accepts the keys in any case', () => {
    expect(applyTransferQuery({ MASTERED: '0001' })).toEqual({})
    expect(useMasteredStore().list).toEqual(['0001'])
  })

  it('knows the ids of the data file, unreleased tricks included', () => {
    expect(isKnownTrickId('0001')).toBe(true)
    expect(isKnownTrickId('9999')).toBe(false)
    expect(isKnownTrickId('')).toBe(false)
  })

  it('adds the tricks not interested in, and a mastered or to-do mark from either device wins', () => {
    const rest = applyTransferQuery({ irrelevant: '0001,0002,0003', mastered: '0001', todo: '0002' })
    expect(rest).toEqual({})
    expect(useIrrelevantStore().list).toEqual(['0003'])
    expect(useMasteredStore().list).toEqual(['0001'])
    expect(useTodoStore().list).toEqual(['0002'])
  })

  it('leaves no trick both mastered and on the todo list', () => {
    applyTransferQuery({ todo: '0001,0002', mastered: '0001' })
    expect(useMasteredStore().list).toEqual(['0001'])
    expect(useTodoStore().list).toEqual(['0002'])
  })
})

describe('progress code transfer', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
    usePendingImport().value = null
  })

  const lists = () => ({ mastered: useMasteredStore().list, todo: useTodoStore().list, irrelevant: useIrrelevantStore().list })
  // the code another device with these lists would show (passing a pinia makes it the active one: put this one back)
  const codeOf = (m: string[], t: string[], i: string[]) => {
    const here = getActivePinia()
    const other = createPinia()
    useMasteredStore(other).list = m
    useTodoStore(other).list = t
    useIrrelevantStore(other).list = i
    const code = progressCode(other)
    setActivePinia(here!)
    return code
  }

  it('carries every mark and the to-do order from one device to another', () => {
    const code = codeOf(['0001', '0042'], ['0009', '0003', '0050'], ['0007'])
    expect(importCode(code)).toBe('applied')
    expect(lists()).toEqual({ mastered: ['0001', '0042'], todo: ['0009', '0003', '0050'], irrelevant: ['0007'] })
  })

  it('builds a link to the progress page with the code in the hash', () => {
    useMasteredStore().list = ['0001']
    const link = progressLink('https://freestylepedia.org', '/', 'de')
    expect(link).toBe(`https://freestylepedia.org/de/MyProgress#p=${progressCode()}`)
    expect(decodeProgress(link).marks).toEqual(new Map([[1, MARK.mastered]]))
  })

  it('applies at once on a device without progress, and reports when nothing would change', () => {
    const code = codeOf(['0001'], [], [])
    expect(importCode(code)).toBe('applied')
    expect(importCode(code)).toBe('same')
    expect(usePendingImport().value).toBeNull()
  })

  it('asks before touching progress already on this device', () => {
    useMasteredStore().list = ['0002']
    expect(importCode(codeOf(['0001'], [], []))).toBe('asked')
    expect(usePendingImport().value?.progress?.marks).toEqual(new Map([[1, MARK.mastered]]))
    expect(lists().mastered).toEqual(['0002'])
  })

  it('replace keeps only the other device’s marks', () => {
    useMasteredStore().list = ['0002']
    useTodoStore().list = ['0005']
    applyProgress(decodeProgress(codeOf(['0001'], ['0003'], ['0004'])), 'replace')
    expect(lists()).toEqual({ mastered: ['0001'], todo: ['0003'], irrelevant: ['0004'] })
  })

  it('merge keeps both: mastered wins over to-do, both win over not interested, local to-do order first', () => {
    useMasteredStore().list = ['0001']
    useTodoStore().list = ['0006', '0002', '0003']
    useIrrelevantStore().list = ['0004']
    applyProgress(decodeProgress(codeOf(['0002', '0010'], ['0008', '0004'], ['0003', '0011'])), 'merge')
    expect(lists()).toEqual({
      mastered: ['0001', '0002', '0010'],
      todo: ['0006', '0003', '0008', '0004'],
      irrelevant: ['0011'],
    })
  })

  it('leaves out tricks this site does not know', () => {
    applyProgress({ marks: new Map([[1, MARK.mastered], [9999, MARK.mastered], [2, 7]]) }, 'replace')
    expect(lists()).toEqual({ mastered: ['0001'], todo: [], irrelevant: [] })
  })

  it('takes a code from the link hash, and reports a broken one through the import dialog', () => {
    expect(applyTransferHash('')).toBe(false)
    expect(applyTransferHash('#section')).toBe(false)
    expect(applyTransferHash(`#p=${codeOf(['0001'], [], [])}`)).toBe(true)
    expect(lists().mastered).toEqual(['0001'])
    expect(applyTransferHash('#p=NOTACODE')).toBe(true)
    expect(usePendingImport().value).toEqual({ problem: 'checksum' })
  })

  it('counts the marks of known tricks', () => {
    expect(countMarks({ marks: new Map([[1, MARK.mastered], [2, MARK.mastered], [3, MARK.todo], [4, MARK.irrelevant], [9999, MARK.todo]]) }))
      .toEqual({ mastered: 2, todo: 1, irrelevant: 1 })
  })
})
