import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
// @ts-expect-error plain ES module without types
import { renderSite, loadSiteData } from '../../scripts/prerender.mjs'

const template = `<!DOCTYPE html>
<html lang="en">
  <head>
    <!-- page-meta: replaced -->
    <title>Freestylepedia</title>
    <meta name="description" content="generic">
    <!-- /page-meta -->
    <script type="module" crossorigin src="/assets/index.js"></script>
  </head>
  <body>
    <div id="app"></div>
  </body>
</html>`

const messages = {
  en: JSON.parse(readFileSync(join(__dirname, '../../src/locales/en.json'), 'utf8')),
  jp: JSON.parse(readFileSync(join(__dirname, '../../src/locales/jp.json'), 'utf8')),
}

const trick = (id: number, title: string[], extra: Record<string, unknown> = {}) => ({
  trickID: `trick${String(id).padStart(4, '0')}`,
  title,
  difficulty: 2,
  category: 'Footwork',
  releaseDate: '2020-01-01',
  videoID: [`vid${id}`],
  requirements: [],
  connections: [],
  ...extra,
})

const tricks = [
  trick(1, ['Forward Donut', 'Forward Fulcrum', 'de{Vorwärts Kreisel}']),
  trick(2, ['Split-Stop (Heel-Toe)'], { requirements: ['trick0001', ''], connections: ['trick0001', 'trick0003'] }),
  trick(3, ['Secret Trick'], { releaseDate: '2099-01-01' }),
]

const site = (extra = {}) => renderSite({
  template, tricks, messages, locales: ['en', 'jp'], fallbackLocale: 'en',
  categories: ['footwork'], faqKeys: ['usage'], now: new Date('2026-06-01'), ...extra,
})
const page = (files: { file: string, html: string }[], file: string) => files.find(f => f.file === file)?.html ?? ''

