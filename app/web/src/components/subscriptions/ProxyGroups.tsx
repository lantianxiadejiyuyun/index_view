import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { DndContext, DragOverlay, MouseSensor, TouchSensor, pointerWithin, useDraggable, useDroppable, useSensor, useSensors } from '@dnd-kit/core'
import { Check, GripVertical, Pencil, Plus, Search, Trash2, X } from 'lucide-react'
import { btnGhost, fieldClass } from '../Modal.tsx'
import { errorMessage } from '../../lib/api.ts'
import { subscriptions, updateGroupReferences, type GroupNode, type ProxyGroup, type UsageGroup } from '../../lib/subscriptions.ts'
import { browseNodes, buildNodeDirectory, nodeCategories, type Category, type DirectoryNode } from '../../lib/node-directory.ts'

const reserved = ['PROXY', 'DIRECT', 'REJECT', 'REJECT-DROP', 'PASS', 'COMPATIBLE', 'GLOBAL']
const smallButton = `${btnGhost} px-2 py-1 text-xs`
const pool = ''
type Picked = { id: string; from: string }

function NodeTile({ item, from, selected, onSelect }: {
  item: DirectoryNode; from: string; selected: boolean; onSelect: (picked: Picked) => void
}) {
  const { node, region } = item
  const picked = { id: node.id, from }
  const drag = useDraggable({ id: JSON.stringify([from, node.id]), data: picked })
  return <button type="button" ref={drag.setNodeRef} {...drag.attributes} {...drag.listeners}
    aria-pressed={selected} title={node.name} onClick={() => onSelect(picked)}
    className={`flex min-h-14 min-w-0 cursor-grab select-none items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition-colors active:cursor-grabbing ${selected ? 'border-brand-500 bg-brand-500/10' : 'border-line/15 bg-surface/65 hover:border-brand-500/55'} ${drag.isDragging ? 'opacity-40' : ''}`}>
    <span className="min-w-0"><span className="line-clamp-2 text-sm leading-snug font-medium [overflow-wrap:anywhere]">{node.name}</span>
      <span className="mt-1 block text-xs text-fg/60">{node.type.toUpperCase()}{node.id !== 'DIRECT' && ` · ${region}`}</span></span>
    {selected ? <Check className="size-4 shrink-0 text-brand-500" aria-hidden /> : <GripVertical className="size-3.5 shrink-0 text-fg/35" aria-hidden />}
  </button>
}

function Panel({ name, nodes, total = nodes.length, filterKey = '', controls, picked, onSelect, onAssign, empty }: {
  name: string; nodes: DirectoryNode[]; total?: number; filterKey?: string; controls?: ReactNode; picked: Picked | null
  onSelect: (picked: Picked) => void; onAssign: (picked: Picked, target: string) => void; empty: string
}) {
  const drop = useDroppable({ id: `group:${name}`, data: { name } })
  const [page, setPage] = useState({ filterKey, limit: 48 })
  const limit = page.filterKey === filterKey ? page.limit : 48
  return <section ref={drop.setNodeRef} aria-label={name || '全部节点'} data-drop-active={drop.isOver || undefined}
    className={`min-w-0 rounded-2xl border p-3 sm:p-4 ${drop.isOver ? 'border-brand-500 bg-brand-500/10' : 'border-line/15 bg-line/[.025]'}`}>
    <div className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1">
      <h4 className="min-w-0 break-words text-base font-semibold [overflow-wrap:anywhere]">{name || '全部节点'}</h4>
      <span className="text-xs tabular-nums text-fg/55">{nodes.length === total ? total : `${nodes.length} / ${total}`}</span>
      {controls && <div className="ml-auto flex shrink-0 gap-1">{controls}</div>}
    </div>
    {picked && picked.from !== name && <button type="button" className={`${smallButton} mb-2`} onClick={() => onAssign(picked, name)}>
      {name ? picked.from ? '移到此组' : '加入此组' : '移出原分组'}
    </button>}
    <div className={`grid grid-cols-[repeat(auto-fill,minmax(min(13rem,100%),1fr))] content-start gap-2 overflow-y-auto p-0.5 ${name ? 'max-h-72' : 'max-h-[min(60dvh,38rem)]'}`}>
      {nodes.slice(0, limit).map(item => <NodeTile key={item.node.id} item={item} from={name} selected={picked?.id === item.node.id && picked.from === name} onSelect={onSelect} />)}
    </div>
    {!nodes.length && <p className="rounded-xl border border-dashed border-line/20 px-3 py-5 text-center text-sm text-fg/55">{total ? '没有匹配的节点' : empty}</p>}
    {nodes.length > limit && <button type="button" className={`${smallButton} mt-3`} onClick={() => setPage({ filterKey, limit: limit + 48 })}>显示更多（余 {nodes.length - limit}）</button>}
  </section>
}

