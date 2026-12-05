/* Serve a production build with deterministic public API responses and measure it in Chrome. */
import { createServer } from 'node:http'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { extname, join, resolve, sep } from 'node:path'

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.CMID_PLAYWRIGHT_MODULE || 'playwright')
const build = resolve(process.argv[2])
const proxy = process.env.CMID_BENCH_PROXY
const slow = process.env.CMID_BENCH_FAST !== '1'
const theme = process.env.CMID_BENCH_THEME
const screenshots = process.env.CMID_BENCH_SCREENSHOTS
const repeats = Number(process.env.CMID_BENCH_RUNS || 1)
const routes = (process.env.CMID_BENCH_ROUTES || '/,/products,/du-an,/ve-cmid,/tin-tuc-su-kien,/lien-he,/he-thong-showroom,/giai-phap,/dich-vu,/dang-nhap').split(',')
const devices = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, colorScheme: 'light' },
  mobile: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: 'dark' },
}
const types = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff',
}
const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname
  if (path.startsWith('/api/')) {
    const data = path === '/api/site-settings'
      ? { maintenanceMode: false, businessName: 'CMID', email: 'sales@cmid.vn', phone: '000', address: 'CMID' }
      : []
    if (path === '/api/site-settings') await new Promise((done) => setTimeout(done, 250))
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify(data))
    return
  }
  const file = resolve(build, extname(path) ? '.' + path : 'index.html')
  try {
    if (!file.startsWith(build + sep)) throw new Error('path outside build')
    const { size } = await stat(file)
    res.writeHead(200, {
      'Content-Type': types[extname(file)] || 'application/octet-stream',
      'Content-Length': size,
      'Cache-Control': /^\/(assets|images\/hero\/v1)\//.test(path)
        ? 'public, max-age=31536000, immutable' : 'no-cache',
    })
    createReadStream(file).pipe(res)
  } catch {
    res.writeHead(404).end()
  }
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const origin = `http://127.0.0.1:${server.address().port}`

