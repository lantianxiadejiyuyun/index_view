import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { after, before, test } from 'node:test'
import { createRequire } from 'node:module'
import { build } from 'esbuild'
import { SERVER_ESM_BANNER } from '../scripts/server-bundle-options.mjs'

const tempRoot = path.resolve(tmpdir())
const workspace = mkdtempSync(path.join(tempRoot, 'hd-subscription-codec-'))
let codec
before(async () => {
  const outfile = path.join(workspace, 'codec.mjs')
  await build({ entryPoints: [fileURLToPath(new URL('../app/server/src/lib/subscription-codec.ts', import.meta.url))], outfile, bundle: true, format: 'esm', platform: 'node', target: 'node22', banner: { js: SERVER_ESM_BANNER } })
  codec = await import(pathToFileURL(outfile).href)
})
after(() => {
  assert.equal(path.dirname(workspace), tempRoot)
  assert.ok(path.basename(workspace).startsWith('hd-subscription-codec-'))
  rmSync(workspace, { recursive: true, force: true })
})
const ss = (name = '节点', extra = {}) => ({ name, type: 'ss', server: 'proxy.example', port: 443, cipher: 'aes-128-gcm', password: 'test-only:密钥/@', udp: true, ...extra })
const uuid = '7d563f46-cc33-4818-ad12-cc20d7e3bb13'
const rules = (input = {}) => codec.normalizeSubscriptionRules(input)
const output = (proxies, format = 'clash', settings = {}) => codec.buildSubscriptionOutput([{ id: 1, name: '来源 A', proxies }], rules(settings), format)
const getProxies = result => codec.parseSubscription(result.content).proxies
const yaml = createRequire(new URL('../app/server/package.json', import.meta.url))('yaml')

test('reads and re-saves policies persisted by the previous production editor', () => {
  const base = { type: 'select', direct: false, include: [], exclude: [], groups: [], node_refs: [], url: null, interval: null, tolerance: null }
  const old = { groups: [
    { ...base, name: '地区', type: 'url-test', include: ['HK'], url: 'https://example.test/ping', interval: 120, tolerance: 0 },
    { ...base, name: '线路', direct: true, groups: ['地区'], node_refs: [{ source_id: 7, name: 'JP' }] },
  ], rules: ['MATCH,线路'] }
  const normalized = rules(old)
  assert.deepEqual(rules(JSON.parse(JSON.stringify(normalized))), normalized)
  const result = codec.buildSubscriptionOutput([{ id: 7, name: '来源', proxies: [ss('HK'), ss('JP', { port: 444 })] }], normalized, 'clash')
  const groups = yaml.parse(result.content)['proxy-groups']
  assert.deepEqual(groups.find(g => g.name === '地区'), { name: '地区', type: 'url-test', proxies: ['HK'], url: 'https://example.test/ping', interval: 120, tolerance: 0 })
  assert.deepEqual(groups.find(g => g.name === '线路').proxies, ['JP', '地区', 'DIRECT'])
})

