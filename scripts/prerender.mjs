// Build step: a real HTML page for every public route in every language, and a sitemap.
//
// The site is a single-page app, so without this every URL returns the same empty index.html.
// Crawlers that do not run JavaScript (Bing in part, and the link previews of WhatsApp, Discord,
// Telegram, Facebook…) would see no title, description or content. Each page written here is the
// built index.html with the page's own <head> (title, description, canonical, hreflang, Open Graph)
// and its text and links inside #app, which the app replaces when it mounts.
//
// dist/en/trick/Brush/index.html is served at /en/trick/Brush; every other path still gets the app shell.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const SITE_ORIGIN = 'https://freestylepedia.org'
const BRAND = 'Freestylepedia'
const LOGO = 'icons/Blackbirdlogoneuweiss-512x512.png'

// BCP 47 for hreflang and <html lang>: Japanese is "ja", "jp" only in our URLs
export const langTag = (lang) => (lang === 'jp' ? 'ja' : lang)
const OG_LOCALE = { en: 'en_US', de: 'de_DE', fr: 'fr_FR', pl: 'pl_PL', jp: 'ja_JP' }

const esc = (s) => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// strToUrl in src/scripts/helpers.ts
const urlName = (title) => title.replaceAll(' ', '+')

// The app leaves a trick out until its release date has passed (isReleased in src/scripts/helpers.ts).
export const isReleased = (trick, now) => new Date(trick.releaseDate).getTime() < now.getTime()

// getLocalTrickTitles in src/scripts/trickStore.ts: aliases tagged for another language ("de{…}") are left out
function localTitles(trick, lang) {
  return trick.title.flatMap((title) => {
    const tagged = title.match(/^([a-z]{2})\{(.*)\}$/)
    if (!tagged) return [title]
    return tagged[1] === lang ? [tagged[2]] : []
  })
}

function translator(messages, fallbackLocale) {
  const lookup = (lang, key) => key.split('.').reduce((node, k) => node?.[k], messages[lang])
  return (lang, key, params = {}) => {
    const msg = lookup(lang, key) ?? lookup(fallbackLocale, key)
    if (typeof msg !== 'string') throw new Error(`prerender: no text for "${key}"`)
    return msg.replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? ''))
  }
}

const PAGE_META = /<!-- page-meta[\s\S]*?<!-- \/page-meta -->/
const APP_ROOT = '<div id="app"></div>'

/**
 * Every page of the site in every language, and the sitemap listing them.
 * Pure: takes the built index.html and the data, returns the files to write.
 */
