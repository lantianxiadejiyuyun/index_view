export const servicePacks = {
  development: {
    name: '开发服务',
    domains: ['github.com', 'githubusercontent.com', 'githubassets.com'],
  },
  ai: {
    name: 'AI 服务',
    domains: ['chatgpt.com', 'openai.com', 'oaistatic.com', 'oaiusercontent.com', 'claude.ai', 'anthropic.com'],
  },
}
export type PackId = keyof typeof servicePacks

export function dailyRules(target: string): string[] {
  return [
    'DOMAIN,localhost,DIRECT', 'DOMAIN-SUFFIX,local,DIRECT',
    ...['127.0.0.0/8', '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '169.254.0.0/16']
      .map(range => `IP-CIDR,${range},DIRECT,no-resolve`),
    ...['::1/128', 'fc00::/7', 'fe80::/10'].map(range => `IP-CIDR6,${range},DIRECT,no-resolve`),
    'GEOIP,CN,DIRECT', `MATCH,${target}`,
  ]
}

export function domainSuffixRules(domains: string[], target: string) {
  return domains.map(domain => `DOMAIN-SUFFIX,${domain},${target}`)
}

export function parsePresetDomains(input: string): string[] {
  const domains = new Set<string>()
  for (const raw of input.split(/[\s,，]+/).filter(Boolean)) {
    // URL.hostname handles internationalized domains. Reject URL syntax before parsing.
    if (!/^[\p{L}\p{M}\p{N}_.-]+$/u.test(raw)) throw new Error(`请输入域名后缀：${raw}`)
    let domain: string
    try { domain = new URL(`http://${raw}`).hostname.replace(/\.$/, '') }
    catch { throw new Error(`域名无效：${raw}`) }
    if (domain.length > 253 || /^[\d.]+$/.test(domain) ||
      !domain.split('.').every(label => /^[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?$/i.test(label))) {
      throw new Error(`域名无效：${raw}`)
    }
    domains.add(domain)
  }
  return [...domains]
}

function policyIndex(fields: string[]) {
  return fields[0]?.trim().toUpperCase() === 'MATCH' ? 1 : 2
}
export function rulePolicy(rule: string) {
  const fields = rule.split(',')
  return fields[policyIndex(fields)]?.trim() ?? ''
}

export function mapPresetRules(rules: string[], available: string[], mapping: Map<string, string>) {
  return rules.map(rule => {
    const fields = rule.split(',')
    const index = policyIndex(fields)
    const policy = fields[index]!
    if (available.includes(policy)) return rule
    const target = mapping.get(policy)
    if (!target || !available.includes(target)) throw new Error(`请选择「${policy}」对应的目标分组`)
    fields[index] = target
    return fields.join(',')
  })
}

export function mergeServicePack(current: string[], domains: string[], target: string, overrides: Set<string>) {
  const conditions = current.map(rule => rule.split(',').map(part => part.trim()))
  const insertAt = conditions.findIndex(([type]) => ['GEOIP', 'MATCH'].includes(type!.toUpperCase()))
  if (conditions.at(-1)?.[0]?.toUpperCase() !== 'MATCH' ||
    conditions.slice(0, -1).some(([type]) => type!.toUpperCase() === 'MATCH')) {
    throw new Error('叠加规则包前，请在草稿末尾保留一条 MATCH 兜底规则')
  }
  const rows = [...current]
  const added: string[] = []
  const conflicts: { domain: string; policies: string[] }[] = []
  let duplicates = 0
  for (const domain of domains) {
    const matches = conditions.flatMap(([type, value, policy, ...options], index) =>
      type!.toUpperCase() === 'DOMAIN-SUFFIX' && value?.toLowerCase().replace(/\.$/, '') === domain && policy && !options.length
        ? [{ policy, index }] : [])
    if (!matches.length) {
      added.push(`DOMAIN-SUFFIX,${domain},${target}`)
      continue
    }
    const others = matches.filter(match => match.policy !== target)
    if (!others.length) { duplicates++; continue }
    conflicts.push({ domain, policies: [...new Set(others.map(match => match.policy))] })
    if (overrides.has(domain)) {
      for (const { index } of others) {
        const fields = rows[index]!.split(',')
        fields[2] = target
        rows[index] = fields.join(',')
      }
    }
  }
  rows.splice(insertAt, 0, ...added)
  return { rules: rows, insertAt, added, duplicates, conflicts }
}