test('pins one manual usage group and preserves only known fields for each selected source', () => {
  const first = { id: 1, name: '机场', proxies: [ss('节点')], usage: { upload: 512, download: 512, total: 2048, expires_at: Date.UTC(2026, 11, 31, 16) } }
  const partial = { id: 2, name: '机场', proxies: [ss('重复')], usage: { upload: null, download: 512, total: 4096, expires_at: null } }
  const unlimited = { id: 3, name: '长期', proxies: [], usage: { upload: null, download: null, total: 0, expires_at: 0 } }
  const absent = { id: 4, name: '无信息', proxies: [], usage: { upload: 1, download: 2, total: null, expires_at: null } }
  const inputs = [first, partial, unlimited, absent]
  const settings = rules({ groups: [{ name: '地区', members: ['DIRECT'] }] })
  const out = codec.buildSubscriptionOutput(inputs, settings, 'clash')
  const parsed = yaml.parse(out.content)
  const [usage, main, region, ...labels] = parsed['proxy-groups']
  const members = [
    '[机场 #1] 套餐到期时间 · 2027-01-01 00:00:00 (UTC+8)', '[机场 #1] 套餐剩余流量 · 1 KiB', '[机场 #1] 套餐总计流量 · 2 KiB',
    '[机场 #2] 套餐总计流量 · 4 KiB',
    '[长期] 套餐到期时间 · 长期有效', '[长期] 套餐剩余流量 · 不限流量', '[长期] 套餐总计流量 · 不限流量',
  ]
  assert.deepEqual(usage, { name: '套餐流量', type: 'select', proxies: members })
  assert.deepEqual(labels, members.map(name => ({ name, type: 'select', proxies: ['PROXY'], hidden: true })))
  assert.deepEqual(main.proxies, ['节点', 'DIRECT', '地区'])
  assert.equal(region.name, '地区')
  assert.equal(out.proxy_count, 1)
  assert.equal(parsed.proxies.length, 1)
  assert.deepEqual(parsed.rules, ['MATCH,PROXY'])
  for (const format of ['links', 'base64']) {
    assert.equal(codec.buildSubscriptionOutput(inputs, settings, format).content, codec.buildSubscriptionOutput([{ ...first, usage: null }], settings, format).content)
  }
  const missing = yaml.parse(codec.buildSubscriptionOutput([{ ...absent, proxies: first.proxies }], settings, 'clash').content)
  assert.deepEqual(missing['proxy-groups'].map(group => group.name), ['PROXY', '地区'])
})

test('plan labels handle exhausted quotas, invalid dates and existing group or node names', () => {
  const name = '[A] 套餐剩余流量 · 0 B'
  const input = { id: 1, name: 'A', proxies: [ss(name)], usage: { upload: 20, download: 10, total: 15, expires_at: Number.MAX_SAFE_INTEGER } }
  const settings = rules({ groups: [{ name: '套餐流量', members: ['DIRECT'] }], rules: ['MATCH,套餐流量'] })
  const config = yaml.parse(codec.buildSubscriptionOutput([input], settings, 'clash').content)
  const [info, main, custom] = config['proxy-groups']
  assert.equal(info.name, '套餐流量 (2)')
  assert.deepEqual(info.proxies, [`${name} (2)`, '[A] 套餐总计流量 · 15 B'])
  assert.deepEqual(main.proxies, [name, 'DIRECT', '套餐流量'])
  assert.equal(custom.name, '套餐流量')
  assert.deepEqual(config.rules, ['MATCH,套餐流量'])
})

test('manual group membership survives source reordering, renaming, deduplication and missing cache entries', () => {
  const first = { id: 10, name: 'A', proxies: [ss('东京'), ss('同名', { port: 81 }), ss('同名', { port: 82 })] }
  const second = { id: 20, name: 'B', proxies: [ss('重复节点')] }
  const nodes = codec.subscriptionGroupNodes([first, second], rules())
  assert.equal(nodes.length, 3)
  assert.deepEqual(nodes[0].origins, [
    { source_id: 10, source_name: 'A', name: '东京' }, { source_id: 20, source_name: 'B', name: '重复节点' },
  ])
  const settings = rules({
    prepend_source: true, groups: [
      { name: '东京', members: [nodes[0].id, nodes[2].id, 'DIRECT'] },
      { name: 'AI 服务', members: [nodes[0].id, nodes[0].aliases[0]] },
    ],
    rules: ['DOMAIN,example.com,AI 服务', 'MATCH,东京'],
  })
  const reordered = [second, { ...first, proxies: [...first.proxies].reverse() }]
  const render = (inputs, options = settings) => yaml.parse(codec.buildSubscriptionOutput(inputs, options, 'clash').content)
  const config = render(reordered)
  assert.deepEqual(config['proxy-groups'].slice(1), [
    { name: '东京', type: 'select', proxies: ['[B] 重复节点', '[A] 同名', 'DIRECT'] },
    { name: 'AI 服务', type: 'select', proxies: ['[B] 重复节点'] },
  ])
  assert.equal(config.proxies.find(node => node.name === '[A] 同名').port, 82)
  assert.deepEqual(config.rules, settings.rules)
  assert.ok(config['proxy-groups'][0].proxies.includes('AI 服务'))
  const collision = render([first], { ...settings, prepend_source: false })
  assert.equal(collision['proxy-groups'][1].proxies[0], '东京 (2)')
  const missing = render([{ ...first, proxies: [ss('其他')] }])
  assert.deepEqual(missing['proxy-groups'][1].proxies, ['DIRECT'])
  assert.deepEqual(missing['proxy-groups'][2].proxies, ['REJECT'])
  for (const name of ['PROXY', 'DIRECT', 'GLOBAL', 'x,y', '']) assert.throws(() => rules({ groups: [{ name, members: [] }] }))
  assert.throws(() => rules({ groups: [{ name: '重复', members: [] }, { name: '重复', members: [] }] }))
  assert.throws(() => rules({ groups: [{ name: '无效引用', members: ['not-a-node'] }] }))
})