export function renderSite({
  template, tricks, messages, locales, fallbackLocale, categories, faqKeys,
  base = '/', origin = SITE_ORIGIN, now = new Date(),
}) {
  if (!PAGE_META.test(template)) throw new Error('prerender: index.html has no <!-- page-meta --> block')
  if (!template.includes(APP_ROOT)) throw new Error(`prerender: index.html has no ${APP_ROOT}`)

  const t = translator(messages, fallbackLocale)
  const released = tricks.filter((trick) => isReleased(trick, now))
  const byId = new Map(released.map((trick) => [trick.trickID, trick]))

  // paths are relative to the base folder, without a leading slash: "en/trick/Forward+Donut"
  const href = (path) => base + encodeURI(path)
  const absolute = (path) => origin + href(path)
  const trickPath = (lang, trick) => `${lang}/trick/${urlName(trick.title[0])}`
  const categoryName = (lang, trick) => t(lang, `categories.${trick.category.toLowerCase()}`)
  const trickLink = (lang, trick) => `<a href="${esc(href(trickPath(lang, trick)))}">${esc(trick.title[0])}</a>`
  const trickList = (lang, list) => `<ul>${list.map((trick) => `<li>${trickLink(lang, trick)}</li>`).join('')}</ul>`
  const byLevelThenName = (a, b) => a.difficulty - b.difficulty || a.title[0].localeCompare(b.title[0])

  const pages = []
  const add = (page) => pages.push(page)

  const staticPage = (key, path, title, description, body) => add({
    key, path, title: (lang) => `${title(lang)} · ${BRAND}`, ogTitle: title, description, body,
  })

  // Home: every released trick, by category, so a crawler finds them all from one page
  add({
    key: 'home',
    path: (lang) => lang,
    title: () => BRAND,
    ogTitle: () => BRAND,
    description: (lang) => t(lang, 'seo.siteDescription'),
    body: (lang) => {
      const groups = categories.map((category) => {
        const list = released.filter((trick) => trick.category.toLowerCase() === category).sort(byLevelThenName)
        if (!list.length) return ''
        const items = list.map((trick) => `<li>${trickLink(lang, trick)} · ${esc(t(lang, 'level', { n: trick.difficulty }))}</li>`)
        return `<section><h2>${esc(t(lang, `categories.${category}`))}</h2><ul>${items.join('')}</ul></section>`
      })
      return `<h1>${BRAND}</h1><p>${esc(t(lang, 'seo.siteDescription'))}</p>`
        + `<nav><ul>`
        + `<li><a href="${esc(href(`${lang}/CategoryTree`))}">${esc(t(lang, 'tabs.paths'))}</a></li>`
        + `<li><a href="${esc(href(`${lang}/Help`))}">FAQ</a></li>`
        + `<li><a href="${esc(href(`${lang}/AboutUs`))}">${esc(t(lang, 'aboutUs.aboutUs'))}</a></li>`
        + `</ul></nav>`
        + groups.join('')
    },
  })

  for (const [key, descKey] of [['CategoryTree', 'categoryTree.description'], ['TrickTree', 'trickTree.description']]) {
    staticPage(key, (lang) => `${lang}/${key}`, (lang) => t(lang, 'tabs.paths'), (lang) => t(lang, descKey),
      (lang) => `<h1>${esc(t(lang, 'tabs.paths'))}</h1><p>${esc(t(lang, descKey))}</p>`)
  }

  staticPage('AboutUs', (lang) => `${lang}/AboutUs`, (lang) => t(lang, 'aboutUs.aboutUs'), (lang) => t(lang, 'aboutUs.story'),
    (lang) => `<h1>${esc(t(lang, 'aboutUs.aboutUs'))}</h1>`
      + `<h2>${esc(t(lang, 'aboutUs.story_title'))}</h2><p>${esc(t(lang, 'aboutUs.story'))}</p>`
      + `<h2>MISG</h2><p>${esc(t(lang, 'aboutUs.MisgDescription'))}</p>`
      + `<h2>Blackbird Ice Freestyle</h2><p>${esc(t(lang, 'aboutUs.BlackbirdDescription'))}</p>`)

  staticPage('Help', (lang) => `${lang}/Help`, () => 'FAQ', (lang) => t(lang, 'faq.usage_answer'),
    (lang) => `<h1>FAQ</h1>` + faqKeys.map((entry) =>
      `<h2>${esc(t(lang, `faq.${entry}_question`))}</h2><p>${esc(t(lang, `faq.${entry}_answer`))}</p>`).join(''))

  for (const trick of released) {
    const description = (lang) => {
      const text = t(lang, 'seo.trickDescription', { name: trick.title[0], category: categoryName(lang, trick), level: trick.difficulty })
      const aliases = localTitles(trick, lang).slice(1)
      return aliases.length ? `${text} ${t(lang, 'seo.alsoKnownAs', { names: aliases.join(', ') })}` : text
    }
    const video = trick.videoID[0]
    // what the trick page shows: requirements first, then the other connections
    const before = trick.requirements.map((id) => byId.get(id)).filter(Boolean)
    const related = trick.connections.filter((id) => !trick.requirements.includes(id)).map((id) => byId.get(id)).filter(Boolean)

    add({
      key: `trick:${trick.trickID}`,
      path: (lang) => trickPath(lang, trick),
      // the trick page sets the same title once it has loaded
      title: () => `${trick.title[0]} · ${BRAND}`,
      ogTitle: () => trick.title[0],
      description,
      image: { url: `https://i.ytimg.com/vi/${video}/hqdefault.jpg`, width: 480, height: 360 },
      body: (lang) => {
        const aliases = localTitles(trick, lang).slice(1)
        // matches the VideoObject the trick page renders (src/pages/Trick.vue)
        const jsonLd = JSON.stringify({
          '@context': 'https://schema.org',
          '@type': 'VideoObject',
          name: trick.title[0],
          description: description(lang),
          thumbnailUrl: `https://i.ytimg.com/vi/${video}/hqdefault.jpg`,
          embedUrl: `https://www.youtube-nocookie.com/embed/${video}?start=4&playsinline=1&rel=0`,
          uploadDate: trick.releaseDate,
        }).replace(/</g, '\\u003c')
        return `<p><a href="${esc(href(lang))}">${BRAND}</a></p>`
          + `<h1>${esc(trick.title[0])}</h1>`
          + (aliases.length ? `<p>${esc(aliases.join(' · '))}</p>` : '')
          + `<p>${esc(categoryName(lang, trick))} · ${esc(t(lang, 'level', { n: trick.difficulty }))}</p>`
          + `<p>${esc(description(lang))}</p>`
          + `<p><a href="https://www.youtube.com/watch?v=${esc(video)}">${esc(t(lang, 'seo.watchVideo'))}</a></p>`
          + (before.length ? `<h2>${esc(t(lang, 'trick.before'))}</h2>${trickList(lang, before)}` : '')
          + (related.length ? `<h2>${esc(t(lang, 'trick.related'))}</h2>${trickList(lang, related)}` : '')
          + `<script type="application/ld+json">${jsonLd}</script>`
      },
    })
  }

  const files = []
  for (const page of pages) {
    const alternates = locales.map((lang) => ({ hreflang: langTag(lang), url: absolute(page.path(lang)) }))
      .concat({ hreflang: 'x-default', url: absolute(page.path(fallbackLocale)) })
    page.alternates = alternates

    for (const lang of locales) {
      const url = absolute(page.path(lang))
      const image = page.image ?? { url: origin + base + LOGO, width: 512, height: 512 }
      const head = [
        `<title>${esc(page.title(lang))}</title>`,
        `<meta name="description" content="${esc(page.description(lang))}">`,
        `<link rel="canonical" href="${esc(url)}">`,
        ...alternates.map((a) => `<link rel="alternate" hreflang="${a.hreflang}" href="${esc(a.url)}">`),
        `<meta property="og:site_name" content="${BRAND}">`,
        `<meta property="og:type" content="${page.image ? 'video.other' : 'website'}">`,
        `<meta property="og:title" content="${esc(page.ogTitle(lang))}">`,
        `<meta property="og:description" content="${esc(page.description(lang))}">`,
        `<meta property="og:url" content="${esc(url)}">`,
        `<meta property="og:image" content="${esc(image.url)}">`,
        `<meta property="og:image:width" content="${image.width}">`,
        `<meta property="og:image:height" content="${image.height}">`,
        `<meta property="og:locale" content="${OG_LOCALE[lang] ?? langTag(lang)}">`,
        ...locales.filter((l) => l !== lang).map((l) => `<meta property="og:locale:alternate" content="${OG_LOCALE[l] ?? langTag(l)}">`),
        `<meta name="twitter:card" content="${page.image ? 'summary_large_image' : 'summary'}">`,
        // People with JavaScript keep seeing what they see today: the page background until the app is up.
        // Crawlers without it read the content below.
        `<script>document.documentElement.classList.add('js')</script>`,
        `<style>.prerendered{max-width:960px;margin:0 auto;padding:16px;line-height:1.5}.js .prerendered{visibility:hidden}</style>`,
      ].join('\n    ')

      const html = template
        .replace(/<html lang="[^"]*"/, `<html lang="${langTag(lang)}"`)
        .replace(PAGE_META, () => head)
        .replace(APP_ROOT, () => `<div id="app"><main class="prerendered">${page.body(lang)}</main></div>`)
      files.push({ file: `${page.path(lang)}/index.html`, html })
    }
  }

  const sitemap = '<?xml version="1.0" encoding="UTF-8"?>\n'
    + '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n'
    + pages.flatMap((page) => locales.map((lang) => '  <url>\n'
      + `    <loc>${esc(absolute(page.path(lang)))}</loc>\n`
      + page.alternates.map((a) => `    <xhtml:link rel="alternate" hreflang="${a.hreflang}" href="${esc(a.url)}"/>\n`).join('')
      + '  </url>\n')).join('')
    + '</urlset>\n'

  return { files, sitemap }
}

