import { afterEach, describe, expect, it, vi } from 'vitest'
import { defineComponent } from 'vue'
import { mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { createI18n } from 'vue-i18n'
import { createMemoryHistory, createRouter } from 'vue-router'
import en from '../../src/locales/en.json'
import AppFooter from '../../src/components/layout/AppFooter.vue'

const Page = defineComponent({ render: () => null })

async function mountFooter() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{
      path: '/:lang/',
      children: [
        { path: '', name: 'Home', component: Page },
        { path: 'AboutUs', name: 'AboutUs', component: Page },
        { path: 'Help', name: 'Help', component: Page },
      ],
    }],
  })
  await router.push('/en/')
  const i18n = createI18n({ legacy: false, locale: 'en', messages: { en } })
  return mount(AppFooter, { global: { plugins: [router, i18n, createPinia()] } })
}

describe('AppFooter', () => {
  it('links to About us and Help in the current language', async () => {
    const w = await mountFooter()
    const about = w.findAll('a').find(a => a.text() === en.aboutUs.aboutUs)
    const help = w.findAll('a').find(a => a.text() === en.footer.help)
    expect(about?.attributes('href')).toBe('/en/AboutUs')
    expect(help?.attributes('href')).toBe('/en/Help')
  })

  describe('build stamp', () => {
    afterEach(() => vi.unstubAllEnvs())

    it('shows the commit, linked on GitHub, and the day of the build', async () => {
      vi.stubEnv('APP_COMMIT', '2357d21')
      vi.stubEnv('APP_BUILD_DATE', '2026-12-05')
      const version = (await mountFooter()).find('.version')
      expect(version.text()).toBe('Freestylepedia · 2357d21 · 2026-12-05')
      expect(version.find('a').attributes('href')).toBe('https://github.com/Ghundi/freestylepedia/commit/2357d21')
    })

    it('shows dev without a link when the build knows no commit', async () => {
      vi.stubEnv('APP_COMMIT', '')
      vi.stubEnv('APP_BUILD_DATE', '')
      const version = (await mountFooter()).find('.version')
      expect(version.text()).toBe('Freestylepedia · dev')
      expect(version.find('a').exists()).toBe(false)
    })
  })
})