test('extracts Clash/proxy-provider YAML without losing nested or future proxy parameters', () => {
  const original = ss('nested', { 'plugin-opts': { mode: 'websocket', headers: { Host: 'tls.example' }, unknown: [true, 4, null] }, 'future-extension': { key: '值' } })
  const parsed = codec.parseSubscription(JSON.stringify({ proxies: [original], dns: { enable: true }, rules: ['MATCH,DIRECT'] }))
  assert.deepEqual(parsed.proxies, [original])
  assert.equal(parsed.warnings.length, 1)
  assert.deepEqual(getProxies(output(parsed.proxies)), [original])
})

test('rejects aliases, YAML merge keys, explicit tags, duplicate keys and invalid scalar data without exposing secrets', () => {
  const bad = [
    'a: &x [1, 2]\nproxies: *x',
    'proxies:\n- <<: {name: secret}\n  type: ss',
    'proxies: !!js/function secret-function',
    'proxies: !!seq []',
    'proxies: []\nproxies: SECRET_PASSWORD',
    'proxies: [{name: x, type: ss, server: p.example, port: 80, password: .inf}]',
    '{"proxies":[], "__proto__":{"polluted":true}}',
  ]
  for (const value of bad) assert.throws(() => codec.parseSubscription(value), error => !error.message.includes('SECRET_PASSWORD') && !error.message.includes('secret-function'))
  assert.equal({}.polluted, undefined)
})

test('bounds bytes, depth, number of nodes and warning volume', () => {
  assert.throws(() => codec.parseSubscription('x'.repeat(2 * 1024 * 1024 + 1)), /2 MiB/)
  assert.throws(() => codec.parseSubscription('proxies: ' + '['.repeat(200) + ']'.repeat(200)), /结构|嵌套/)
  assert.throws(() => codec.parseSubscription(JSON.stringify({ proxies: Array.from({ length: 5001 }, () => ss()) })), /5000/)
  const parsed = codec.parseSubscription(['ss://' + Buffer.from('aes-128-gcm:p').toString('base64url') + '@p.example:443', ...Array.from({ length: 150 }, () => 'unknown://secret@p.example:443')].join('\n'))
  assert.equal(parsed.proxies.length, 1)
  assert.equal(parsed.warnings.length, 101)
  assert.ok(parsed.warnings.every(message => !message.includes('secret')))
})

test('rejects incomplete common-protocol YAML nodes and invalid field types', () => {
  const invalid = [
    { name: 'ss', type: 'ss', server: 'p.example', port: 443, password: 'SECRET' },
    { name: 'ss', type: 'ss', server: 'p.example', port: 443, cipher: 'aes-128-gcm' },
    { name: 'vless', type: 'vless', server: 'p.example', port: 443 },
    { name: 'vmess', type: 'vmess', server: 'p.example', port: 443, uuid, cipher: 'auto' },
    { name: 'trojan', type: 'trojan', server: 'p.example', port: 443 },
    { name: 'hy2', type: 'hysteria2', server: 'p.example', port: 443, password: 123 },
    { name: 'tuic', type: 'tuic', server: 'p.example', port: 443, uuid },
    ss('bad-bool', { udp: 'true' }), ss('bad-opts', { 'plugin-opts': 'SECRET' }),
  ]
  const result = codec.parseSubscription(JSON.stringify({ proxies: [ss('valid'), ...invalid] }))
  assert.equal(result.proxies.length, 1)
  assert.equal(result.warnings.length, invalid.length)
  assert.ok(result.warnings.every(message => !message.includes('SECRET')))
})