export const ProxyGroups = memo(function ProxyGroups({ groups, query, cacheVersion, onChange, onRename, onEditRules }: {
  groups: ProxyGroup[]; query: string; cacheVersion: string
  onChange: (groups: ProxyGroup[]) => void; onRename: (oldName: string, newName: string) => void
  onEditRules?: (name: string) => void
}) {
  const [{ nodes, usage_group: usage }, setCatalog] = useState<{ nodes: GroupNode[]; usage_group: UsageGroup | null }>({ nodes: [], usage_group: null })
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [retry, setRetry] = useState(0)
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState<Category>('region')
  const [choice, setChoice] = useState<{ value: string; label: string } | null>(null)
  const searchField = useRef<HTMLInputElement>(null)
  const nameField = useRef<HTMLInputElement>(null)
  const [groupName, setGroupName] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [nameError, setNameError] = useState('')
  const [picked, setPicked] = useState<Picked | null>(null)
  const [dragging, setDragging] = useState<Picked | null>(null)
  const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }))

  useEffect(() => {
    const controller = new AbortController()
    const input = JSON.parse(query) as Parameters<typeof subscriptions.groupNodes>[0]
    setCatalog({ nodes: [], usage_group: null })
    setPicked(null)
    setLoadError('')
    setLoading(input.source_ids.length > 0)
    if (!input.source_ids.length) return
    const timer = window.setTimeout(async () => {
      try {
        const result = await subscriptions.groupNodes(input, controller.signal)
        if (!controller.signal.aborted) setCatalog(result)
      } catch (error) {
        if (!controller.signal.aborted) setLoadError(errorMessage(error, '读取缓存节点失败'))
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }, 150)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [query, cacheVersion, retry])

  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      if (event.key !== '/' || event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey ||
        (event.target instanceof Element && event.target.closest('input,textarea,select,[contenteditable="true"]'))) return
      const dialogs = document.querySelectorAll('[role="dialog"]')
      if (dialogs.length && !dialogs[dialogs.length - 1]?.contains(searchField.current)) return
      if (searchField.current?.matches(':enabled')) { event.preventDefault(); searchField.current.focus() }
    }
    window.addEventListener('keydown', focusSearch)
    return () => window.removeEventListener('keydown', focusSearch)
  }, [])
  const { byId, catalog, members } = useMemo(() => buildNodeDirectory(nodes, groups), [nodes, groups])
  const filterKey = JSON.stringify([search, category, choice?.value])
  const { matches, choices, total } = useMemo(() => browseNodes(catalog, search, category, choice?.value ?? ''), [catalog, search, category, choice])
  const options = choice && !choices.some(option => option.value === choice.value) ? [...choices, { ...choice, count: 0 }] : choices
  const canonical = (id: string) => byId.get(id)?.id ?? id
  function assign(item: Picked, target: string) {
    setPicked(null)
    if (item.from === target) return
    const id = canonical(item.id)
    onChange(groups.map(group => {
      if (group.name === item.from) return { ...group, members: group.members.filter(member => canonical(member) !== id) }
      if (group.name === target && !group.members.some(member => canonical(member) === id)) return { ...group, members: [...group.members, id] }
      return group
    }))
  }
  function saveName() {
    const name = groupName.trim()
    if (!editing && groups.length >= 100) { setNameError('每份配置最多支持 100 个代理分组。'); return }
    if (!name || /[,\u0000-\u001f\u007f]/.test(name) || reserved.includes(name) || groups.some(group => group.name === name && name !== editing)) {
      setNameError('请输入唯一的分组名称，避开内置策略名、逗号和控制字符。')
      return
    }
    if (editing) {
      onChange(updateGroupReferences(groups.map(group => group.name === editing ? { ...group, name } : group), editing, name))
      onRename(editing, name)
    } else onChange([...groups, { name, members: [] }])
    resetName()
  }
  function resetName() { setGroupName(''); setEditing(null); setNameError('') }
  function remove(name: string) {
    if (!window.confirm(`删除分组「${name}」？引用此组的分流规则将改用 PROXY。`)) return
    onChange(updateGroupReferences(groups.filter(group => group.name !== name), name))
    onRename(name, 'PROXY')
    if (picked?.from === name) setPicked(null)
    if (editing === name) resetName()
  }
  const onSelect = (item: Picked) => setPicked(picked?.id === item.id && picked.from === item.from ? null : item)
  function clearCatalogSelection() { setPicked(current => current?.from === pool ? null : current) }
  const panelProps = { picked, onAssign: assign, onSelect }
  return <section className="@container min-w-0 space-y-5" aria-label="代理分组">
    <div><h3 className="text-xl font-semibold tracking-tight">代理分组</h3>
      <p className="mt-1.5 text-sm leading-relaxed text-fg/65">拖动或点选节点加入分组。组间拖动可移动节点，拖回全部节点可移出原组。</p></div>
    {loadError && <p role="alert" className="text-xs text-danger">{loadError} <button type="button" className="underline" onClick={() => setRetry(retry + 1)}>重试</button></p>}
    {loading && <p role="status" className="text-xs text-fg/55">正在读取缓存节点…</p>}
    <DndContext sensors={sensors} collisionDetection={pointerWithin} onDragStart={({ active }) => { setPicked(null); setDragging(active.data.current as Picked) }}
      onDragCancel={() => setDragging(null)} onDragEnd={({ active, over }) => {
        setDragging(null)
        if (typeof over?.data.current?.name === 'string') assign(active.data.current as Picked, over.data.current.name)
      }}>
        {usage && <section aria-label={usage.name} className="min-w-0 rounded-2xl bg-line/5 px-4 py-3">
          <h4 className="mb-2 text-sm font-semibold">{usage.name}</h4>
          <div className="max-h-48 divide-y divide-line/10 overflow-y-auto">{usage.sources.map(source => <div key={source.id} className="grid min-w-0 gap-2 py-2 @min-[40rem]:grid-cols-[minmax(8rem,1fr)_3fr] @min-[40rem]:items-center">
            <h5 className="break-words text-sm font-medium text-fg/75">{source.name}</h5>
            <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(8rem,100%),1fr))] gap-2">{source.fields.map(field => <div key={field.label}>
              <dt className="text-xs text-fg/60">{field.label}</dt>
              <dd className="mt-0.5 text-sm font-medium tabular-nums">{field.value}</dd>
            </div>)}</dl>
          </div>)}</div>
        </section>}
      <div className="space-y-3 rounded-2xl bg-line/[.035] p-3 sm:p-4">
        <div className="grid gap-2 @min-[34rem]:grid-cols-[minmax(0,1fr)_10rem]">
          <div className="relative">
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-fg/55" />
            <input ref={searchField} type="search" aria-label="搜索节点" className={`${fieldClass} min-h-12 bg-surface/65 pr-12 pl-10 [&::-webkit-search-cancel-button]:hidden`}
              value={search} placeholder="在全部节点中搜索" onChange={e => { setSearch(e.target.value); clearCatalogSelection() }}
              onKeyDown={e => {
                if (e.nativeEvent.isComposing) return
                if (e.key === 'Enter') e.preventDefault()
                if (e.key === 'Escape' && search) { e.preventDefault(); e.stopPropagation(); setSearch('') }
              }} />
            {search ? <button type="button" aria-label="清空搜索" className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-fg/60" onClick={() => { setSearch(''); searchField.current?.focus() }}><X className="size-4" /></button> :
              <kbd aria-hidden className="pointer-events-none absolute top-1/2 right-3 hidden -translate-y-1/2 rounded border border-line/20 px-1.5 text-xs text-fg/55 sm:block">/</kbd>}
          </div>
          <select aria-label="节点分类方式" className={fieldClass} value={category} onChange={e => { setCategory(e.target.value as Category); setChoice(null); clearCatalogSelection() }}>
            {Object.entries(nodeCategories).map(([value, label]) => <option key={value} value={value}>按{label}查看</option>)}
          </select>
        </div>
        <div className="flex max-h-36 flex-wrap items-center gap-1.5 overflow-y-auto p-0.5" role="group" aria-label={`${nodeCategories[category]}分类`}>
          {[{ value: '', label: '全部', count: total }, ...options].map(option => {
            const active = option.value === (choice?.value ?? '')
            const label = category === 'source' && options.some(other => other.value !== option.value && other.label === option.label) ? `${option.label} (#${option.value})` : option.label
            return <button key={option.value} type="button" aria-pressed={active}
              className={`min-h-9 max-w-full rounded-full border px-3 py-1 text-sm [overflow-wrap:anywhere] ${active ? 'border-brand-500/40 bg-brand-500/10 font-medium text-fg' : 'border-line/15 text-fg/70 hover:border-brand-500/50'}`}
              onClick={() => { setChoice(option.value ? option : null); clearCatalogSelection() }}>{label} <span className="ml-1 text-xs tabular-nums opacity-70">{option.count}</span></button>
          })}
        </div>
        {(search || choice) && <div className="flex items-center justify-between gap-3 text-xs text-fg/65">
          <span role="status">匹配 {matches.length} 个节点</span>
          <button type="button" className="px-2 py-1 underline" onClick={() => { setSearch(''); setChoice(null); clearCatalogSelection() }}>清除筛选</button>
        </div>}
      </div>
      <div className="grid min-w-0 items-start gap-5 @min-[46rem]:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <Panel {...panelProps} name={pool} nodes={matches} total={catalog.length} filterKey={filterKey} empty="选择并拉取订阅源后可分配节点" />
        <div className="min-w-0 space-y-3">
        <h4 className="text-base font-semibold">我的分组 <span className="ml-1 text-xs font-normal text-fg/55">{groups.length}</span></h4>
        <div className="flex flex-wrap items-center gap-2">
          <input ref={nameField} aria-label="分组名称" maxLength={100} className={`${fieldClass} min-w-32 flex-1`} placeholder="输入分组名称" value={groupName}
            onChange={e => { setGroupName(e.target.value); setNameError('') }} onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); saveName() } }} />
          <button type="button" className={smallButton} disabled={!groupName.trim()} onClick={saveName}>{editing ? '确认改名' : <><Plus className="mr-1 inline size-4" aria-hidden />新建分组</>}</button>
          {editing && <button type="button" className={smallButton} onClick={resetName}>取消改名</button>}
        </div>
        {nameError && <p role="alert" className="text-xs text-danger">{nameError}</p>}
        {groups.map(group => {
          return <Panel key={group.name} {...panelProps} name={group.name} nodes={members.get(group.name)!} empty="拖入节点 · 空组导出时使用 REJECT" controls={<>
            {onEditRules && <button type="button" className={smallButton} aria-label={`编辑分组规则 ${group.name}`} onClick={() => onEditRules(group.name)}>规则</button>}
            <button type="button" className={smallButton} aria-label={`重命名分组 ${group.name}`} onClick={() => { setEditing(group.name); setGroupName(group.name); setNameError(''); nameField.current?.focus() }}><Pencil className="size-3.5" aria-hidden /></button>
            <button type="button" className={smallButton} aria-label={`删除分组 ${group.name}`} onClick={() => remove(group.name)}><Trash2 className="size-3" aria-hidden /></button>
          </>} />
        })}
        </div>
      </div>
      <DragOverlay dropAnimation={null}>{dragging && <div className="truncate rounded-lg bg-brand-500 px-3 py-2 text-xs text-white shadow-lg">{byId.get(dragging.id)?.name ?? '暂不可用节点'}</div>}</DragOverlay>
    </DndContext>
    {!loading && !loadError && !nodes.length && <p className="text-xs text-fg/55">当前没有可分配的代理节点，请检查订阅源缓存与节点筛选条件。</p>}
  </section>
})
