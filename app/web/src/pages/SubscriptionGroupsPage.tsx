import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ChevronDown, ChevronUp, Sparkles, Trash2 } from 'lucide-react'
import { PageShell } from '../components/PageShell.tsx'
import { btnGhost, btnPrimary, fieldClass, labelClass } from '../components/Modal.tsx'
import { DraftPreview } from '../components/subscriptions/DraftPreview.tsx'
import { AIRuleCondition } from '../components/subscriptions/AIRuleCondition.tsx'
import { ProxyGroups } from '../components/subscriptions/ProxyGroups.tsx'
import { RoutingPresets } from '../components/subscriptions/RoutingPresets.tsx'
import { ApiError, errorMessage } from '../lib/api.ts'
import { RULE_IMPORT_POLICIES, profileInput, subscriptions, type ProxyGroup, type SubscriptionProfile, type SubscriptionSnapshot, type SubscriptionSource } from '../lib/subscriptions.ts'
import { toast } from '../store/toast.ts'

const card = 'glass min-w-0 rounded-3xl p-4 sm:p-6 xl:p-8'
const smallButton = `${btnGhost} px-2 py-1.5 text-xs`
type RuleRow = { id: number; condition: string; policy: string }

function readRows(rules: string[]): RuleRow[] {
  return rules.slice(0, -1).map((rule, id) => {
    const [type, value, policy, ...options] = rule.split(',')
    return { id, condition: [type, value, ...options].join(','), policy: policy! }
  })
}

function groupRule(row: RuleRow): string {
  const [type, value, ...options] = row.condition.split(',').map(part => part.trim())
  return [type, value, row.policy, ...options].join(',')
}

