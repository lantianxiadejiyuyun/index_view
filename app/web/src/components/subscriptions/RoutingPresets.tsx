import { useEffect, useState, type ReactNode } from 'react'
import { btnGhost, btnPrimary, fieldClass, labelClass } from '../Modal.tsx'
import { errorMessage } from '../../lib/api.ts'
import { RULE_IMPORT_POLICIES, subscriptions, type RoutingPreset, type RoutingPresetSummary } from '../../lib/subscriptions.ts'
import { dailyRules, domainSuffixRules, mapPresetRules, mergeServicePack, parsePresetDomains, rulePolicy, servicePacks, type PackId } from '../../lib/routing-presets.ts'

const smallButton = `${btnGhost} px-3 py-1.5 text-xs`
const panelClass = 'min-w-0 space-y-3 rounded-xl border border-line/15 p-3'
const packIds: PackId[] = ['development', 'ai']

type Draft = { rules: string[]; groupNames: string[]; preferredPolicy?: string }
type Apply = (rules: string[]) => void

export function RoutingPresets({ rules, groupNames, preferredPolicy, heading, onApply }: Draft & {
  heading?: ReactNode
  onApply: (rules: string[]) => () => void
}) {
  const [panel, setPanel] = useState<'choose' | 'save' | null>(null)
  const [notice, setNotice] = useState('')
  const [undo, setUndo] = useState<{ fingerprint: string; restore: () => void } | null>(null)
  const fingerprint = JSON.stringify([rules, groupNames])
  const canUndo = undo?.fingerprint === fingerprint
  function toggle(which: 'choose' | 'save') {
    setPanel(panel === which ? null : which)
    setNotice('')
  }
  function apply(next: string[]) {
    setUndo({ fingerprint: JSON.stringify([next, groupNames]), restore: onApply(next) })
    setPanel(null)
    setNotice('预设已应用到草稿')
  }
  return <div className="min-w-0 space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      {heading}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={smallButton} aria-expanded={panel === 'choose'} onClick={() => toggle('choose')}>使用预设</button>
        <button type="button" className={smallButton} aria-expanded={panel === 'save'} onClick={() => toggle('save')}>存为预设</button>
      </div>
    </div>
    {(notice || canUndo) && <div className="flex items-center gap-3 text-xs">
      <span role="status">{notice}</span>
      {canUndo && <button type="button" className="text-brand-500 underline" onClick={() => {
        undo.restore(); setUndo(null); setNotice('已撤销本次应用')
      }}>撤销本次应用</button>}
    </div>}
    {panel === 'save' && <SavePreset rules={rules} groupNames={groupNames} onSaved={name => {
      setPanel(null); setNotice(`已保存个人预设「${name}」`)
    }} />}
    {panel === 'choose' && <PresetPicker rules={rules} groupNames={groupNames} preferredPolicy={preferredPolicy} onApply={apply} />}
  </div>
}

function SavePreset({ rules, groupNames, onSaved }: Draft & { onSaved: (name: string) => void }) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function save() {
    if (busy || !name.trim()) return
    setBusy(true); setError('')
    try {
      const { preset } = await subscriptions.saveRoutingPreset(name.trim(), rules, groupNames)
      onSaved(preset.name)
    } catch (err) { setError(errorMessage(err, '保存预设失败')) }
    finally { setBusy(false) }
  }
  return <fieldset className={panelClass} disabled={busy}>
    <label className="block"><span className={labelClass}>预设名称</span>
      <input className={fieldClass} maxLength={100} value={name} onChange={e => setName(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); void save() } }} />
    </label>
    <p className="text-xs text-fg/65">将当前配置的全部 {rules.length} 条分流规则（含兜底）存入「我的预设」，可在本账号其他配置中使用。</p>
    {error && <p role="alert" className="text-xs text-danger">{error}</p>}
    <button type="button" className={`${btnPrimary} text-xs`} disabled={!name.trim()} onClick={() => void save()}>{busy ? '保存中…' : '保存整套分流规则'}</button>
  </fieldset>
}