describe('prerendered pages', () => {
  it('writes every route in every language, released tricks only', () => {
    const { files } = site()
    expect(files.map((f: { file: string }) => f.file).sort()).toEqual([
      'en/AboutUs/index.html', 'en/CategoryTree/index.html', 'en/Help/index.html', 'en/TrickTree/index.html',
      'en/index.html', 'en/trick/Forward+Donut/index.html', 'en/trick/Split-Stop+(Heel-Toe)/index.html',
      'jp/AboutUs/index.html', 'jp/CategoryTree/index.html', 'jp/Help/index.html', 'jp/TrickTree/index.html',
      'jp/index.html', 'jp/trick/Forward+Donut/index.html', 'jp/trick/Split-Stop+(Heel-Toe)/index.html',
    ])
    expect(files.some((f: { html: string }) => f.html.includes('Secret Trick'))).toBe(false)
  })

  it('gives a trick page its own head: title, description, canonical, languages, link preview', () => {
    const html = page(site().files, 'en/trick/Forward+Donut/index.html')
    expect(html).toContain('<title>Forward Donut · Freestylepedia</title>')
    expect(html).not.toContain('generic')
    expect(html).toContain('<meta name="description" content="Forward Donut (Footwork, level 2): learn this ice freestyle skating trick with a video tutorial, and see what to learn first and which tricks are related. Also known as Forward Fulcrum.">')
    expect(html).toContain('<link rel="canonical" href="https://freestylepedia.org/en/trick/Forward+Donut">')
    expect(html).toContain('<link rel="alternate" hreflang="ja" href="https://freestylepedia.org/jp/trick/Forward+Donut">')
    expect(html).toContain('<link rel="alternate" hreflang="x-default" href="https://freestylepedia.org/en/trick/Forward+Donut">')
    expect(html).toContain('<meta property="og:title" content="Forward Donut">')
    expect(html).toContain('<meta property="og:image" content="https://i.ytimg.com/vi/vid1/hqdefault.jpg">')
    expect(html).toContain('<script type="module" crossorigin src="/assets/index.js"></script>')
  })

  it('marks the page language, Japanese as "ja"', () => {
    const { files } = site()
    expect(page(files, 'en/index.html')).toContain('<html lang="en"')
    expect(page(files, 'jp/index.html')).toContain('<html lang="ja"')
    expect(page(files, 'jp/trick/Forward+Donut/index.html')).toContain('Forward Donut（フットワーク・レベル2）')
  })

  it('puts the trick content and its links inside #app', () => {
    const html = page(site().files, 'en/trick/Split-Stop+(Heel-Toe)/index.html')
    expect(html).toContain('<div id="app"><main class="prerendered">')
    expect(html).toContain('<h1>Split-Stop (Heel-Toe)</h1>')
    expect(html).toContain('<h2>Learn first</h2><ul><li><a href="/en/trick/Forward+Donut">Forward Donut</a></li></ul>')
    // a requirement is not repeated as related, and unreleased or empty ids are left out
    expect(html).not.toContain('<h2>Related tricks</h2>')
    expect(html).toContain('<a href="https://www.youtube.com/watch?v=vid2">')
    expect(html).toContain('<script type="application/ld+json">{"@context":"https://schema.org","@type":"VideoObject"')
  })

  it('lists every trick on the home page', () => {
    const html = page(site().files, 'en/index.html')
    expect(html).toContain('<h2>Footwork</h2>')
    expect(html).toContain('<a href="/en/trick/Forward+Donut">Forward Donut</a> · Level 2')
    expect(html).toContain('<a href="/en/trick/Split-Stop+(Heel-Toe)">Split-Stop (Heel-Toe)</a>')
  })

  it('escapes names in markup', () => {
    const { files } = site({ tricks: [trick(9, ['Tom & "Jerry" <Spin>'])] })
    const html = page(files, 'en/trick/Tom+&+"Jerry"+<Spin>/index.html')
    expect(html).toContain('<h1>Tom &amp; &quot;Jerry&quot; &lt;Spin&gt;</h1>')
    expect(html).toContain('href="https://freestylepedia.org/en/trick/Tom+&amp;+%22Jerry%22+%3CSpin%3E"')
  })

  it('keeps the folder the site is served from', () => {
    const { files, sitemap } = site({ base: '/sub/' })
    const html = page(files, 'en/trick/Split-Stop+(Heel-Toe)/index.html')
    expect(html).toContain('<a href="/sub/en/trick/Forward+Donut">')
    expect(html).toContain('<link rel="canonical" href="https://freestylepedia.org/sub/en/trick/Split-Stop+(Heel-Toe)">')
    expect(sitemap).toContain('<loc>https://freestylepedia.org/sub/en</loc>')
  })

  it('writes a sitemap with every page and its languages', () => {
    const { files, sitemap } = site()
    expect(sitemap.match(/<url>/g)).toHaveLength(files.length)
    expect(sitemap).toContain('<loc>https://freestylepedia.org/jp/trick/Forward+Donut</loc>')
    expect(sitemap).toContain('<xhtml:link rel="alternate" hreflang="ja" href="https://freestylepedia.org/jp/trick/Forward+Donut"/>')
    expect(sitemap).not.toContain('Secret')
  })

  it('refuses a template without the page-meta block', () => {
    expect(() => site({ template: template.replace(/<!-- page-meta[\s\S]*?\/page-meta -->/, '') })).toThrow(/page-meta/)
  })
})

describe('prerendered site from the real data', () => {
  const { files, sitemap } = renderSite({ template, ...loadSiteData() })
  const written = new Set(files.map((f: { file: string }) => '/' + f.file.replace(/\/index\.html$/, '')))

  it('links only to pages that exist', () => {
    for (const { file, html } of files) {
      for (const [, href] of html.matchAll(/<a href="(\/[^"]*)"/g)) {
        expect(written.has(decodeURI(href.replace(/&amp;/g, '&'))), `${file} links to ${href}`).toBe(true)
      }
    }
  })

  it('lists the same pages in the sitemap', () => {
    for (const path of written) expect(sitemap).toContain(`<loc>https://freestylepedia.org${encodeURI(path)}</loc>`)
  })
})