function GroupEditor({ profile, sources, onSaved }: {
  profile: SubscriptionProfile; sources: SubscriptionSource[]; onSaved: (profile: SubscriptionProfile) => void
}) {
  const [groups, setGroups] = useState<ProxyGroup[]>(profile.rules.groups ?? [])
  const [rows, setRows] = useState(() => readRows(profile.rules.rules))
  const nextId = useRef(rows.length)
  const [fallback, setFallback] = useState(profile.rules.rules.at(-1)!.split(',')[1]!)
  const [policy, setPolicy] = useState(groups[0]?.name ?? 'PROXY')
  const [aiRow, setAiRow] = useState<number | 'new' | null>(null)
  const filter = useRef<HTMLSelectElement>(null)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<{ message: string; conflict: boolean; row?: number } | null>(null)
  const policies = [...groups.map(group => group.name), ...RULE_IMPORT_POLICIES]
  const visible = rows.map((row, index) => ({ row, index })).filter(({ row }) => !policy || row.policy === policy)
  const rules = { ...profile.rules, groups: groups.length ? groups : undefined, rules: [...rows.map(groupRule), `MATCH,${fallback}`] }
  const input = { ...profileInput(profile), rules }
  const dirty = JSON.stringify(rules) !== JSON.stringify(profile.rules)
  const sourceIds = profile.source_ids.filter(id => sources.some(source => source.id === id))
  const query = JSON.stringify({ source_ids: sourceIds, rules: { ...profile.rules, rules: ['MATCH,PROXY'], groups: groups.map(({ name }) => ({ name, members: [] })) } })
  const cacheVersion = JSON.stringify(sources.filter(source => sourceIds.includes(source.id)).map(source => [source.id, source.name, source.last_success_at]))

  useEffect(() => {
    if (!dirty) return
    function unload(event: BeforeUnloadEvent) { event.preventDefault(); event.returnValue = '' }
    function leave(event: MouseEvent) {
      if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !(event.target instanceof Element) || !event.target.closest('a[href]:not([target="_blank"])')) return
      if (!window.confirm('放弃尚未保存的分组和规则修改？')) { event.preventDefault(); event.stopPropagation() }
    }
    window.addEventListener('beforeunload', unload)
    document.addEventListener('click', leave, true)
    return () => { window.removeEventListener('beforeunload', unload); document.removeEventListener('click', leave, true) }
  }, [dirty])

  function selectPolicy(name: string) {
    setAiRow(null)
    setPolicy(name)
  }
  function setCondition(id: number, condition: string) {
    setRows(current => current.map(row => row.id === id ? { ...row, condition } : row))
    if (aiRow === id) setAiRow(null)
    if (failure?.row === id) setFailure(null)
  }
  function fillConditions(id: number | null, conditions: string[]) {
    const index = id === null ? rows.length : rows.findIndex(row => row.id === id)
    const target = id === null ? policy : rows[index]?.policy
    const replaced = id === null ? 0 : 1
    if (!target || !conditions.length || rows.length - replaced + conditions.length > 999) return
    const inserted = conditions.map((condition, i) => ({
      id: i === 0 && id !== null ? id : nextId.current++, condition, policy: target,
    }))
    setRows([...rows.slice(0, index), ...inserted, ...rows.slice(index + replaced)])
    if (failure?.row === id) setFailure(null)
    setAiRow(null)
  }
  function rename(oldName: string, newName: string) {
    setAiRow(null)
    setRows(current => current.map(row => row.policy === oldName ? { ...row, policy: newName } : row))
    if (policy === oldName) setPolicy(newName)
    if (fallback === oldName) setFallback(newName)
  }
  function move(from: number, to: number) {
    const ordered = [...rows]
    ordered[from] = rows[to]!
    ordered[to] = rows[from]!
    setRows(ordered)
  }
  function applyPreset(next: string[]) {
    setAiRow(null)
    const nextRows = readRows(next)
    setRows(nextRows)
    nextId.current = nextRows.length
    setFallback(next.at(-1)!.split(',')[1]!.trim())
    setPolicy('')
    setFailure(null)
    return () => {
      setAiRow(null)
      setRows(rows)
      nextId.current = Math.max(-1, ...rows.map(row => row.id)) + 1
      setFallback(fallback)
      setPolicy(policy)
      setFailure(null)
    }
  }
  async function save() {
    if (busy || !dirty) return
    setAiRow(null)
    setBusy(true)
    setFailure(null)
    try {
      const { profile: saved } = await subscriptions.saveGroupRules(profile, rules)
      setGroups(saved.rules.groups ?? [])
      const savedRows = readRows(saved.rules.rules)
      setRows(savedRows)
      nextId.current = savedRows.length
      onSaved(saved)
      toast.success('分组与规则已保存')
    } catch (err) {
      const message = errorMessage(err, '保存失败，请重试')
      const match = /第 (\d+) 条路由规则/.exec(message)
      const row = match ? rows[Number(match[1]) - 1] : undefined
      if (row) setPolicy(row.policy)
      setFailure({ message, conflict: err instanceof ApiError && err.status === 409, row: row?.id })
    } finally { setBusy(false) }
  }
  return <fieldset disabled={busy} className="min-w-0 space-y-5 sm:space-y-7">
    <div className={card}>
      <ProxyGroups groups={groups} onChange={setGroups} onRename={rename} query={query} cacheVersion={cacheVersion}
        onEditRules={name => { selectPolicy(name); filter.current?.focus(); filter.current?.scrollIntoView({ block: 'center' }) }} />
    </div>
    <section aria-label="分流规则" className={`${card} space-y-4`}>
      <RoutingPresets key={profile.updated_at} rules={rules.rules} groupNames={groups.map(group => group.name)} preferredPolicy={policy} onApply={applyPreset}
        heading={<div><h2 className="text-xl font-semibold tracking-tight">分流规则</h2>
          <p className="mt-1.5 text-sm text-fg/65">按全局序号从上往下匹配。选择「全部分组」可调整跨组优先级。</p></div>} />
      <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-32 flex-1 sm:max-w-sm"><span className={labelClass}>查看分组</span>
          <select ref={filter} className={fieldClass} value={policy} onChange={e => selectPolicy(e.target.value)}>
            <option value="">全部分组</option>{policies.map(name => <option key={name}>{name}</option>)}
          </select></label>
        {policy && <button className={btnGhost} disabled={rows.length >= 999} onClick={() => fillConditions(null, [''])}>添加规则</button>}
        {policy && !visible.length && <button className={`${btnGhost} inline-flex items-center gap-1.5`} disabled={rows.length >= 999}
          aria-expanded={aiRow === 'new'} onClick={() => setAiRow(aiRow === 'new' ? null : 'new')}><Sparkles className="size-4" aria-hidden />AI 填写</button>}
      </div>
      {visible.length > 0 ? <div className="space-y-2">
        <p className="text-xs text-fg/55">输入规则类型和匹配值，例如 DOMAIN-SUFFIX,example.com 或 IP-CIDR,10.0.0.0/8,no-resolve。</p>
        {visible.map(({ row, index }, position) => <div key={row.id} className="flex flex-wrap items-center gap-2 rounded-xl bg-line/5 p-3 sm:gap-3">
          <span className="text-xs tabular-nums text-fg/60">#{index + 1}</span>
          {!policy && <span className="break-all text-xs font-medium">{row.policy}</span>}
          <input aria-label={`第 ${index + 1} 条规则条件`} aria-invalid={failure?.row === row.id || undefined}
            className={`${fieldClass} min-w-40 flex-1 font-mono text-xs`} placeholder="DOMAIN-SUFFIX,example.com" value={row.condition}
            onChange={e => setCondition(row.id, e.target.value)} />
          <div className="ml-auto flex flex-wrap gap-1">
            <button type="button" aria-label={`AI 填写第 ${index + 1} 条规则`} aria-expanded={aiRow === row.id}
              className={`${smallButton} inline-flex items-center gap-1.5`} onClick={() => setAiRow(aiRow === row.id ? null : row.id)}>
              <Sparkles className="size-3.5 text-brand-500" aria-hidden />AI 填写</button>
            <button aria-label={`上移第 ${index + 1} 条规则`} className={smallButton} disabled={!position} onClick={() => move(index, visible[position - 1]!.index)}><ChevronUp className="size-4" /></button>
            <button aria-label={`下移第 ${index + 1} 条规则`} className={smallButton} disabled={position === visible.length - 1} onClick={() => move(index, visible[position + 1]!.index)}><ChevronDown className="size-4" /></button>
            <button aria-label={`删除第 ${index + 1} 条规则`} className={smallButton} onClick={() => setRows(rows.filter(item => item.id !== row.id))}><Trash2 className="size-4" /></button>
          </div>
          {aiRow === row.id && <AIRuleCondition number={index + 1} policy={row.policy} capacity={1000 - rows.length}
            onApply={conditions => fillConditions(row.id, conditions)} onClose={() => setAiRow(null)} />}
        </div>)}
      </div> : aiRow === 'new' && policy ? <AIRuleCondition number={rows.length + 1} policy={policy} capacity={999 - rows.length}
        onApply={conditions => fillConditions(null, conditions)} onClose={() => setAiRow(null)} /> : <p className="text-sm text-fg/55">{policy ? '这个分组还没有匹配规则。' : '当前配置只有兜底规则。'}</p>}
      <label className="block border-t border-line/15 pt-3"><span className={labelClass}>未匹配流量的兜底分组</span>
        <select className={`${fieldClass} sm:max-w-sm`} value={fallback} onChange={e => setFallback(e.target.value)}>{policies.map(name => <option key={name}>{name}</option>)}</select>
      </label>
    </section>
    <section className={card}><h2 className="mb-4 text-xl font-semibold tracking-tight">订阅预览</h2>
      <DraftPreview input={input} missingSources={sourceIds.length !== profile.source_ids.length} /></section>
    <div className={`${card} flex flex-wrap items-center justify-end gap-3`}>
      {failure && <p role="alert" className="w-full break-words text-sm text-danger">{failure.message} {failure.conflict &&
        <button className="underline" onClick={() => window.location.reload()}>重新读取配置</button>}</p>}
      <span className="mr-auto text-xs text-fg/60">{dirty ? '有未保存的修改' : '已与保存的配置同步'}</span>
      <button className={btnPrimary} disabled={!dirty || busy} onClick={() => void save()}>{busy ? '保存中…' : '保存分组与规则'}</button>
    </div>
  </fieldset>
}