function PresetPicker(props: Draft & { onApply: Apply }) {
  const [selection, setSelection] = useState('daily')
  const [personal, setPersonal] = useState<RoutingPresetSummary[]>([])
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setError('')
    subscriptions.routingPresets(controller.signal).then(({ presets }) => {
      if (!controller.signal.aborted) setPersonal(presets)
    }).catch(err => { if (!controller.signal.aborted) setError(errorMessage(err, '读取我的预设失败')) })
    return () => controller.abort()
  }, [retry])
  const item = personal.find(preset => String(preset.id) === selection)
  return <div className={panelClass}>
    <label className="block"><span className={labelClass}>选择分流预设</span>
      <select className={fieldClass} value={selection} onChange={e => setSelection(e.target.value)}>
        <optgroup label="完整方案"><option value="daily">日常分流</option><option value="selective">按需代理</option></optgroup>
        <optgroup label="服务规则包">{packIds.map(id => <option value={id} key={id}>{servicePacks[id].name}</option>)}</optgroup>
        <optgroup label="我的预设">{personal.length ? personal.map(preset => <option key={preset.id} value={preset.id}>{preset.name}</option>) :
          <option disabled>暂无个人预设</option>}</optgroup>
      </select>
    </label>
    {error && <p role="alert" className="text-xs text-danger">{error} <button type="button" className="underline" onClick={() => setRetry(retry + 1)}>重新读取</button></p>}
    {item ? <PersonalPreset key={item.id} {...props} item={item} onDeleted={() => {
      setPersonal(current => current.filter(preset => preset.id !== item.id)); setSelection('daily')
    }} /> : <BuiltinPreset key={selection} {...props} selection={selection} />}
  </div>
}

function PersonalPreset({ item, groupNames, rules, onApply, onDeleted }: Draft & {
  item: RoutingPresetSummary; onApply: Apply; onDeleted: () => void
}) {
  const [preset, setPreset] = useState<RoutingPreset | null>(null)
  const [mapping, setMapping] = useState(new Map<string, string>())
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [deleting, setDeleting] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    setError('')
    subscriptions.routingPreset(item.id, controller.signal).then(({ preset }) => {
      if (!controller.signal.aborted) setPreset(preset)
    }).catch(err => { if (!controller.signal.aborted) setError(errorMessage(err, '读取预设规则失败')) })
    return () => controller.abort()
  }, [item.id, retry])
  async function remove() {
    if (!window.confirm(`删除个人预设「${item.name}」？`)) return
    setDeleting(true)
    try { await subscriptions.deleteRoutingPreset(item.id); onDeleted() }
    catch (err) { setError(errorMessage(err, '删除预设失败')); setDeleting(false) }
  }
  const available = [...RULE_IMPORT_POLICIES, ...groupNames]
  const missing = [...new Set(preset?.rules.map(rulePolicy))].filter(name => !available.includes(name))
  let mapped: string[] | undefined
  if (preset && missing.every(name => available.includes(mapping.get(name) ?? ''))) {
    mapped = mapPresetRules(preset.rules, available, mapping)
  }
  return <fieldset disabled={deleting} className="min-w-0 space-y-3">
    {error && <p role="alert" className="text-xs text-danger">{error} <button type="button" className="underline" onClick={() => setRetry(retry + 1)}>重试</button></p>}
    {!preset && !error && <p role="status" className="text-xs">正在读取预设规则…</p>}
    {missing.map(name => <label key={name} className="block"><span className={labelClass}>为「{name}」选择目标分组</span>
      <select className={fieldClass} value={available.includes(mapping.get(name) ?? '') ? mapping.get(name) : ''} onChange={e => setMapping(new Map(mapping).set(name, e.target.value))}>
        <option value="">请选择分组</option>{available.map(target => <option key={target}>{target}</option>)}
      </select>
    </label>)}
    {preset && <PresetPreview current={rules} next={mapped ?? preset.rules} needsMapping={!mapped} ready={Boolean(mapped)} onApply={onApply} />}
    <button type="button" className="text-xs text-danger underline" onClick={() => void remove()}>删除此预设</button>
  </fieldset>
}