test('parses SIP002, SS2022 plaintext credentials and legacy whole-link base64, including IPv6', () => {
  const credential = 'aes-256-gcm:pass:@/中文'
  const legacy = `ss://${Buffer.from(credential + '@[2001:db8::1]:8388').toString('base64')}#Legacy`
  const modern = `ss://${Buffer.from(credential).toString('base64url')}@[2001:db8::1]:8388#%E8%8A%82%E7%82%B9`
  const next = 'ss://2022-blake3-aes-128-gcm:base64%2B%2F%3D@proxy.example:443#Next'
  const parsed = codec.parseSubscription([legacy, modern, next].join('\n')).proxies
  assert.equal(parsed[0].server, '2001:db8::1')
  assert.equal(parsed[0].password, 'pass:@/中文')
  assert.equal(parsed[1].name, '节点')
  assert.equal(parsed[2].password, 'base64+/=')
  const encoded = output(parsed, 'links', { deduplicate: false })
  assert.match(encoded.content, /ss:\/\/2022-blake3-aes-128-gcm:/)
  assert.deepEqual(getProxies(encoded), parsed)
})

test('parses raw and base64 URI subscriptions with Unicode names and retains usage zeros', () => {
  const raw = output([ss('日本 / 香港')], 'links').content
  assert.deepEqual(codec.parseSubscription(Buffer.from(raw).toString('base64')).proxies, codec.parseSubscription(raw).proxies)
  const usage = codec.parseSubscriptionUsage('upload=0; download=123; total=0; expire=0')
  assert.deepEqual(usage, { upload: 0, download: 123, total: 0, expires_at: 0 })
  assert.deepEqual(codec.parseSubscriptionUsage('download=10; expire=1700000000'), { upload: null, download: 10, total: null, expires_at: 1700000000000 })
  assert.equal(codec.parseSubscriptionUsage(null), null)
  assert.equal(codec.parseSubscriptionUsage('junk; total=Infinity; expire=-1'), null)
  assert.deepEqual(codec.parseSubscriptionUsage('upload=1; upload=2; total=50; expire=999999999999999999'), { upload: null, download: null, total: 50, expires_at: null })
})

test('VMess JSON preserves AEAD, TLS, WebSocket and gRPC parameters through roundtrip', () => {
  for (const extra of [
    { network: 'ws', 'ws-opts': { path: '/socket?ed=2048', headers: { Host: 'cdn.example' } } },
    { network: 'grpc', 'grpc-opts': { 'grpc-service-name': 'my/service' } },
    {},
  ]) {
    const node = { name: 'VMess 中文', type: 'vmess', server: 'proxy.example', port: 443, uuid, alterId: 0, cipher: 'auto', tls: true, servername: 'tls.example', alpn: ['h2', 'http/1.1'], 'client-fingerprint': 'chrome', 'skip-cert-verify': false, udp: true, ...extra }
    assert.deepEqual(getProxies(output([node], 'links')), [node])
  }
  const aead = codec.parseSubscription(`vmess://${uuid}@proxy.example:80?encryption=none&security=none#Standard`).proxies[0]
  assert.equal(aead.cipher, 'none')
  assert.equal(aead.alterId, 0)
})

test('VLESS REALITY and Trojan share links preserve security and transport fields', () => {
  const nodes = [
    { name: 'Reality', type: 'vless', server: 'proxy.example', port: 443, uuid, flow: 'xtls-rprx-vision', tls: true, servername: 'tls.example', 'client-fingerprint': 'chrome', 'reality-opts': { 'public-key': 'public-key-test', 'short-id': 'abcd' }, udp: true },
    { name: 'Trojan', type: 'trojan', server: 'proxy.example', port: 443, password: 'with:@中文', sni: 'tls.example', alpn: ['h2'], 'skip-cert-verify': false, network: 'ws', 'ws-opts': { path: '/ws', headers: { Host: 'cdn.example' } }, udp: true },
  ]
  assert.deepEqual(getProxies(output(nodes, 'links')), nodes)
})