export default function SubscriptionGroupsPage() {
  const { search } = useLocation()
  const profileId = new URLSearchParams(search).get('profile')
  const [snapshot, setSnapshot] = useState<SubscriptionSnapshot | null>(null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setError('')
    subscriptions.list(controller.signal).then(data => { if (!controller.signal.aborted) setSnapshot(data) }).catch(err => {
      if (!controller.signal.aborted) setError(errorMessage(err, '读取封装配置失败'))
    })
    return () => controller.abort()
  }, [retry])
  const profile = profileId === null ? snapshot?.profiles[0] : snapshot?.profiles.find(item => String(item.id) === profileId)
  return <PageShell wide="workspace" title="订阅分组管理" backTo="/subscriptions" backLabel="返回订阅中心"
    actions={snapshot && snapshot.profiles.length > 0 && <label className="glass flex max-w-full items-center gap-3 rounded-2xl py-1 pr-1 pl-3.5">
      <span className="shrink-0 text-xs font-medium text-fg/70">封装配置</span>
      <select className={`${fieldClass} max-w-48 sm:w-56 sm:max-w-56`} value={profile?.id ?? ''} onChange={e => window.location.assign(`/subscriptions/routing?profile=${e.target.value}`)}>
        {!profile && <option value="" disabled>原配置已不可用，请选择配置</option>}
        {snapshot.profiles.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>}>
    <div className="space-y-4">
      {error ? <div role="alert" className={card}>{error} <button className={btnGhost} onClick={() => setRetry(retry + 1)}>重新读取</button></div>
        : !snapshot ? <p role="status" className={card}>正在读取封装配置…</p>
        : snapshot.profiles.length === 0 ? <div className={card}><p>先在订阅中心新建封装配置，再为它分配节点和规则。</p><Link to="/subscriptions" className="mt-3 inline-block underline">前往订阅中心</Link></div>
        : profile && <GroupEditor key={profile.id} profile={profile} sources={snapshot.sources} onSaved={saved =>
            setSnapshot({ ...snapshot, profiles: snapshot.profiles.map(item => item.id === saved.id ? saved : item) })} />}
    </div>
  </PageShell>
}
