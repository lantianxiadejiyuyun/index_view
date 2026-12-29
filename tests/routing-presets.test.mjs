import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { SERVER_ESM_BANNER } from '../scripts/server-bundle-options.mjs'

const workspace = mkdtempSync(path.join(tmpdir(), 'routing-presets-'))
const outfile = path.join(workspace, 'presets.mjs')
after(() => {
  assert.equal(path.dirname(path.resolve(workspace)), path.resolve(tmpdir()))
  assert.ok(path.basename(workspace).startsWith('routing-presets-'))
  rmSync(workspace, { recursive: true, force: true })
})
await build({
  stdin: { contents: `
    export * from './app/web/src/lib/routing-presets.ts';
    export { normalizeSubscriptionRules } from './app/server/src/lib/subscription-codec.ts';
  `, resolveDir: fileURLToPath(new URL('../', import.meta.url)) },
  outfile, bundle: true, platform: 'node', format: 'esm', target: 'node22', banner: { js: SERVER_ESM_BANNER },
})
const { servicePacks, dailyRules, domainSuffixRules, parsePresetDomains, mergeServicePack, mapPresetRules, normalizeSubscriptionRules } =
  await import(pathToFileURL(outfile).href)

test('all built-ins pass the same rule validator as exported profiles', () => {
  const domains = Object.values(servicePacks).flatMap(pack => pack.domains)
  const groups = [{ name: '香港 01', members: [] }]
  for (const rules of [dailyRules('香港 01'), [...domainSuffixRules(domains, '香港 01'), 'MATCH,DIRECT']]) {
    assert.deepEqual(normalizeSubscriptionRules({ rules, groups }).rules, rules)
  }
})

test('service packs preserve precedence, skip duplicates and resolve conflicts only on request', () => {
  const domains = ['github.com', 'githubassets.com', 'githubusercontent.com']
  const current = ['DOMAIN,local.test,DIRECT', 'DOMAIN-SUFFIX,GITHUB.COM,原组', 'GEOIP,CN,DIRECT',
    'DOMAIN-SUFFIX,githubassets.com,目标', 'MATCH,原组']
  const merge = mergeServicePack(current, domains, '目标', new Set())
  assert.deepEqual(merge.added, ['DOMAIN-SUFFIX,githubusercontent.com,目标'])
  assert.equal(merge.insertAt, 2)
  assert.equal(merge.duplicates, 1)
  assert.deepEqual(merge.conflicts, [{ domain: 'github.com', policies: ['原组'] }])
  assert.deepEqual(merge.rules, [...current.slice(0, 2), ...merge.added, ...current.slice(2)])
  const override = mergeServicePack(merge.rules, domains, '目标', new Set(['github.com']))
  assert.deepEqual(override.rules, merge.rules.map(row => row.replace('GITHUB.COM,原组', 'GITHUB.COM,目标')))
  assert.deepEqual(mergeServicePack(override.rules, domains, '目标', new Set()).rules, override.rules)
  assert.throws(() => mergeServicePack(current.slice(0, -1), domains, '目标', new Set()), /MATCH/)
  assert.throws(() => mergeServicePack(['MATCH,目标', ...current], domains, '目标', new Set()), /MATCH/)
})

test('personal mapping preserves options, order, duplicate rules and the default policy', () => {
  const input = ['IP-CIDR,10.0.0.0/8,constructor,no-resolve', 'DOMAIN,a.test,DIRECT', 'DOMAIN,a.test,DIRECT', 'MATCH,constructor']
  assert.throws(() => mapPresetRules(input, ['DIRECT', '日本'], new Map()), /constructor/)
  assert.deepEqual(mapPresetRules(input, ['DIRECT', '日本'], new Map([['constructor', '日本']])), [
    'IP-CIDR,10.0.0.0/8,日本,no-resolve', ...input.slice(1, -1), 'MATCH,日本',
  ])
})

test('custom domains support IDNs, pasted lists and case-insensitive duplicates', () => {
  assert.deepEqual(parsePresetDomains('GitHub.com，例子.测试\ngithub.com.'), ['github.com', new URL('http://例子.测试').hostname])
  for (const value of ['https://example.com', 'test.com/path', '192.168.0.1', '*.test', 'x..test', 'a:80', 'example.com#fragment']) {
    assert.throws(() => parsePresetDomains(value))
  }
})
