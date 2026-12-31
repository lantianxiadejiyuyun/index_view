import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react'
import { ChevronRight, ListFilter } from 'lucide-react'
import { Modal, btnGhost, btnPrimary, fieldClass, labelClass } from '../Modal.tsx'
import { errorMessage } from '../../lib/api.ts'
import { RuleImport } from './RuleImport.tsx'
import { AIRulesAssistant } from './AIRulesAssistant.tsx'
import { DraftPreview } from './DraftPreview.tsx'
import { ProxyGroups } from './ProxyGroups.tsx'
import { RoutingPresets } from './RoutingPresets.tsx'
import type { ProxyGroup } from '../../lib/subscriptions.ts'
import { SUBSCRIPTION_PROTOCOLS, relayNodeHint, relayNodeLabel, sourceNameExample, sourceNamePosition, sourceNameRuleFields, splitLines, splitRoutingRules, type ProfileInput, type SourceInput, type SourceNamePosition, type SubscriptionProfile, type SubscriptionRelayNode, type SubscriptionSource } from '../../lib/subscriptions.ts'

const checkClass = 'flex items-center gap-2 text-sm text-fg/80'
const hintClass = 'mt-1.5 text-xs leading-relaxed text-fg/50'

export function SourceEditor({ source, relayNodes, onSave, onClose }: {
  source: SubscriptionSource | null
  relayNodes: SubscriptionRelayNode[]
  onSave: (input: SourceInput) => Promise<void>
  onClose: () => void
}) {
  const [name, setName] = useState(source?.name ?? '')
  const [url, setUrl] = useState(source?.url ?? '')
  const [website, setWebsite] = useState(source?.website ?? '')
  const [note, setNote] = useState(source?.note ?? '')
  const [enabled, setEnabled] = useState(source?.enabled ?? true)
  const [resetAuto, setResetAuto] = useState(source?.reset_auto ?? true)
  const [resetDay, setResetDay] = useState(String(source?.reset_day ?? 1))
  const [interval, setInterval] = useState(String(source?.refresh_interval_minutes ?? 60))
  const [fetchAgentId, setFetchAgentId] = useState<number | null>(source?.fetch_agent_id ?? null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submitting = useRef(false)
  const selectedRelay = relayNodes.find((node) => node.id === fetchAgentId)
  const missingRelay = fetchAgentId !== null && !selectedRelay

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (submitting.current) return
    const minutes = Number(interval)
    if (!Number.isInteger(minutes) || minutes < 5 || minutes > 10080) {
      setError('刷新间隔必须是 5 到 10080 分钟之间的整数')
      return
    }
    submitting.current = true
    setSaving(true)
    setError(null)
    try {
      await onSave({ name: name.trim(), url: url.trim(), website: website.trim(), note: note.trim(), enabled, reset_auto: resetAuto, reset_day: Number(resetDay), refresh_interval_minutes: minutes, fetch_agent_id: fetchAgentId })
    } catch (err) {
      if (!(err instanceof Error && err.name === 'AbortError')) setError(errorMessage(err, '保存订阅源失败'))
    } finally {
      submitting.current = false
      setSaving(false)
    }
  }

  return (
    <Modal open title={source ? '编辑订阅源' : '添加订阅源'} onClose={() => { if (!saving) onClose() }} footer={
      <><button type="button" className={btnGhost} disabled={saving} onClick={onClose}>取消</button><button type="submit" form="subscription-source-form" className={btnPrimary} disabled={saving}>{saving ? '保存中…' : '保存订阅源'}</button></>
    }>
      <form id="subscription-source-form" onSubmit={(event) => void submit(event)}>
        <fieldset disabled={saving} className="space-y-4 disabled:opacity-60">
          <div><label className={labelClass} htmlFor="subscription-source-name">名称</label><input id="subscription-source-name" className={fieldClass} value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} autoFocus placeholder="例如：日常使用" /></div>
          <div><label className={labelClass} htmlFor="subscription-source-url">订阅地址</label><input id="subscription-source-url" className={`${fieldClass} font-mono text-xs`} type="url" maxLength={4096} value={url} onChange={(e) => setUrl(e.target.value)} required autoComplete="off" spellCheck={false} placeholder="https://example.com/subscription" /><p className={hintClass}>填写原始订阅链接，支持 Clash / Mihomo YAML、节点链接或 Base64 链接列表。</p></div>
          <div>
            <label className={labelClass} htmlFor="subscription-website">官网地址（可选）</label>
            <input id="subscription-website" className={fieldClass} type="url" maxLength={2048} value={website} onChange={event => setWebsite(event.target.value)} placeholder="https://example.com" autoComplete="off" />
            <p className={hintClass}>填写 HTTPS 登录页。云浏览器按订阅源独立保存网站数据，登录同一导航账号的设备可共用。</p>
          </div>
          <div>
            <label className={labelClass} htmlFor="subscription-source-agent">拉取方式</label>
            <select id="subscription-source-agent" className={fieldClass} value={fetchAgentId ?? ''} onChange={(event) => setFetchAgentId(event.target.value === '' ? null : Number(event.target.value))} aria-describedby="subscription-source-agent-hint">
              <option value="">服务器直接拉取</option>
              {relayNodes.map((node) => <option key={node.id} value={node.id} disabled={!node.enabled || !node.approved}>{relayNodeLabel(node)}</option>)}
              {missingRelay && <option value={fetchAgentId!} disabled>原探针 {source?.fetch_agent_name || `#${fetchAgentId}`}（当前不可用）</option>}
            </select>
            <p id="subscription-source-agent-hint" className={hintClass}>{fetchAgentId === null ? '由服务器连接订阅地址。也可指定探针，在探针所在网络拉取后回传服务器。' : missingRelay ? '原探针已无法读取，当前选择仍会保留。请重新选择可用探针，或改为服务器直接拉取。' : relayNodeHint(selectedRelay!)}</p>
          </div>
          <div><label className={labelClass} htmlFor="subscription-source-note">备注</label><textarea id="subscription-source-note" className={fieldClass} value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={2000} placeholder="套餐、用途或其他说明" /></div>
          <div><label className={labelClass} htmlFor="subscription-source-interval">定时拉取间隔（分钟）</label><input id="subscription-source-interval" className={fieldClass} type="number" min={5} max={10080} step={1} value={interval} onChange={(e) => setInterval(e.target.value)} required /><p className={hintClass}>5 分钟到 7 天。服务器负责定时拉取，关闭页面后仍会继续。</p></div>
          <div>
            <label className={checkClass}><input type="checkbox" className="size-4 accent-brand-500" checked={resetAuto} onChange={event => setResetAuto(event.target.checked)} />自动识别流量重置时间</label>
            <label className={labelClass} htmlFor="subscription-reset-day">每月流量重置日{resetAuto && '（未识别时使用）'}</label>
            <select id="subscription-reset-day" className={fieldClass} value={resetDay} onChange={event => setResetDay(event.target.value)}>
              {Array.from({ length: 31 }, (_, index) => <option key={index} value={index + 1}>{index + 1} 日</option>)}
            </select>
            <p className={hintClass}>{resetAuto && '优先使用订阅提供的重置时间，只有剩余天数时按北京时间估算。'}流量耗尽后暂停定时和批量拉取。手动日期按北京时间 00:00 恢复，短月取月末。</p>
          </div>
          <label className={checkClass}><input type="checkbox" className="size-4 accent-brand-500" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />启用定时拉取</label>
          <p className={hintClass}>暂停定时拉取后，已有缓存仍可用于封装，也可以手动拉取。</p>
        </fieldset>
        {error && <p role="alert" className="mt-4 break-words rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
      </form>
    </Modal>
  )
}