test('Hysteria2 auth, obfuscation and certificate pinning roundtrip, with default port and hy2 alias', () => {
  const parsed = codec.parseSubscription('hy2://user%3Ap%2541ss@proxy.example/?obfs=salamander&obfs-password=ob%2541fs&sni=tls.example&insecure=0&pinSHA256=AB%3ACD#Hysteria').proxies[0]
  assert.equal(parsed.type, 'hysteria2')
  assert.equal(parsed.port, 443)
  assert.equal(parsed.password, 'user:p%41ss')
  assert.equal(parsed['obfs-password'], 'ob%41fs')
  assert.equal(parsed.fingerprint, 'AB:CD')
  assert.deepEqual(getProxies(output([parsed], 'links')), [parsed])
  assert.equal(codec.parseSubscription('hy2://user:@proxy.example:443').proxies[0].password, 'user:')
  assert.equal(codec.parseSubscription('hy2://@proxy.example:443').proxies[0].password, '')
  assert.equal(codec.parseSubscription('hy2://pass@中文.example:443').proxies[0].server, '中文.example')
})

test('TUIC v5 password, ALPN and congestion controller roundtrip', () => {
  const original = { name: 'TUIC', type: 'tuic', server: '2001:db8::4', port: 8443, uuid, password: 'pass:密%码', sni: 'tls.example', alpn: ['h3'], 'skip-cert-verify': false, 'congestion-controller': 'bbr' }
  assert.deepEqual(getProxies(output([original], 'links')), [original])
  const wholeAuth = encodeURIComponent(uuid + ':pass:word')
  assert.equal(codec.parseSubscription(`tuic://${wholeAuth}@proxy.example:443`).proxies[0].password, 'pass:word')
})

test('UDP remains enabled when SS, VMess, VLESS and Trojan move from YAML through share URIs back to YAML', () => {
  const originals = [
    ss('SS UDP'),
    { name: 'VMess UDP', type: 'vmess', server: 'p.example', port: 443, uuid, cipher: 'auto', alterId: 0, udp: true },
    { name: 'VLESS UDP', type: 'vless', server: 'p.example', port: 443, uuid, tls: true, udp: true },
    { name: 'Trojan UDP', type: 'trojan', server: 'p.example', port: 443, password: 'test-password', udp: true },
  ]
  const importedYaml = codec.parseSubscription(JSON.stringify({ proxies: originals }))
  const exportedLinks = output(importedYaml.proxies, 'links')
  assert.deepEqual(exportedLinks.warnings, [])
  const importedLinks = codec.parseSubscription(exportedLinks.content)
  assert.deepEqual(importedLinks.proxies, originals)
  const finalYaml = getProxies(output(importedLinks.proxies))
  assert.deepEqual(finalYaml, originals)
  assert.ok(finalYaml.every(node => node.udp === true))
})

test('YAML UDP defaults are preserved in YAML and their URI conversion difference is explicitly reported', () => {
  const implicit = ss('implicit')
  delete implicit.udp
  const source = codec.parseSubscription(JSON.stringify({ proxies: [implicit] })).proxies
  assert.equal(Object.hasOwn(getProxies(output(source))[0], 'udp'), false)
  const links = output(source, 'links')
  assert.equal(links.proxy_count, 1)
  assert.equal(links.warnings.length, 1)
  assert.match(links.warnings[0], /未显式设置 UDP.*默认启用 UDP/)
  assert.equal(codec.parseSubscription(links.content).proxies[0].udp, true)
  const mixed = output([ss('enabled'), ss('disabled', { udp: false })], 'links')
  assert.equal(mixed.proxy_count, 1)
  assert.match(mixed.warnings[0], /UDP 开关无法无损转换/)
  assert.throws(() => output([ss('disabled', { udp: false })], 'links'), /没有可无损导出/)
})

test('unsupported URI options are skipped with warnings instead of silently losing behavior', () => {
  const good = output([ss()], 'links').content.trim()
  const unsupported = [
    `vless://${uuid}@proxy.example:443?security=reality&pbk=key&spx=%2Fsecret`,
    `vless://${uuid}@proxy.example:443?security=tls&type=grpc&authority=example`,
    `vless://${uuid}@proxy.example:443?type=ws&path=%2F&security=tls&security=none`,
    `ss://${Buffer.from('aes-128-gcm:secret').toString('base64url')}@proxy.example:443/?plugin=v2ray-plugin`,
    'hy2://secret@proxy.example:443/?ech=secret-value',
  ]
  const result = codec.parseSubscription([good, ...unsupported].join('\n'))
  assert.equal(result.proxies.length, 1)
  assert.equal(result.warnings.length, unsupported.length)
  assert.ok(result.warnings.every(message => !message.includes('secret')))
  assert.throws(() => codec.parseSubscription(unsupported.join('\n')), /没有可用节点/)
})

