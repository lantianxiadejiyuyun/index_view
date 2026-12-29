import { lookup } from 'node:dns/promises'
import { createServer } from 'node:http'
import { connect } from 'node:net'
import { once } from 'node:events'
import { chromium } from 'playwright-core'
import { isPublicSubscriptionAddress } from '../app/server/src/lib/subscription-fetch.ts'

export async function publicProxy() {
  const proxy = createServer((request, response) => response.writeHead(403).end())
  proxy.on('connect', async (request, client, head) => {
    client.on('error', () => client.destroy())
    client.setTimeout(60000, () => client.destroy())
    try {
      if (!/^[a-z0-9.-]+:443$/i.test(request.url)) return client.destroy()
      const addresses = await lookup(request.url.slice(0, -4), { all: true, family: 4 })
      if (client.destroyed || !addresses.length || addresses.some(item => !isPublicSubscriptionAddress(item.address))) {
        return client.destroy()
      }
      const upstream = connect(443, addresses[0].address)
      client.on('close', () => upstream.destroy())
      upstream.on('error', () => client.destroy())
      upstream.on('close', () => client.destroy())
      upstream.on('connect', () => {
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n')
        if (head.length) upstream.write(head)
        client.pipe(upstream).pipe(client)
      })
    } catch {
      client.destroy()
    }
  })
  proxy.listen(0, '127.0.0.1')
  await once(proxy, 'listening')
  return proxy
}

export async function launch(directory, proxy, mobile) {
  const context = await chromium.launchPersistentContext(directory, {
    executablePath: process.env.CHROMIUM_PATH,
    headless: true,
    chromiumSandbox: process.platform !== 'linux' || process.env.CHROMIUM_SANDBOX === 'true',
    acceptDownloads: false,
    locale: 'zh-CN',
    viewport: mobile ? { width: 390, height: 720 } : { width: 1280, height: 800 },
    proxy: { server: 'http://127.0.0.1:' + proxy.address().port, bypass: '<-loopback>' },
    args: ['--disable-quic', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp', '--disk-cache-size=33554432'],
    timeout: 15000,
  })
  context.setDefaultTimeout(10000)
  context.on('page', page => {
    if (context.pages().length > 4) void page.close().catch(() => {})
  })
  return context
}

const keys = new Set(['Enter', 'Tab', 'Backspace', 'Delete', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'Control+a', 'Shift+Tab'])

export async function render(context, website, actions) {
  let page = context.pages().at(-1) ?? await context.newPage()
  if (page.url() === 'about:blank' || page.url().startsWith('chrome-error:')) {
    await page.goto(website, { waitUntil: 'commit' })
  }
  for (const action of actions) {
    const { type, value, x, y } = action
    if (type === 'home') await page.goto(website, { waitUntil: 'commit' })
    else if (type === 'reload') await page.reload({ waitUntil: 'commit' })
    else if (type === 'back') {
      if (context.pages().length > 1) await page.close()
      else await page.goBack({ waitUntil: 'commit' })
    } else if (type === 'key' && keys.has(value)) await page.keyboard.press(value)
    else if (type === 'text' && typeof value === 'string' && value.length <= 4096) await page.keyboard.insertText(value)
    else if (Number.isFinite(x) && Number.isFinite(y) && x >= 0 && x <= 1 && y >= 0 && y <= 1) {
      const { width, height } = page.viewportSize()
      if (type === 'click') await page.mouse.click(x * width, y * height)
      if (type === 'wheel' && Number.isFinite(value)) {
        await page.mouse.move(x * width, y * height)
        await page.mouse.wheel(0, Math.max(-2000, Math.min(2000, value)))
      }
    }
    page = context.pages().at(-1) ?? page
  }
  const origin = URL.parse(page.url())?.origin
  if (!origin?.startsWith('https://')) throw new Error('HTTPS required')
  const frame = await page.screenshot({ type: 'jpeg', quality: 76 })
  return { frame, origin }
}