function BuiltinPreset({ rules, groupNames, preferredPolicy, selection, onApply }: Draft & { selection: string; onApply: Apply }) {
  const pack = packIds.find(id => id === selection)
  const [target, setTarget] = useState(pack && preferredPolicy ? preferredPolicy : 'PROXY')
  const [domains, setDomains] = useState<string[]>(pack ? servicePacks[pack].domains : [])
  const [custom, setCustom] = useState('')
  const [overrides, setOverrides] = useState(new Set<string>())
  const available = [...RULE_IMPORT_POLICIES, ...groupNames]
  const policy = available.includes(target) ? target : 'PROXY'
  const selective = selection === 'selective'
  let next: string[] = []
  let merge: ReturnType<typeof mergeServicePack> | undefined
  let error = ''
  try {
    if (pack) {
      merge = mergeServicePack(rules, domains, policy, overrides)
      next = merge.rules
    } else if (selective) {
      const selected = [...new Set([...domains, ...parsePresetDomains(custom)])]
      if (!selected.length) throw new Error('请填写域名或选择服务包')
      next = [...domainSuffixRules(selected, policy), 'MATCH,DIRECT']
    } else {
      next = dailyRules(policy)
    }
    if (next.length > 1000) throw new Error('应用后超过 1000 条规则，请减少选中的域名或现有规则')
  } catch (err) { error = errorMessage(err, '预设规则无效') }
  function toggleDomains(values: string[], checked: boolean) {
    setDomains(current => checked ? [...new Set([...current, ...values])] : current.filter(domain => !values.includes(domain)))
  }
  return <div className="min-w-0 space-y-3">
    <p className="text-xs text-fg/65">{pack ? '所选域名将使用同一个目标分组。' : selective ? '指定域名走所选分组，其他流量直连。' : '局域网和中国大陆 IP 直连，其他流量走所选分组。'}</p>
    <label className="block"><span className={labelClass}>预设目标分组</span>
      <select className={fieldClass} value={policy} onChange={e => { setTarget(e.target.value); setOverrides(new Set()) }}>
        {available.map(name => <option key={name}>{name}</option>)}
      </select>
    </label>
    {selective && <label className="block"><span className={labelClass}>代理域名后缀</span>
      <textarea className={fieldClass} rows={2} value={custom} placeholder="每行一个域名，如 example.com" onChange={e => setCustom(e.target.value)} />
    </label>}
    {(pack || selective) && <fieldset className="flex flex-wrap gap-x-4 gap-y-2 text-xs"><legend className={labelClass}>{pack ? '选择域名后缀' : '包含服务包'}</legend>
      {(pack ? servicePacks[pack].domains.map(domain => ({ name: domain, values: [domain] })) :
        packIds.map(id => ({ name: servicePacks[id].name, values: servicePacks[id].domains }))).map(({ name, values }) =>
        <label className="inline-flex items-center gap-1.5" key={name}><input type="checkbox" checked={values.every(domain => domains.includes(domain))}
          onChange={e => toggleDomains(values, e.target.checked)} />{name}</label>)}
    </fieldset>}
    {merge && <div className="space-y-2 text-xs text-fg/70">
      <p className="break-words">{merge.added.length ? `从第 ${merge.insertAt + 1} 条插入 ${merge.added.map(rule => rule.split(',')[1]).join('、')}` : '没有新增规则'}，跳过 {merge.duplicates} 条同策略规则。</p>
      {merge.conflicts.map(({ domain, policies }) => <label key={domain} className="flex items-start gap-2">
        <input type="checkbox" checked={overrides.has(domain)} onChange={e => {
          const changed = new Set(overrides)
          if (e.target.checked) changed.add(domain); else changed.delete(domain)
          setOverrides(changed)
        }} /><span>{domain} 已使用 {policies.join('、')}，改用 {policy}</span>
      </label>)}
    </div>}
    {error && <p role="status" className="text-xs text-warn">{error}</p>}
    {next.length > 0 && <PresetPreview current={rules} next={next} ready={!error} pack={Boolean(pack)} onApply={onApply} />}
  </div>
}

function PresetPreview({ current, next, ready, needsMapping, pack, onApply }: {
  current: string[]; next: string[]; ready: boolean; needsMapping?: boolean; pack?: boolean; onApply: Apply
}) {
  const fallback = current.at(-1) ?? ''
  const changed = JSON.stringify(current) !== JSON.stringify(next)
  return <div className="min-w-0 space-y-2">
    <p className="break-words text-xs text-fg/65">{needsMapping ? '下方为原预设规则，选择目标分组后可预览应用结果。' :
      <>规则 {current.length} → {next.length} 条（含兜底）
        {' · '}兜底 {/^MATCH\s*,/i.test(fallback) ? rulePolicy(fallback) : '未设置'} → {rulePolicy(next.at(-1) ?? '')}</>}</p>
    <pre aria-label="预设规则预览" className="max-h-52 overflow-auto rounded-lg bg-line/5 p-2 text-xs">{next.join('\n')}</pre>
    <button type="button" className={`${btnPrimary} text-xs`} disabled={!ready || !changed} onClick={() => onApply(next)}>
      {pack ? '添加到草稿' : '替换草稿中的分流规则'}
    </button>
  </div>
}
