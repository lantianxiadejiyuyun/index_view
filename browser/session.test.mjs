import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { publicProxy, launch, render } from './session.mjs'

test('cloud browser restores site storage only for the same profile', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dashboard-browser-'))
  const proxy = await publicProxy()
  const website = 'https://fixture.example/'
  try {
    for (const [profile, expected] of [['1-1', ''], ['1-2', ''], ['1-1', 'saved']]) {
      const context = await launch(join(root, profile), proxy, false)
      try {
        await context.route(website, route => route.fulfill({
          contentType: 'text/html', body: '<input style="width:400px;height:80px">',
        }))
        const { frame, origin } = await render(context, website, [
          { type: 'click', x: 0.05, y: 0.05 }, { type: 'text', value: '输入测试' },
        ])
        assert.equal(origin, 'https://fixture.example')
        assert.equal(frame[0], 255)
        const page = context.pages()[0]
        assert.equal(await page.locator('input').inputValue(), '输入测试')
        const state = await page.evaluate(async () => {
          const prior = [localStorage.fixture ?? '', document.cookie, (await indexedDB.databases()).map(item => item.name)]
          localStorage.fixture = 'saved'
          document.cookie = 'fixture=saved; Max-Age=600; Secure'
          await new Promise((resolve, reject) => {
            const request = indexedDB.open('fixture', 1)
            request.onsuccess = () => { request.result.close(); resolve() }
            request.onerror = reject
          })
          return prior
        })
        assert.deepEqual(state, [expected, expected ? 'fixture=saved' : '', expected ? ['fixture'] : []])
        await assert.rejects(page.goto('https://127.0.0.1/', { timeout: 3000 }))
      } finally {
        await context.close()
      }
    }
  } finally {
    proxy.close()
    await rm(root, { recursive: true, force: true, maxRetries: 3 })
  }
})