test('lossy YAML to URI conversion is skipped, while Clash preserves all fields', () => {
  const nodes = [ss('compatible'), ss('plugin', { plugin: 'v2ray-plugin', 'plugin-opts': { tls: true } }), ss('udp disabled', { udp: false }), { name: 'WireGuard', type: 'wireguard', server: 'proxy.example', port: 51820, 'private-key': 'SECRET_KEY', 'public-key': 'public-key' }]
  const result = output(nodes, 'links')
  assert.equal(result.proxy_count, 1)
  assert.equal(result.warnings.length, 3)
  assert.ok(!JSON.stringify(result.warnings).includes('SECRET_KEY'))
  assert.deepEqual(getProxies(output(nodes)), nodes)
  assert.throws(() => output(nodes.slice(1), 'links'), /没有可无损导出/)
})

test('deduplication compares every field except the node name, and naming is unique and reserved-safe', () => {
  const inputs = [
    { id: 1, name: 'A', proxies: [ss('PROXY'), ss('same'), ss('changed', { password: 'different' })] },
    { id: 2, name: 'B', proxies: [ss('same', { password: 'different', 'plugin-opts': { a: 1, b: 2 } }), ss('other', { 'plugin-opts': { b: 2, a: 1 }, password: 'different' })] },
  ]
  const result = codec.buildSubscriptionOutput(inputs, rules(), 'clash')
  const proxies = getProxies(result)
  assert.equal(result.proxy_count, 3)
  assert.equal(proxies[0].name, 'PROXY (2)')
  assert.equal(new Set(proxies.map(node => node.name)).size, 3)
  assert.equal(inputs[0].proxies[0].name, 'PROXY')
  const all = codec.buildSubscriptionOutput(inputs, rules({ deduplicate: false, name_prefix: '前缀 ', append_source: true }), 'clash')
  assert.equal(all.proxy_count, 5)
  assert.match(getProxies(all)[0].name, /^前缀 PROXY \[A\]$/)
})

test('include/exclude use literal case-insensitive keywords, with protocol filtering', () => {
  const nodes = [ss('HK [A]'), ss('HK a'), ss('HK [A] expired'), { name: 'HK [A]', type: 'trojan', server: 'proxy.example', port: 443, password: 'p' }]
  const result = output(nodes, 'clash', { include: ['hk [a]'], exclude: ['expired'], protocols: ['SS'] })
  assert.equal(result.proxy_count, 1)
  assert.equal(getProxies(result)[0].name, 'HK [A]')
  assert.throws(() => output(nodes, 'clash', { include: ['no-match'] }), /没有可导出/)
})

test('dialer-proxy references follow renaming and deduplication within their own source', () => {
  const nodes = [ss('upstream'), ss('same-upstream'), ss('downstream', { password: 'next', 'dialer-proxy': 'same-upstream' })]
  const result = output(nodes, 'clash', { name_prefix: 'P ', append_source: true })
  const proxies = getProxies(result)
  assert.equal(proxies.length, 2)
  assert.equal(proxies[1]['dialer-proxy'], proxies[0].name)
  const links = output(nodes, 'links')
  assert.equal(links.proxy_count, 1)
  assert.match(links.warnings[0], /不能无损/)
})

test('source names precede the unified prefix consistently in YAML, plain links and Base64', () => {
  const original = ss('香港 / 東京')
  const expected = { ...original, name: '[来源 A] Premium-香港 / 東京' }
  for (const format of ['clash', 'links', 'base64']) {
    const result = output([original], format, { prepend_source: true, name_prefix: 'Premium-' })
    assert.deepEqual(getProxies(result), [expected], format)
    assert.equal(result.proxy_count, 1)
    assert.deepEqual(result.warnings, [])
  }
  assert.equal(original.name, '香港 / 東京', 'export does not rewrite cached node names')
})

