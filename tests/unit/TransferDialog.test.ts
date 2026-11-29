import { beforeEach, describe, expect, it } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, getActivePinia, setActivePinia } from 'pinia'
import { createI18n } from 'vue-i18n'
import en from '../../src/locales/en.json'
import TransferDialog from '../../src/components/progress/TransferDialog.vue'
import ImportDialog from '../../src/components/progress/ImportDialog.vue'
import { decodeProgress, groupCode } from '../../src/scripts/progressCode'
import { useIrrelevantStore, useMasteredStore, useTodoStore } from '../../src/scripts/store'
import { progressCode, usePendingImport } from '../../src/scripts/transfer'

// jsdom has no showModal/close on <dialog>
HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', '') }
HTMLDialogElement.prototype.close = function () { this.removeAttribute('open') }

const i18n = createI18n({ legacy: false, locale: 'en', messages: { en } })
const lists = () => ({ mastered: useMasteredStore().list, todo: useTodoStore().list, irrelevant: useIrrelevantStore().list })

// the code another device with these lists would show
function codeOf(mastered: string[], todo: string[] = [], irrelevant: string[] = []) {
  const here = getActivePinia()!
  const other = createPinia()
  useMasteredStore(other).list = mastered
  useTodoStore(other).list = todo
  useIrrelevantStore(other).list = irrelevant
  const code = progressCode(other)
  setActivePinia(here)
  return code
}

async function openTransfer() {
  const w = mount(TransferDialog, { global: { plugins: [i18n] }, attachTo: document.body })
  await w.get('button').trigger('click')
  await flushPromises()
  return w
}

describe('TransferDialog', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
    usePendingImport().value = null
  })

  it('shows the link to the progress page, a QR code and the code in groups', async () => {
    useMasteredStore().list = ['0001', '0042']
    const w = await openTransfer()
    const code = progressCode()
    expect(w.get('.link').text()).toBe(`${location.origin}/en/MyProgress#p=${code}`)
    expect(w.get('.code').text()).toBe(groupCode(code))
    expect(w.get('.qr img').attributes('src')).toMatch(/^data:image\/svg\+xml/)
    w.unmount()
  })

  it('takes a typed code on a device without progress', async () => {
    const w = await openTransfer()
    await w.get('textarea').setValue(groupCode(codeOf(['0003'], ['0005'])).toLowerCase())
    await w.findAll('button').find(b => b.text() === en.myProgress.importCode)!.trigger('click')
    expect(lists()).toEqual({ mastered: ['0003'], todo: ['0005'], irrelevant: [] })
    expect(w.get('.status').text()).toBe(en.myProgress.codeApplied)
    // the code shown is this device's again, now with the new marks
    expect(w.get('.code').text()).toBe(groupCode(progressCode()))
    w.unmount()
  })

  it('says when a code has a typo', async () => {
    const w = await openTransfer()
    const code = codeOf(['0003'])
    await w.get('textarea').setValue(code.slice(0, 3) + (code[3] === 'A' ? 'B' : 'A') + code.slice(4))
    await w.findAll('button').find(b => b.text() === en.myProgress.importCode)!.trigger('click')
    expect(w.get('.status').text()).toBe(en.myProgress.codeInvalid)
    expect(lists().mastered).toEqual([])
    w.unmount()
  })

  it('hands over to the import dialog when this device has progress too', async () => {
    useMasteredStore().list = ['0001']
    const w = await openTransfer()
    await w.get('textarea').setValue(codeOf(['0002']))
    await w.findAll('button').find(b => b.text() === en.myProgress.importCode)!.trigger('click')
    await flushPromises()
    expect(usePendingImport().value?.progress?.marks).toEqual(new Map([[2, 1]]))
    // this dialog closes; nothing changes until the user picks replace or merge
    expect(w.get('dialog').attributes('open')).toBeUndefined()
    expect(lists().mastered).toEqual(['0001'])
    w.unmount()
  })
})

describe('ImportDialog', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
    usePendingImport().value = null
  })

  const mountImport = async () => {
    const w = mount(ImportDialog, { global: { plugins: [i18n] }, attachTo: document.body })
    await flushPromises()
    return w
  }
  it('compares both devices and merges on request', async () => {
    useMasteredStore().list = ['0001']
    useTodoStore().list = ['0004']
    usePendingImport().value = { progress: decodeProgress(codeOf(['0002', '0004'], [], ['0007'])) }
    const w = await mountImport()
    expect(w.get('dialog').attributes('open')).toBeDefined()
    const counts = w.findAll('dd').map(d => d.text())
    expect(counts).toEqual(['1 mastered · 1 todo · 0 not interested', '2 mastered · 0 todo · 1 not interested'])
    await w.findAll('button').find(b => b.text() === en.myProgress.merge)!.trigger('click')
    expect(lists()).toEqual({ mastered: ['0001', '0004', '0002'], todo: [], irrelevant: ['0007'] })
    expect(usePendingImport().value).toBeNull()
    w.unmount()
  })

  it('replaces on request', async () => {
    useMasteredStore().list = ['0001']
    usePendingImport().value = { progress: decodeProgress(codeOf(['0002'], ['0003'])) }
    const w = await mountImport()
    await w.findAll('button').find(b => b.text() === en.myProgress.replace)!.trigger('click')
    expect(lists()).toEqual({ mastered: ['0002'], todo: ['0003'], irrelevant: [] })
    w.unmount()
  })

  it('reports a broken link, and a code from a newer version', async () => {
    usePendingImport().value = { problem: 'checksum' }
    const w = await mountImport()
    expect(w.get('[role="alert"]').text()).toBe(en.myProgress.codeInvalid)
    usePendingImport().value = { problem: 'version' }
    await flushPromises()
    expect(w.get('[role="alert"]').text()).toBe(en.myProgress.codeNewer)
    w.unmount()
  })

  it('closing changes nothing', async () => {
    useMasteredStore().list = ['0001']
    usePendingImport().value = { progress: decodeProgress(codeOf(['0002'])) }
    const w = await mountImport()
    await w.get('.close').trigger('click')
    expect(usePendingImport().value).toBeNull()
    expect(lists().mastered).toEqual(['0001'])
    w.unmount()
  })
})
