import type { GroupNode, ProxyGroup } from './subscriptions.ts'

const direct: GroupNode = { id: 'DIRECT', aliases: [], name: 'DIRECT', type: '直连' }
const regions: [string, string, RegExp][] = [
  ['HK', '香港', /香港|港岛|(?<![a-z])(hk|hkg|hong[\s_-]*kong)(?![a-z])/i],
  ['TW', '台湾', /[台臺][湾灣北中南]|高雄|(?<![a-z])(tw|twn|tpe|taiwan|taipei)(?![a-z])/i],
  ['JP', '日本', /日本|东京|東京|大阪|(?<![a-z])(jp|jpn|nrt|hnd|kix|japan|tokyo|osaka)(?![a-z])/i],
  ['SG', '新加坡', /新加坡|狮城|獅城|(?<![a-z])(sg|sgp|sin|singapore)(?![a-z])/i],
  ['US', '美国', /美[国國]|洛杉[矶磯]|西雅[图圖]|[纽紐][约約]|(?<![a-z])(us|usa|lax|sjc|sfo|jfk|seattle|los angeles|new york|united states)(?![a-z])/i],
  ['KR', '韩国', /[韩韓][国國]|首[尔爾]|(?<![a-z])(kr|kor|icn|korea|seoul)(?![a-z])/i],
  ['GB', '英国', /英[国國]|[伦倫]敦|(?<![a-z])(gb|uk|gbr|lhr|britain|united kingdom|london)(?![a-z])/i],
  ['DE', '德国', /德[国國]|法[兰蘭]克福|(?<![a-z])(de|deu|germany|frankfurt)(?![a-z])/i],
  ['FR', '法国', /法[国國]|巴黎|(?<![a-z])(fr|france|paris|cdg)(?![a-z])/i],
  ['CA', '加拿大', /加拿大|多[伦倫]多|温哥[华華]|(?<![a-z])(ca|can|canada|toronto|vancouver)(?![a-z])/i],
  ['AU', '澳大利亚', /澳大利[亚亞]|澳洲|悉尼|(?<![a-z])(au|aus|australia|sydney)(?![a-z])/i],
  ['MO', '澳门', /澳[门門]|(?<![a-z])(mo|macau|macao)(?![a-z])/i],
  ['CN', '中国大陆', /中国大陆|中國大陸|北京|上海|深圳|(?<![a-z])(cn|chn|china|beijing|shanghai)(?![a-z])/i],
]
const regionNames = new Intl.DisplayNames(['zh-CN'], { type: 'region', fallback: 'none' })
const protocolNames: Record<string, string> = { ss: 'shadowsocks', ssr: 'shadowsocksr', hy2: 'hysteria2', hysteria2: 'hy2' }

function findRegion(name: string): string | undefined {
  const flag = name.match(/\p{Regional_Indicator}{2}/u)?.[0]
  if (flag) {
    const code = Array.from(flag, letter => String.fromCharCode(letter.codePointAt(0)! - 0x1f1e6 + 65)).join('')
    if (regionNames.of(code)) return code
  }
  return regions.find(([, , pattern]) => pattern.test(name.normalize('NFKC')))?.[0]
}

export const nodeCategories = { region: '地区', protocol: '协议', source: '订阅源', assignment: '分配状态' }
export type Category = keyof typeof nodeCategories
type Choice = { value: string; label: string }
export type DirectoryNode = {
  node: GroupNode; region: string; searchText: string
  categories: Record<Category, Choice[]>
}
const normalize = (text: string) => text.normalize('NFKC').toLowerCase()

export function buildNodeDirectory(nodes: GroupNode[], groups: ProxyGroup[]) {
  const pool = [...nodes, direct]
  const byId = new Map<string, GroupNode>()
  for (const node of pool) for (const id of [node.id, ...node.aliases]) byId.set(id, node)
  const memberships = new Map<string, string[]>()
  const memberIds = new Map<string, string[]>()
  for (const group of groups) {
    const ids = new Set<string>()
    for (const id of group.members) {
      if (!byId.has(id)) byId.set(id, { id, aliases: [], name: `暂不可用 · ${id.slice(0, 6)}`, type: '保留分配' })
      ids.add(byId.get(id)!.id)
    }
    memberIds.set(group.name, [...ids])
    for (const id of ids) {
      const names = memberships.get(id) ?? []
      names.push(group.name)
      memberships.set(id, names)
    }
  }
  const items = new Map<string, DirectoryNode>()
  for (const node of new Set(byId.values())) {
    const origins = node.origins ?? []
    const names = origins.length ? origins.map(origin => origin.name) : [node.name]
    const code = names.map(findRegion).find(Boolean)
    const isDirect = node.id === 'DIRECT'
    const region = code ? regions.find(([key]) => key === code)?.[1] ?? regionNames.of(code)! : isDirect ? '内置策略' : '未识别地区'
    const sources = new Map(origins.map(origin => [String(origin.source_id), origin.source_name]))
    const groupNames = memberships.get(node.id) ?? []
    const assignment = groupNames.length ? '已分组' : '未分组'
    const categories = {
      region: [{ value: code ?? region, label: region }],
      protocol: [{ value: node.type, label: node.type.toUpperCase() }],
      source: sources.size ? [...sources].map(([value, label]) => ({ value, label })) : [{ value: 'none', label: '无订阅源信息' }],
      assignment: [{ value: assignment, label: assignment }],
    }
    const searchText = normalize([node.name, ...names, node.type, protocolNames[node.type], region, code, ...sources.values(), ...groupNames, assignment].join(' '))
    items.set(node.id, { node, region, categories, searchText })
  }
  return {
    byId, catalog: pool.map(node => items.get(node.id)!),
    members: new Map([...memberIds].map(([name, ids]) => [name, ids.map(id => items.get(id)!)])),
  }
}

export function browseNodes(catalog: DirectoryNode[], search: string, category: Category, value: string) {
  const terms = normalize(search).trim().split(/\s+/).filter(Boolean)
  const counts = new Map<string, Choice & { count: number }>()
  const matches: DirectoryNode[] = []
  let total = 0
  for (const item of catalog) {
    const { categories, searchText } = item
    const found = terms.every(term => searchText.includes(term))
    const choices = categories[category]
    for (const choice of choices) {
      const count = counts.get(choice.value)
      if (count) count.count += Number(found)
      else counts.set(choice.value, { ...choice, count: Number(found) })
    }
    if (found) {
      total++
      if (!value || choices.some(choice => choice.value === value)) matches.push(item)
    }
  }
  return { matches, total, choices: [...counts.values()].sort((a, b) => a.label.localeCompare(b.label, 'zh-CN')) }
}
