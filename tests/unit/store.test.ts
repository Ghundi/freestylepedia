import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { getFilteredTricks } from '../../src/scripts/helpers'
import { normalizeIds, useIrrelevantStore, useMarkedStore, useMasteredStore, useTodoStore } from '../../src/scripts/store'
import type { Trick } from '../../src/scripts/trickStore'

// Ids saved before 2026-08-22 (commit 8e29521) carry the old "trick" prefix.
const trick = (trickID: string) => ({ trickID, title: ['T' + trickID] }) as unknown as Trick

const stores = [
  ['todo', useTodoStore],
  ['mastered', useMasteredStore],
  ['irrelevant', useIrrelevantStore],
] as const

describe.each(stores)('%s store with legacy ids', (key, useStore) => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('normalizes the stored list on load and writes it back', () => {
    localStorage.setItem(key, JSON.stringify(['trick0042', '0001', '0042']))
    expect(useStore().list).toEqual(['0042', '0001'])
    expect(JSON.parse(localStorage.getItem(key)!)).toEqual(['0042', '0001'])
  })

  it('toggle removes an entry that was stored with the legacy prefix', async () => {
    localStorage.setItem(key, JSON.stringify(['trick0042', '0001']))
    const store = useStore()
    store.toggle(trick('0042'))
    expect(store.list).toEqual(['0001'])
    await nextTick()
    expect(JSON.parse(localStorage.getItem(key)!)).toEqual(['0001'])
  })

  it('loadHash normalizes legacy ids from an old transfer link', () => {
    const store = useStore()
    store.loadHash('trick0042,0003,0042')
    expect(store.list).toEqual(['0042', '0003'])
  })

  it('leaves a list of current ids as it is', () => {
    localStorage.setItem(key, JSON.stringify(['0003', '0001']))
    expect(useStore().list).toEqual(['0003', '0001'])
  })
})

describe.each(stores)('%s store: transfer links, other tabs, blocked storage', (key, useStore) => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('loadHash adds to the existing list and drops empty or unknown ids', () => {
    localStorage.setItem(key, JSON.stringify(['0010']))
    const store = useStore()
    store.loadHash('0001, ,abc,,trick0002', id => ['0001', '0002', '0010'].includes(id))
    expect(store.list).toEqual(['0010', '0001', '0002'])
  })

  it('an empty or junk link leaves the list as it was', () => {
    localStorage.setItem(key, JSON.stringify(['0010']))
    const store = useStore()
    store.loadHash('', () => true)
    store.loadHash('abc,9999', () => false)
    expect(store.list).toEqual(['0010'])
  })

  it('reloads the list when another tab changes it, so a later toggle keeps both marks', async () => {
    const store = useStore()
    localStorage.setItem(key, JSON.stringify(['0006']))
    window.dispatchEvent(new StorageEvent('storage', { key }))
    expect(store.list).toEqual(['0006'])
    store.toggle(trick('0001'))
    await nextTick()
    expect(JSON.parse(localStorage.getItem(key)!)).toEqual(['0006', '0001'])
  })

  it('keeps working in memory when localStorage throws', async () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new DOMException('denied', 'SecurityError') })
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError') })
    try {
      const store = useStore()
      expect(store.list).toEqual([])
      store.toggle(trick('0001'))
      await nextTick()
      expect(store.list).toEqual(['0001'])
    } finally {
      get.mockRestore()
      set.mockRestore()
    }
  })
})

describe('mastering a trick', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('takes it off the todo list; unmarking it does not put it back', () => {
    const todo = useTodoStore()
    const mastered = useMasteredStore()
    todo.toggle(trick('0001'))
    todo.toggle(trick('0002'))
    mastered.toggle(trick('0001'))
    expect(todo.list).toEqual(['0002'])
    mastered.toggle(trick('0001'))
    expect(mastered.list).toEqual([])
    expect(todo.list).toEqual(['0002'])
  })

  it('putting a mastered trick back on the todo list unmasters it', () => {
    const todo = useTodoStore()
    const mastered = useMasteredStore()
    mastered.toggle(trick('0001'))
    todo.toggle(trick('0001'))
    expect(todo.list).toEqual(['0001'])
    expect(mastered.list).toEqual([])
  })
})