export function loadSiteData(root = ROOT) {
  const readJson = (path) => JSON.parse(readFileSync(join(root, path), 'utf8'))
  const config = readJson('src/data/config.json')
  const locales = config.locales.availableLocales
  return {
    tricks: readJson('src/data/tricks.json'),
    messages: Object.fromEntries(locales.map((lang) => [lang, readJson(`src/locales/${lang}.json`)])),
    locales,
    fallbackLocale: config.locales.fallbackLocale,
    categories: config.initialValues.categoryStore.categories,
    faqKeys: config.initialValues.faqStore,
  }
}

/** Vite plugin: after `vite build`, writes the pages and sitemap.xml into the output folder. */
export function prerender({ origin = process.env.SITE_ORIGIN ?? SITE_ORIGIN } = {}) {
  let outDir
  let base
  return {
    name: 'freestylepedia:prerender',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
      base = config.base
    },
    closeBundle: {
      sequential: true,
      order: 'post',
      handler(error) {
        // a failed build has no index.html to start from: let its own error show
        if (error) return
        if (!base.startsWith('/')) {
          this.warn(`no pages prerendered: base "${base}" is relative, the pages need an absolute one`)
          return
        }
        const template = readFileSync(join(outDir, 'index.html'), 'utf8')
        const { files, sitemap } = renderSite({ template, base, origin, ...loadSiteData() })
        for (const { file, html } of files) {
          const path = join(outDir, file)
          mkdirSync(dirname(path), { recursive: true })
          writeFileSync(path, html)
          // the same page as en/trick/Brush.html, for hosts that map /en/trick/Brush to a .html file
          // rather than to the folder's index.html (vite preview does)
          writeFileSync(path.replace(/[\\/]index\.html$/, '.html'), html)
        }
        writeFileSync(join(outDir, 'sitemap.xml'), sitemap)
        console.log(`prerender: ${files.length} pages and sitemap.xml written`)
      },
    },
  }
}
