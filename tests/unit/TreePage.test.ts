import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createI18n } from 'vue-i18n'
import { createMemoryHistory, createRouter } from 'vue-router'
import en from '../../src/locales/en.json'
import TreePage from '../../src/components/paths/TreePage.vue'
import { useTrickStore } from '../../src/scripts/trickStore'
import PathList from '../../src/components/paths/PathList.vue'
import PathSheet from '../../src/components/paths/PathSheet.vue'

const originalMatchMedia = window.matchMedia
let listener: (e: { matches: boolean }) => void = () => {}
// stubs matchMedia: no stub is the phone case, matches=true the wide case
function stubWide(matches: boolean) {
  window.matchMedia = vi.fn(() => ({
    matches,
    addEventListener: (_: string, l: typeof listener) => { listener = l },
    removeEventListener: () => {},
  })) as never
}

async function mountTree(active: 'TrickTree' | 'CategoryTree') {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/:lang/TrickTree', name: 'TrickTree', component: { template: '<div/>' } },
      { path: '/:lang/CategoryTree', name: 'CategoryTree', component: { template: '<div/>' } },
      { path: '/:lang/trick/:trickname', name: 'Trick', component: { template: '<div/>' } },
    ],
  })
  router.push(`/en/${active}`)
  await router.isReady()
  const pinia = createPinia()
  setActivePinia(pinia)
  useTrickStore().loadTricks()
  const i18n = createI18n({ legacy: false, locale: 'en', messages: { en } })
  return mount(TreePage, {
    props: { active, nodes: [], edges: [], extent: [[0, 0], [100, 100]], description: en.trickTree.description },
    // Vue Flow needs ResizeObserver, which jsdom lacks; these tests are about the page around it
    global: { plugins: [router, i18n, pinia], stubs: { VueFlow: true } },
  })
}

// the graph and its controls are loaded only on wide screens, after the page has mounted
const graphShown = (w: Awaited<ReturnType<typeof mountTree>>) =>
  vi.waitFor(() => expect(w.find('.controls').exists()).toBe(true), { timeout: 5000 })

describe('TreePage', () => {
  HTMLDialogElement.prototype.showModal = vi.fn()
  HTMLDialogElement.prototype.close = vi.fn()
  afterEach(() => { window.matchMedia = originalMatchMedia })

  it.each(['TrickTree', 'CategoryTree'] as const)('gives the %s page one h1 naming the Paths tab', async (active) => {
    stubWide(true)
    const w = await mountTree(active)
    const h1 = w.findAll('h1')
    expect(h1).toHaveLength(1)
    expect(h1[0].text()).toBe(en.tabs.paths)
  })
  it('offers zoom in, zoom out and fit controls with accessible names', async () => {
    stubWide(true)
    const w = await mountTree('TrickTree')
    await graphShown(w)
    const labels = w.findAll('.controls button').map(b => b.attributes('aria-label'))
    expect(labels).toEqual([en.paths.zoomIn, en.paths.zoomOut, en.paths.fit])
  })
  it('orders the switch by category, then by level', async () => {
    stubWide(true)
    const w = await mountTree('TrickTree')
    const labels = w.findAll('[role="radio"], [role="tab"], button').filter(b => [en.paths.byCategory, en.paths.byLevel].includes(b.text())).map(b => b.text())
    expect(labels).toEqual([en.paths.byCategory, en.paths.byLevel])
  })
  it('passes the graph and its view to the graph component', async () => {
    stubWide(true)
    const w = await mountTree('CategoryTree')
    await graphShown(w)
    const flow = w.findComponent({ name: 'VueFlow' })
    expect(flow.props('id')).toBe('CategoryTree')
    expect(flow.props('translateExtent')).toEqual([[0, 0], [100, 100]])
  })
  it.each([['CategoryTree', 'category'], ['TrickTree', 'level']] as const)('shows the %s list on a phone, without the graph', async (active, mode) => {
    const w = await mountTree(active)
    await flushPromises()
    expect(w.find('.zone').exists()).toBe(false)
    expect(w.find('.controls').exists()).toBe(false)
    expect(w.findComponent(PathList).props('mode')).toBe(mode)
    expect(w.text()).toContain(en.paths.hint)
  })
  it('keeps the sheet closed after going wide and back to a phone', async () => {
    stubWide(false)
    const w = await mountTree('CategoryTree')
    const trick = useTrickStore().tricks[0]
    w.findComponent(PathList).vm.$emit('open', trick)
    await w.vm.$nextTick()
    expect(w.findComponent(PathSheet).props('trick')).toEqual(trick)
    listener({ matches: true })
    await w.vm.$nextTick()
    listener({ matches: false })
    await w.vm.$nextTick()
    expect(w.findComponent(PathSheet).props('trick')).toBeNull()
  })
})