export function ProfileEditor({ profile, sources, onSave, onClose }: {
  profile: SubscriptionProfile | null
  sources: SubscriptionSource[]
  onSave: (input: ProfileInput) => Promise<void>
  onClose: () => void
}) {
  const [name, setName] = useState(profile?.name ?? '')
  const [note, setNote] = useState(profile?.note ?? '')
  const [selected, setSelected] = useState<number[]>(profile?.source_ids ?? (sources.length === 1 ? [sources[0]!.id] : []))
  const [enabled, setEnabled] = useState(profile?.enabled ?? true)
  const [include, setInclude] = useState(profile?.rules.include.join('\n') ?? '')
  const [exclude, setExclude] = useState(profile?.rules.exclude.join('\n') ?? '')
  const [protocols, setProtocols] = useState<string[]>(profile?.rules.protocols.filter((p) => (SUBSCRIPTION_PROTOCOLS as readonly string[]).includes(p)) ?? [])
  const [customProtocols, setCustomProtocols] = useState(profile?.rules.protocols.filter((p) => !(SUBSCRIPTION_PROTOCOLS as readonly string[]).includes(p)).join(', ') ?? '')
  const [prefix, setPrefix] = useState(profile?.rules.name_prefix ?? '')
  const [sourcePosition, setSourcePosition] = useState<SourceNamePosition>(() => sourceNamePosition(profile?.rules ?? null))
  const [deduplicate, setDeduplicate] = useState(profile?.rules.deduplicate ?? true)
  const [groups, setGroups] = useState<ProxyGroup[]>(profile?.rules.groups ?? [])
  const [routing, setRouting] = useState(profile?.rules.rules.join('\n') ?? 'MATCH,PROXY')
  const renamePolicy = useCallback((oldName: string, newName: string) => {
    setRouting(value => value.split('\n').map(line => {
      const fields = line.split(',')
      const target = fields[0]?.trim().toUpperCase() === 'MATCH' ? 1 : 2
      if (fields[target]?.trim() !== oldName) return line
      fields[target] = newName
      return fields.join(',')
    }).join('\n'))
  }, [])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmClose, setConfirmClose] = useState(false)
  const [activeStep, setActiveStep] = useState(1)
  const submitting = useRef(false)
  const form = useRef<HTMLFormElement | null>(null)
  const sourceSection = useRef<HTMLElement | null>(null)
  const routingSection = useRef<HTMLElement | null>(null)
  const previewSection = useRef<HTMLElement | null>(null)
  const saveSection = useRef<HTMLElement | null>(null)
  const continueButton = useRef<HTMLButtonElement | null>(null)
  const missingIds = selected.filter((id) => !sources.some((source) => source.id === id))
  const exampleSource = selected.map((id) => sources.find((source) => source.id === id)).find(Boolean)?.name ?? '订阅源名称'
  const toggleSource = (id: number) => setSelected((value) => value.includes(id) ? value.filter((item) => item !== id) : [...value, id])
  const input: ProfileInput = {
    name: name.trim(), note: note.trim(), source_ids: selected, enabled,
    rules: {
      include: splitLines(include), exclude: splitLines(exclude),
      protocols: [...new Set([...protocols, ...customProtocols.split(/[,\r\n]+/).map((p) => p.trim().toLowerCase()).filter(Boolean)])],
      name_prefix: prefix, ...sourceNameRuleFields(sourcePosition), deduplicate,
      ...(groups.length ? { groups } : {}),
      rules: routing.trim() ? splitRoutingRules(routing) : ['MATCH,PROXY'],
    },
  }
  const initialInput = useRef(JSON.stringify(input))
  const dirty = JSON.stringify(input) !== initialInput.current
  const sections = [
    { number: 1, label: '订阅来源', ref: sourceSection },
    { number: 2, label: '分流规则', ref: routingSection },
    { number: 3, label: '检查预览', ref: previewSection },
    { number: 4, label: '保存分享', ref: saveSection },
  ]

  useEffect(() => {
    if (confirmClose) continueButton.current?.focus()
  }, [confirmClose])

  useEffect(() => {
    const scrollRoot = form.current?.parentElement
    if (!scrollRoot) return
    let frame = 0
    const update = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (scrollRoot.scrollHeight > scrollRoot.clientHeight && scrollRoot.scrollTop + scrollRoot.clientHeight >= scrollRoot.scrollHeight - 2) { setActiveStep(4); return }
        const top = scrollRoot.getBoundingClientRect().top + (window.matchMedia('(min-width: 1024px)').matches ? 48 : 104)
        const current = sections.filter((section) => section.ref.current && section.ref.current.getBoundingClientRect().top <= top).at(-1)
        setActiveStep(current?.number ?? 1)
      })
    }
    scrollRoot.addEventListener('scroll', update, { passive: true })
    return () => { scrollRoot.removeEventListener('scroll', update); cancelAnimationFrame(frame) }
  }, [])

  function requestClose() {
    if (submitting.current) return
    if (dirty) setConfirmClose(true)
    else onClose()
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (submitting.current) return
    if (selected.length === 0) { setError('至少选择一个订阅源'); return }
    if (missingIds.length > 0) { setError('请取消已删除的订阅源，再保存配置'); return }
    submitting.current = true
    setSaving(true)
    setError(null)
    try {
      await onSave(input)
    } catch (err) {
      if (!(err instanceof Error && err.name === 'AbortError')) setError(errorMessage(err, '保存封装配置失败'))
    } finally {
      submitting.current = false
      setSaving(false)
    }
  }

  return (
    <Modal open size="editor" title={profile ? `编辑封装配置 · ${profile.name}` : '新建封装配置'} onClose={requestClose} footer={
      <>{error && <p role="alert" className="w-full break-words rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}{confirmClose ? <div className="w-full rounded-2xl border border-warn/25 bg-warn/10 p-3"><p role="alert" className="text-sm font-medium text-fg">当前更改尚未保存，确定放弃并关闭？</p><div className="mt-3 flex flex-wrap justify-end gap-2"><button ref={continueButton} type="button" className={btnPrimary} disabled={saving} onClick={() => setConfirmClose(false)}>继续编辑</button><button type="button" className={btnGhost} disabled={saving} onClick={onClose}>放弃修改并关闭</button></div></div> : <><span className="mr-auto text-xs text-fg/50">{saving ? '正在保存当前配置…' : dirty ? '有未保存的更改' : profile ? '尚未修改' : '新建配置'}</span><button type="button" className={btnGhost} disabled={saving} onClick={requestClose}>取消</button><button type="submit" form="subscription-profile-form" className={btnPrimary} disabled={saving}>{saving ? '保存中…' : '保存配置'}</button></>}</>
    }>
      <form ref={form} id="subscription-profile-form" className="min-h-full min-w-0 lg:grid lg:grid-cols-[12rem_minmax(0,1fr)] lg:items-start" onSubmit={(event) => void submit(event)}>
        <aside className="glass glass-pop sticky top-0 z-10 border-b border-line/10 p-2 lg:space-y-5 lg:rounded-none lg:border-0 lg:bg-transparent lg:p-4">
          <div className="hidden lg:block"><p className="flex items-center gap-2 text-sm font-semibold text-fg"><ListFilter className="size-4 text-brand-500" aria-hidden />封装工作区</p><p className="mt-2 text-xs leading-relaxed text-fg/50">选择来源、配置分流、检查输出，最后保存分享。</p></div>
          <nav aria-label="封装编辑步骤" className="grid grid-cols-4 gap-1 lg:grid-cols-1 lg:gap-2">{sections.map((section) => <button key={section.number} type="button" disabled={saving} aria-current={activeStep === section.number ? 'step' : undefined} className={`flex min-h-11 min-w-0 items-center justify-center gap-1 rounded-xl px-1 py-2 text-[11px] transition lg:justify-start lg:gap-2 lg:px-3 lg:text-xs ${activeStep === section.number ? 'bg-brand-500 text-white shadow-sm' : 'text-fg/60 hover:bg-line/10 hover:text-fg'}`} onClick={() => { setActiveStep(section.number); section.ref.current?.scrollIntoView({ block: 'start', behavior: 'instant' }) }}><span className={`flex size-4 shrink-0 items-center justify-center rounded-md text-[10px] lg:size-5 ${activeStep === section.number ? 'bg-white/20' : 'bg-line/10'}`}>{section.number}</span><span className="truncate">{section.label}</span><ChevronRight className="ml-auto hidden size-3.5 lg:block" aria-hidden /></button>)}</nav>
          <div className="hidden space-y-2 rounded-xl border border-line/10 p-3 text-xs text-fg/55 lg:block"><p>已选 <span className="font-medium text-fg">{selected.length}</span> 个订阅源</p><p><span className="font-medium text-fg">{input.rules.rules.length}</span> 条分流规则</p><p className="pt-1 text-[11px] leading-relaxed text-fg/40">更改仅在点击“保存配置”后生效。</p></div>
        </aside>
        <fieldset disabled={saving} className="min-w-0 space-y-4 p-3 disabled:opacity-60 sm:p-5 lg:border-l lg:border-line/10">
          <ProfileStep sectionRef={sourceSection} number={1} title="选择订阅源" hint="给配置命名，并选择需要合并的节点来源">
          <div className="grid gap-4 sm:grid-cols-2">
            <div><label htmlFor="subscription-profile-name" className={labelClass}>配置名称</label><input id="subscription-profile-name" className={fieldClass} value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} autoFocus placeholder="例如：日常网络" /></div>
            <div><label htmlFor="subscription-profile-note" className={labelClass}>备注</label><input id="subscription-profile-note" className={fieldClass} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} placeholder="这份配置的用途" /></div>
          </div>
          <fieldset className="rounded-2xl border border-line/15 p-3">
            <legend className="px-1 text-xs font-medium text-fg/80">选择订阅源 · 已选 {selected.length} 个</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {sources.map((source) => <label key={source.id} className={`${checkClass} min-w-0 rounded-xl bg-line/5 px-3 py-2`}><input type="checkbox" className="size-4 shrink-0 accent-brand-500" checked={selected.includes(source.id)} onChange={() => toggleSource(source.id)} /><span className="min-w-0"><span className="block break-words">{source.name}</span><span className="text-xs text-fg/45">{source.proxy_count} 个缓存节点{source.enabled ? '' : ' · 已暂停定时拉取'}</span></span></label>)}
              {missingIds.map((id) => <label key={id} className={`${checkClass} text-warn`}><input type="checkbox" checked onChange={() => toggleSource(id)} />已删除的订阅源 #{id}（取消选择）</label>)}
            </div>
            {sources.length === 0 && <p className="text-sm text-fg/55">还没有订阅源，请先添加。</p>}
          </fieldset>
          <details className="rounded-xl border border-line/15 p-3"><summary className="cursor-pointer text-xs font-medium text-fg/75">高级节点设置 · 筛选、重命名与去重</summary><div className="mt-4 min-w-0 space-y-4">
          <div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div><label htmlFor="subscription-profile-include" className={labelClass}>包含关键词</label><textarea id="subscription-profile-include" className={fieldClass} rows={3} value={include} onChange={(e) => setInclude(e.target.value)} placeholder="香港&#10;日本" /></div>
              <div><label htmlFor="subscription-profile-exclude" className={labelClass}>排除关键词</label><textarea id="subscription-profile-exclude" className={fieldClass} rows={3} value={exclude} onChange={(e) => setExclude(e.target.value)} placeholder="过期&#10;测试" /></div>
            </div>
            <p className={hintClass}>按节点名称匹配，一行一个关键词，作为普通文本处理。包含留空保留全部；排除优先。</p>
          </div>
          <fieldset>
            <legend className={labelClass}>协议筛选（不选则保留全部）</legend>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">{SUBSCRIPTION_PROTOCOLS.map((protocol) => <label key={protocol} className={`${checkClass} text-xs`}><input type="checkbox" className="size-3.5 accent-brand-500" checked={protocols.includes(protocol)} onChange={() => setProtocols((value) => value.includes(protocol) ? value.filter((item) => item !== protocol) : [...value, protocol])} />{protocol}</label>)}</div>
            <label htmlFor="subscription-profile-protocols" className={`${labelClass} mt-3`}>其他协议类型</label><input id="subscription-profile-protocols" className={fieldClass} value={customProtocols} onChange={(e) => setCustomProtocols(e.target.value)} placeholder="使用逗号分隔，例如：ssh, mieru" />
          </fieldset>
          <div><label htmlFor="subscription-profile-prefix" className={labelClass}>节点名称前缀</label><input id="subscription-profile-prefix" className={fieldClass} value={prefix} onChange={(e) => setPrefix(e.target.value)} maxLength={100} placeholder="可留空，例如：[日常] " /></div>
          <div>
            <label htmlFor="subscription-profile-source-position" className={labelClass}>订阅源名称位置</label>
            <select id="subscription-profile-source-position" className={fieldClass} value={sourcePosition} onChange={(event) => setSourcePosition(event.target.value as SourceNamePosition)} aria-describedby="subscription-profile-name-example">
              <option value="prepend">前置（{sourceNameExample(exampleSource, prefix, 'prepend')}）</option>
              <option value="append">后置（{sourceNameExample(exampleSource, prefix, 'append')}）</option>
              <option value="none">不显示</option>
            </select>
            <p id="subscription-profile-name-example" className={`${hintClass} break-words`} aria-live="polite">示例：{sourceNameExample(exampleSource, prefix, sourcePosition)}。每个节点使用其所属订阅源的名称。</p>
          </div>
          <label className={checkClass}><input type="checkbox" className="size-4 accent-brand-500" checked={deduplicate} onChange={(e) => setDeduplicate(e.target.checked)} />去除重复节点</label>
          </div></details>
          <ProxyGroups groups={groups} onChange={setGroups} onRename={renamePolicy}
            query={JSON.stringify({ source_ids: selected.filter(id => !missingIds.includes(id)), rules: {
              ...input.rules, rules: ['MATCH,PROXY'], groups: groups.map(group => ({ name: group.name, members: [] })),
            } })}
            cacheVersion={JSON.stringify(selected.map(id => {
              const source = sources.find(item => item.id === id)
              return [source?.name, source?.last_success_at, source?.last_error]
            }))} />
          </ProfileStep>
          <ProfileStep sectionRef={routingSection} number={2} title="配置分流规则" hint="选择预设、使用 AI 助手、导入 YAML，或直接编辑规则">
          <RoutingPresets rules={input.rules.rules} groupNames={groups.map(group => group.name)} onApply={next => {
            setRouting(next.join('\n'))
            return () => setRouting(routing)
          }} />
          <AIRulesAssistant currentRules={input.rules.rules} onApply={(rules) => setRouting(rules.join('\n'))} />
          <div><label htmlFor="subscription-profile-rules" className={labelClass}>自定义路由规则</label><textarea id="subscription-profile-rules" className={`${fieldClass} font-mono text-xs`} value={routing} onChange={(e) => setRouting(e.target.value)} rows={5} spellCheck={false} placeholder="MATCH,PROXY" /><p className={hintClass}>每行一条 Clash 规则，仅用于 YAML。可用策略为 {['PROXY', 'DIRECT', 'REJECT', ...groups.map(group => group.name)].join('、')}。留空使用 MATCH,PROXY。</p><RuleImport groupNames={groups.map(group => group.name)} existingRuleCount={splitRoutingRules(routing).length} onApply={(rules) => setRouting(rules.join('\n'))} /></div>
          </ProfileStep>
          <ProfileStep sectionRef={previewSection} number={3} title="检查规则与输出" hint="预览当前草稿，确认节点和规则是否符合预期">
          <DraftPreview input={input} missingSources={missingIds.length > 0} />
          </ProfileStep>
          <ProfileStep sectionRef={saveSection} number={4} title="保存封装" hint="保存后即可在配置卡片中复制订阅链接">
          <div className="flex flex-wrap gap-2 text-xs text-fg/65"><span className="rounded-lg bg-line/5 px-2.5 py-2">已选 {selected.length} 个订阅源</span><span className="rounded-lg bg-line/5 px-2.5 py-2">{input.rules.rules.length} 条分流规则</span><span className="rounded-lg bg-line/5 px-2.5 py-2">{deduplicate ? '节点自动去重' : '保留重复节点'}</span></div>
          <label className={checkClass}><input type="checkbox" className="size-4 accent-brand-500" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />启用分享链接</label>
          <p className={hintClass}>停用后分享链接不可访问，管理页面仍可预览。</p>
          </ProfileStep>
        </fieldset>
      </form>
    </Modal>
  )
}

function ProfileStep({ sectionRef, number, title, hint, children }: { sectionRef: RefObject<HTMLElement | null>; number: number; title: string; hint: string; children: ReactNode }) {
  return <section ref={sectionRef} className="min-w-0 scroll-mt-20 rounded-2xl border border-line/15 p-3 sm:p-4 lg:scroll-mt-5" aria-label={`${number}. ${title}`}>
    <div className="mb-4 flex items-start gap-2.5"><span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-brand-500/10 text-xs font-semibold text-brand-500" aria-hidden>{number}</span><div className="min-w-0"><h3 className="text-sm font-semibold text-fg">{title}</h3><p className="mt-1 text-xs leading-relaxed text-fg/50">{hint}</p></div></div>
    <div className="min-w-0 space-y-4">{children}</div>
  </section>
}