test('source prefixes distinguish names while deduplicated nodes keep the first selected source owner', () => {
  const inputs = [
    { id: 1, name: '来源 A', proxies: [ss('Same', { server: 'a.example' }), ss('Same', { server: 'other.example' })] },
    { id: 2, name: '来源 B', proxies: [ss('Same', { server: 'b.example' }), ss('Same', { server: 'a.example' })] },
  ]
  const options = { prepend_source: true, name_prefix: 'P-' }
  for (const format of ['clash', 'links', 'base64']) {
    const nodes = getProxies(codec.buildSubscriptionOutput(inputs, rules(options), format))
    assert.deepEqual(nodes.map((node) => node.name), ['[来源 A] P-Same', '[来源 A] P-Same (2)', '[来源 B] P-Same'])
    assert.deepEqual(nodes.map((node) => node.server), ['a.example', 'other.example', 'b.example'])
    const reversed = getProxies(codec.buildSubscriptionOutput([...inputs].reverse(), rules(options), format))
    assert.equal(reversed.find((node) => node.server === 'a.example').name, '[来源 B] P-Same (2)')
    const all = getProxies(codec.buildSubscriptionOutput(inputs, rules({ ...options, deduplicate: false }), format))
    assert.equal(all.length, 4)
    assert.equal(all[3].name, '[来源 B] P-Same (2)')
  }
})

test('source prefixes update dialer references through aliases and keep each source dependency isolated', () => {
  const inputs = [
    { id: 1, name: 'A', proxies: [ss('upstream', { server: 'a.example' }), ss('alias', { server: 'a.example' }), ss('dependent', { password: 'next', 'dialer-proxy': 'alias' })] },
    { id: 2, name: 'B', proxies: [ss('upstream', { server: 'b.example' }), ss('dependent', { password: 'next', 'dialer-proxy': 'upstream' })] },
  ]
  const result = codec.buildSubscriptionOutput(inputs, rules({ prepend_source: true, name_prefix: 'P-' }), 'clash')
  const nodes = getProxies(result)
  assert.deepEqual(nodes.map((node) => node.name), ['[A] P-upstream', '[A] P-dependent', '[B] P-upstream', '[B] P-dependent'])
  assert.equal(nodes[1]['dialer-proxy'], '[A] P-upstream')
  assert.equal(nodes[3]['dialer-proxy'], '[B] P-upstream')
  assert.deepEqual(result.warnings, [])
})

test('old rule objects retain naming behavior and mutually exclusive source positions are validated', () => {
  const legacy = { include: [], exclude: [], protocols: [], name_prefix: 'P-', append_source: true, deduplicate: true, rules: ['MATCH,PROXY'] }
  assert.equal(rules(legacy).prepend_source, false)
  const oldResult = codec.buildSubscriptionOutput([{ id: 1, name: '来源 A', proxies: [ss('Node')] }], legacy, 'clash')
  assert.equal(getProxies(oldResult)[0].name, 'P-Node [来源 A]')
  assert.equal(getProxies(output([ss('Node')], 'clash', { name_prefix: 'P-' }))[0].name, 'P-Node')
  assert.throws(() => rules({ prepend_source: true, append_source: true }), /不能同时前置和后置/)
  for (const prepend_source of [null, 0, 1, 'true', [], {}]) {
    assert.throws(() => rules({ prepend_source }), /prepend_source.*布尔值/)
  }
})

test('missing, filtered, ambiguous and cyclic dialer dependencies never become dangling YAML references', () => {
  const nodes = [ss('ok'), ss('a', { password: 'a', 'dialer-proxy': 'b' }), ss('b', { password: 'b', 'dialer-proxy': 'a' }), ss('c', { password: 'c', 'dialer-proxy': 'a' }), ss('missing', { password: 'x', 'dialer-proxy': 'OriginalGroup' })]
  const result = output(nodes)
  assert.deepEqual(getProxies(result), [ss('ok')])
  assert.ok(result.warnings.length >= 2)
  const filtered = output([ss('filtered'), ss('kept', { password: 'k', 'dialer-proxy': 'filtered' }), ss('ok')], 'clash', { exclude: ['filtered'] })
  assert.deepEqual(getProxies(filtered), [ss('ok')])
  const ambiguous = output([ss('x'), ss('x', { password: 'other' }), ss('dependent', { password: 'd', 'dialer-proxy': 'x' })])
  assert.equal(ambiguous.proxy_count, 2)
})

