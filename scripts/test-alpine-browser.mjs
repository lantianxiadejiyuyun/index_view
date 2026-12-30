import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { access, mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const modulePath = process.env.PLAYWRIGHT_MODULE
const { chromium } = await import(modulePath ? pathToFileURL(path.resolve(modulePath)).href : 'playwright')
const bundle = path.join(root, 'app/server/dist/bundle.mjs')
await access(bundle)
await access(path.join(root, 'app/web/dist/assets/alpine/preview.webp'))

const host = '127.0.0.1'
const probe = createServer().listen(0, host)
await once(probe, 'listening')
const port = probe.address().port
await new Promise(resolve => probe.close(resolve))
const base = `http://${host}:${port}`
const data = await mkdtemp(path.join(tmpdir(), 'index-view-alpine-'))
const password = crypto.randomUUID()
const server = spawn(process.execPath, [bundle], {
  cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'],
  env: {
    ...process.env, HOST: host, PORT: String(port), DATA_DIR: data, NOTES_DIR: path.join(data, 'notes'),
    PUBLIC_VIEW: 'false', ADMIN_USERNAME: 'alpine-test', ADMIN_PASSWORD: password,
  },
})
const closed = once(server, 'close')
let browser
try {
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Test server did not start')), 15000)
    server.stdout.on('data', chunk => {
      if (chunk.toString().includes(base)) {
        clearTimeout(timeout)
        resolve()
      }
    })
    closed.then(() => { clearTimeout(timeout); reject(new Error('Test server exited')) })
  })
  browser = await chromium.launch({ channel: process.env.TEST_BROWSER_CHANNEL || 'chrome' })
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, colorScheme: 'light' })
  page.setDefaultTimeout(45000)
  const errors = []
  const heavy = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', request => {
    const { pathname } = new URL(request.url())
    if (/^\/assets\/(?:motion-|alpine\/(?!preview\.webp|portrait\.webp))/.test(pathname)) heavy.push(pathname)
  })
  const button = name => page.getByRole('button', { name, exact: true })
  const viewer = page.locator('.alpine-viewer[open]')
  const scene = page.locator('.alpine-scene')
  const settled = async () => {
    await page.locator('.alpine-scene:is([data-textures=ready],[data-textures=partial],[data-textures=limited])')
      .waitFor({ timeout: 120000 })
    return scene.getAttribute('data-textures')
  }
  const ready = async () => {
    await page.locator('.alpine-scene:is([data-status=ready],[data-status=fallback])').waitFor()
    assert.equal(await scene.getAttribute('data-status'), 'ready', 'Requires WebGL 2 and all bundled assets')
    assert.equal(await scene.locator('canvas').evaluate(canvas => canvas.getContext('webgl2')?.getError()), 0)
    assert.equal(await scene.evaluate(element => getComputedStyle(element).transform), 'none')
  }
  await page.goto(base + '/desktop')
  await page.fill('#login-user', 'alpine-test')
  await page.fill('#login-pass', password)
  await page.getByRole('button', { name: /^登\s*录$/ }).click()
  await page.locator('.free-desktop').waitFor()
  if (!page.url().endsWith('/desktop')) await page.goto(base + '/desktop')
  await page.locator('.desktop-top-actions').waitFor()
  assert.deepEqual(heavy, [])
  await button('观景').click()
  await viewer.waitFor()
  await button('退出观景').click()
  await scene.waitFor({ state: 'detached' })
  const highResolution = '**/assets/alpine/ultra/**'
  await page.route(highResolution, route => route.fulfill({ status: 503 }))
  await button('观景').click()
  await ready()
  const eligible = (await settled()) !== 'limited'
  if (eligible) assert.equal(await scene.getAttribute('data-textures'), 'partial')
  assert.equal(await scene.getAttribute('data-status'), 'ready', 'Base textures survive missing high resolution maps')
  await page.unroute(highResolution)
  assert.equal(await button('极致').getAttribute('aria-pressed'), 'true')
  assert.equal(await page.locator('.free-desktop').isVisible(), false)
  await button('光影').click()
  const fog = page.getByRole('slider', { name: '体积雾' })
  const shafts = page.getByRole('slider', { name: '丁达尔光束' })
  await fog.press('ArrowRight')
  assert.equal(await fog.inputValue(), '105')
  await page.keyboard.press('Escape')
  await fog.waitFor({ state: 'hidden' })
  assert.ok(await viewer.isVisible())
  await button('设为浅色主题壁纸').click()
  await button('设为浅色主题壁纸').waitFor({ state: 'detached' })
  await page.keyboard.press('Escape')
  await page.locator('.free-desktop').waitFor()
  heavy.length = 0
  await page.reload()
  await ready()
  assert.equal(await settled(), eligible ? 'ready' : 'limited')
  if (eligible) {
    for (const name of ['timber', 'ground', 'rock', 'fir', 'bark', 'sprig', 'meadow', 'fern', 'understory']) {
      for (const suffix of ['', '-surface']) {
        assert.ok(heavy.includes('/assets/alpine/ultra/' + name + suffix + '.webp'), 'Missing texture: ' + name + suffix)
      }
    }
  }
  assert.equal(await scene.locator('canvas').evaluate(canvas => canvas.getContext('webgl2').getError()), 0)
  await button('观景').click()
  const sample = () => page.screenshot({ clip: { x: 318, y: 136, width: 570, height: 251 } })
  await page.mouse.move(104, 115)
  await page.waitForTimeout(1150)
  const far = await sample()
  await page.mouse.move(1180, 740)
  await page.waitForTimeout(1150)
  assert.ok(!far.equals(await sample()), 'The cabin and mountains should move with the camera')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.waitForTimeout(200)
  const still = await sample()
  await page.mouse.move(280, 400)
  await page.waitForTimeout(200)
  assert.ok(still.equals(await sample()), 'Reduced motion disables passive tracking')
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(150)
  assert.ok(!still.equals(await sample()), 'Explicit keyboard controls remain available')
  await button('光影').click()
  assert.equal(await fog.inputValue(), '105', 'Fog setting survives page reload')
  const lit = await sample()
  await shafts.press('Home')
  await page.waitForTimeout(160)
  const diffused = await sample()
  assert.ok(!lit.equals(diffused), 'Sun shafts can be removed without switching off the fog')
  await fog.press('Home')
  await page.waitForTimeout(160)
  assert.ok(!diffused.equals(await sample()), 'Volume changes affect the scene while motion is reduced')
  assert.ok(await shafts.isDisabled())
  await button('重置').click()
  assert.equal(await fog.inputValue(), '100')
  assert.equal(await shafts.inputValue(), '100')
  await button('光影').click()
  await button('退出观景').click()
  await button('编辑桌面').click()
  await page.locator('.desktop-editing').waitFor()
  assert.equal(await button('观景').count(), 0)
  await button('完成布局').click()
  heavy.length = 0
  await page.goto(base + '/settings/appearance')
  const option = button('雪松湖畔 · 实时 3D 场景')
  await option.waitFor()
  assert.equal(await option.getAttribute('aria-pressed'), 'true')
  assert.deepEqual(heavy, [])
  await button('湖畔木屋').click()
  await page.locator('.landscape-photo').waitFor()
  await option.click()
  await page.getByRole('link', { name: /前往自由桌面观景/ }).waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(base + '/navigation')
  await ready()
  await button('更多').click()
  await button('观景').click()
  await viewer.waitFor()
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await button('轻量').click()
  await page.locator('.alpine-scene[data-status=loading]').waitFor()
  await ready()
  assert.equal(await scene.getAttribute('data-textures'), 'base')
  assert.equal(await button('轻量').getAttribute('aria-pressed'), 'true')
  await page.keyboard.press('Escape')
  await page.locator('.free-home').waitFor()
  heavy.length = 0
  await page.reload()
  await ready()
  assert.equal(await scene.getAttribute('data-textures'), 'base')
  assert.ok(!heavy.some(name => name.includes('/ultra/')), 'Light mode must not request HD scans')
  assert.deepEqual(errors, [])
  console.log('PASS: 3D preview, camera, reduced motion, fog and shafts, editing, photos, mobile, quality and texture recovery')
} finally {
  await browser?.close()
  server.kill()
  await closed
  if (path.dirname(data) === tmpdir()) await rm(data, { recursive: true, force: true })
}