describe('normalizeIds', () => {
  it('drops values that are not trick ids', () => {
    expect(normalizeIds(['trick0001', null, 42, {}, '', '0002', '0001'])).toEqual(['0001', '42', '0002'])
  })
})

describe('saved progress that disagrees with itself', () => {
  beforeEach(() => {
    localStorage.clear()
  })
  it('counts a trick saved as both mastered and to-do as mastered', () => {
    localStorage.setItem('mastered', JSON.stringify(['0001']))
    localStorage.setItem('todo', JSON.stringify(['0001', '0002']))
    setActivePinia(createPinia())
    expect(useTodoStore().list).toEqual(['0002'])
    expect(useMasteredStore().list).toEqual(['0001'])
  })
  it('leaves malformed ids out of the transfer link', () => {
    localStorage.setItem('mastered', JSON.stringify(['0001', 'abc', '12']))
    setActivePinia(createPinia())
    expect(useMasteredStore().getHash()).toBe('0001')
  })
})

describe('marking a trick as not interested', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('takes it off the todo and mastered lists', () => {
    const todo = useTodoStore()
    const mastered = useMasteredStore()
    const irrelevant = useIrrelevantStore()
    todo.toggle(trick('0001'))
    mastered.toggle(trick('0002'))
    irrelevant.toggle(trick('0001'))
    irrelevant.toggle(trick('0002'))
    expect(irrelevant.list).toEqual(['0001', '0002'])
    expect(todo.list).toEqual([])
    expect(mastered.list).toEqual([])
  })

  it('is undone by putting the trick on the todo list or mastering it', () => {
    const irrelevant = useIrrelevantStore()
    irrelevant.toggle(trick('0001'))
    irrelevant.toggle(trick('0002'))
    useTodoStore().toggle(trick('0001'))
    useMasteredStore().toggle(trick('0002'))
    expect(irrelevant.list).toEqual([])
    expect(irrelevant.isIrrelevant(trick('0001'))).toBe(false)
  })

  it('counts a trick saved as both mastered or to-do and not interested as mastered or to-do', () => {
    localStorage.setItem('mastered', JSON.stringify(['0001']))
    localStorage.setItem('todo', JSON.stringify(['0002']))
    localStorage.setItem('irrelevant', JSON.stringify(['0001', '0002', '0003']))
    setActivePinia(createPinia())
    expect(useIrrelevantStore().list).toEqual(['0003'])
  })
})

describe('the "not interested" status filter', () => {
  const t = (trickID: string) => ({ trickID, title: ['T' + trickID], difficulty: 1, category: 'stop', connections: [], requirements: [] }) as unknown as Trick
  const all = [t('0001'), t('0002'), t('0003')]

  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
    useTodoStore().toggle(all[0])
    useIrrelevantStore().toggle(all[1])
  })

  it('shows every trick, the ones not interested in included, by default', () => {
    expect(getFilteredTricks(all).map(x => x.trickID)).toEqual(['0001', '0002', '0003'])
  })

  it('shows only the tricks marked not interested when picked', () => {
    useMarkedStore().update(['mastered', 'non-mastered', 'irrelevant'])
    expect(getFilteredTricks(all).map(x => x.trickID)).toEqual(['0002'])
  })

  it('shows to-do and not-interested tricks when both are picked', () => {
    useMarkedStore().update(['mastered', 'non-mastered', 'todo', 'irrelevant'])
    expect(getFilteredTricks(all).map(x => x.trickID)).toEqual(['0001', '0002'])
  })
})