test('identically named dialer references do not accidentally resolve through another subscription', () => {
  const inputs = [
    { id: 1, name: 'A', proxies: [ss('upstream', { server: 'a.example' }), ss('dependent', { password: 'next', 'dialer-proxy': 'upstream' })] },
    { id: 2, name: 'B', proxies: [ss('upstream', { server: 'b.example' }), ss('dependent', { password: 'next', 'dialer-proxy': 'upstream' })] },
  ]
  const nodes = getProxies(codec.buildSubscriptionOutput(inputs, rules(), 'clash'))
  assert.equal(nodes.length, 4)
  assert.equal(nodes[1]['dialer-proxy'], nodes[0].name)
  assert.equal(nodes[3]['dialer-proxy'], nodes[2].name)
  assert.notEqual(nodes[1]['dialer-proxy'], nodes[3]['dialer-proxy'])
})

test('normalizes defaults and accepts documented self-contained Mihomo routing rules', () => {
  assert.deepEqual(rules(), { include: [], exclude: [], protocols: [], name_prefix: '', prepend_source: false, append_source: false, deduplicate: true, rules: ['MATCH,PROXY'] })
  const routeRules = ['DOMAIN,ads.example,REJECT', 'DOMAIN-SUFFIX,example.com,PROXY', 'DOMAIN-KEYWORD,search,PROXY', 'IP-CIDR,10.0.0.0/8,DIRECT,no-resolve', 'IP-CIDR6,2001:db8::/32,DIRECT', 'SRC-IP-CIDR,192.168.1.1/32,DIRECT', 'GEOIP,CN,DIRECT,no-resolve', 'DST-PORT,80/443/8000-9000,PROXY', 'SRC-PORT,1024-65535,DIRECT', 'PROCESS-NAME,example.exe,PROXY', 'NETWORK,UDP,DIRECT', 'MATCH,PROXY']
  const normalized = rules({ rules: routeRules })
  assert.equal(normalized.rules.at(-2), 'NETWORK,udp,DIRECT')
  assert.match(output([ss()], 'clash', normalized).content, /MATCH,PROXY/)
})

test('rejects invalid rules, unavailable providers, unsupported policies and early/missing fallbacks', () => {
  const invalid = [
    { include: 'HK' }, { deduplicate: 'false' }, { protocols: ['ss.*'] }, { name_prefix: '\n' }, { unknown: true },
    { rules: [] }, { rules: ['DOMAIN,example.com,PROXY'] },
    { rules: ['MATCH,DIRECT', 'DOMAIN,example.com,PROXY', 'MATCH,PROXY'] },
    { rules: ['MATCH,PROXY', 'MATCH,PROXY'] },
    ...['DOMAIN,example.com,Unknown', 'RULE-SET,external,PROXY', 'IP-CIDR,10.0.0.0/999,DIRECT', 'IP-CIDR,not-an-ip/24,DIRECT', 'DST-PORT,70000,PROXY', 'SRC-PORT,900-80,DIRECT', 'DOMAIN,example.com,DIRECT,no-resolve', 'GEOIP,CHINA,DIRECT', 'NETWORK,quic,PROXY', 'DOMAIN-REGEX,[,PROXY'].map(rule => ({ rules: [rule, 'MATCH,PROXY'] })),
  ]
  for (const input of invalid) assert.throws(() => rules(input), undefined, JSON.stringify(input))
})

test('base64 export reports actual node count and warns that non-default routing requires YAML', () => {
  const result = output([ss(), ss('lossy', { plugin: 'unsupported' })], 'base64', { rules: ['DOMAIN,ads.example,REJECT', 'MATCH,PROXY'] })
  assert.equal(result.proxy_count, 1)
  assert.equal(codec.parseSubscription(result.content).proxies.length, 1)
  assert.equal(result.content_type, 'text/plain; charset=utf-8')
  assert.equal(result.warnings.length, 2)
  assert.match(Buffer.from(result.content, 'base64').toString('utf8'), /^ss:\/\//)
})