const banner = '.trang-chu__hero, .catalog-hero, .tin-tuc__hero, .khung-dau-trang, .auth-page'
const bannerImage = '.banner-image__photo, .khung-dau-trang__anh img'
let browser
try {
  browser = await chromium.launch({
    executablePath: process.env.CMID_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    ...(proxy ? { proxy: { server: proxy }, args: ['--proxy-bypass-list=<-loopback>'] } : {}),
  })
  for (const [device, options] of Object.entries(devices)) {
    for (const path of routes) {
      for (let run = 1; run <= repeats; run++) {
        const context = await browser.newContext(theme ? { ...options, colorScheme: theme } : options)
        try {
          const page = await context.newPage()
          await page.addInitScript(({ selector, imageSelector }) => {
            localStorage.setItem('cmid-language', 'vi')
            const result = window.bannerMetrics = { fcp: null, lcp: null, cls: 0, heroPaint: null }
            let sessionStart = -Infinity
            let lastShift = -Infinity
            let sessionShift = 0
            for (const type of ['paint', 'largest-contentful-paint', 'layout-shift', 'element']) {
              new PerformanceObserver((list) => {
                for (const entry of list.getEntries()) {
                  if (entry.name === 'first-contentful-paint') result.fcp = entry.startTime
                  if (type === 'largest-contentful-paint') result.lcp = entry.startTime
                  if (type === 'layout-shift' && !entry.hadRecentInput) {
                    if (entry.startTime - lastShift > 1000 || entry.startTime - sessionStart > 5000) {
                      sessionStart = entry.startTime
                      sessionShift = 0
                    }
                    lastShift = entry.startTime
                    sessionShift += entry.value
                    result.cls = Math.max(result.cls, sessionShift)
                  }
                  if (entry.identifier === 'cmid-benchmark-hero' && entry.url?.startsWith(location.origin)) {
                    result.heroPaint = entry.renderTime || null
                  }
                }
              }).observe({ type, buffered: true })
            }
            const markBanner = () => {
              const node = document.querySelector(selector)
              if (!node) return
              const target = node.querySelector(imageSelector) || node
              target.setAttribute('elementtiming', 'cmid-benchmark-hero')
              observer.disconnect()
            }
            const observer = new MutationObserver(markBanner)
            observer.observe(document, { childList: true, subtree: true })
          }, { selector: banner, imageSelector: bannerImage })
          if (slow) {
            const cdp = await context.newCDPSession(page)
            await cdp.send('Network.enable')
            await cdp.send('Network.emulateNetworkConditions', {
              offline: false, latency: 150, downloadThroughput: 1_600_000 / 8, uploadThroughput: 750_000 / 8,
            })
          }
          for (const cache of ['cold', 'warm']) {
            await page.goto(origin + path, { waitUntil: 'load', timeout: 45000 })
            await page.locator(banner).first().waitFor({ timeout: 20000 })
            await page.waitForFunction(({ selector, imageSelector }) => {
              const node = document.querySelector(selector)
              const image = node.querySelector(imageSelector)
              const url = image?.currentSrc || getComputedStyle(node).backgroundImage.match(/url\("([^"]+)"\)/)?.[1]
              return url && (!image || image.naturalWidth > 0) &&
                performance.getEntriesByName(url).length > 0 && window.bannerMetrics.fcp !== null
            }, { selector: banner, imageSelector: bannerImage }, { timeout: 30000 })
            await page.waitForTimeout(750)
            const result = await page.evaluate(({ selector, imageSelector }) => {
              const node = document.querySelector(selector)
              const hero = node.querySelector(imageSelector)?.currentSrc || getComputedStyle(node).backgroundImage.match(/url\("([^"]+)"\)/)?.[1]
              const resources = performance.getEntriesByType('resource')
              const timings = resources.filter((entry) => entry.name === hero)
              const first = timings[0]
              const navigation = performance.getEntriesByType('navigation')[0]
              return {
                ...window.bannerMetrics,
                hero: new URL(hero).pathname,
                discovery: first.startTime,
                requestStart: first.requestStart || null,
                download: first.responseEnd - first.startTime,
                responseEnd: first.responseEnd,
                heroBytes: first.encodedBodySize,
                heroTransferred: first.transferSize,
                heroEntries: timings.length,
                preloads: [...document.querySelectorAll('link[rel="preload"][as="image"]')].length,
                apiStart: resources.find((entry) => entry.name.endsWith('/api/site-settings'))?.startTime ?? null,
                bannerBox: [node.offsetWidth, node.offsetHeight],
                crop: node.querySelector(imageSelector)
                  ? getComputedStyle(node.querySelector(imageSelector)).objectPosition
                  : getComputedStyle(node).backgroundPosition,
                modelFiles: resources.filter((entry) => /\.(?:glb|gltf)(?:[?#]|$)/i.test(entry.name)).length,
                transfer: navigation.transferSize + resources.reduce((sum, entry) => sum + entry.transferSize, 0),
                resources: resources.length + 1,
                network: [navigation, ...resources].filter((entry) => entry.transferSize > 0).length,
              }
            }, { selector: banner, imageSelector: bannerImage })
            if (screenshots && cache === 'cold') {
              const welcomeClose = page.locator('.language-welcome__close')
              if (await welcomeClose.isVisible()) await welcomeClose.click()
              const label = path.slice(1).replaceAll('/', '-') || 'home'
              await page.screenshot({ path: join(screenshots, `${device}-${theme || options.colorScheme}-${label}.png`) })
              await page.evaluate(() => sessionStorage.removeItem('cmid-language-welcome-complete'))
            }
            console.log(JSON.stringify({ path, device, theme: theme || options.colorScheme, cache, proxy: !!proxy, slow, run, ...result }))
          }
        } finally {
          await context.close()
        }
      }
    }
  }
} finally {
  await browser?.close()
  server.close()
}
