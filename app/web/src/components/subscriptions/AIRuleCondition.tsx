import { useEffect, useRef, useState } from 'react'
import { btnGhost, btnPrimary, fieldClass, labelClass } from '../Modal.tsx'
import { errorMessage } from '../../lib/api.ts'
import { subscriptions, type AIRoutingConditions } from '../../lib/subscriptions.ts'

export function AIRuleCondition({ number, policy, capacity, onApply, onClose }: {
  number: number; policy: string; capacity: number; onApply: (conditions: string[]) => void; onClose: () => void
}) {
  const [prompt, setPrompt] = useState('')
  const [preview, setPreview] = useState<AIRoutingConditions | null>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])

  async function generate() {
    if (request.current || !prompt.trim()) return
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    setPreview(null)
    setError('')
    try {
      const result = await subscriptions.generateConditions(prompt, controller.signal)
      if (controller.signal.aborted) return
      if (result.conditions.some(condition => condition.length + 1 + policy.length > 1000)) setError('条件与分组名称合计过长，请缩短匹配条件')
      else { setPreview(result); setSelected(result.conditions) }
    } catch (err) {
      if (!controller.signal.aborted) setError(errorMessage(err, '生成条件失败，请重试'))
    } finally {
      if (!controller.signal.aborted) { request.current = null; setBusy(false) }
    }
  }

  return <section aria-label="AI 填写规则条件" className="w-full min-w-0 space-y-3 rounded-xl border border-brand-500/25 bg-brand-500/5 p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="break-all text-sm font-semibold">AI 填写 · #{number} · {policy}</h3>
      <a href="/settings/ai" target="_blank" rel="noopener noreferrer" className="text-xs text-brand-500 underline underline-offset-2">AI 配置<span className="sr-only">（新标签页）</span></a>
    </div>
    <label className="block"><span className={labelClass}>描述要匹配的流量</span>
      <textarea autoFocus rows={2} maxLength={8000} readOnly={busy} className={fieldClass} value={prompt}
        placeholder="例如：我想让美国主流 AI 服务的网页和 API 走这个分组"
        onChange={e => { setPrompt(e.target.value); setPreview(null); setError('') }} /></label>
    {error && <p role="alert" className="break-words text-sm text-danger">{error}</p>}
    {preview && <div className="space-y-2">
      <p role="status" className="whitespace-pre-wrap break-words text-sm text-fg/75">{preview.summary}</p>
      {preview.conditions.length > 0 && <fieldset><legend className={labelClass}>条件预览 · 已选 {selected.length} / {preview.conditions.length}</legend>
        <div className="max-h-64 space-y-1 overflow-auto">{preview.conditions.map(condition =>
          <label key={condition} className="flex items-start gap-2 rounded-lg bg-line/5 px-3 py-2 text-sm">
            <input type="checkbox" className="mt-1 shrink-0" checked={selected.includes(condition)}
              onChange={e => setSelected(e.target.checked ? [...selected, condition] : selected.filter(item => item !== condition))} />
            <code className="break-all">{condition}</code></label>)}</div>
      </fieldset>}
      {selected.length > 1 && <p className="text-xs text-fg/65">第一条填入 #{number}，其余依次插在下方，均使用「{policy}」分组。</p>}
      {selected.length > capacity && <p role="alert" className="text-sm text-danger">当前位置最多可填入 {capacity} 条，请减少勾选数量。</p>}
    </div>}
    <div className="flex flex-wrap gap-2">
      {!!preview?.conditions.length && <button type="button" className={btnPrimary} disabled={!selected.length || selected.length > capacity}
        onClick={() => onApply(preview.conditions.filter(condition => selected.includes(condition)))}>
        {selected.length > 1 ? `填入 ${selected.length} 条规则` : '填入当前行'}</button>}
      <button type="button" className={preview ? btnGhost : btnPrimary} disabled={busy || !prompt.trim()} onClick={() => void generate()}>
        {busy ? '正在生成…' : preview ? '重新生成' : '生成条件'}</button>
      <button type="button" className={btnGhost} onClick={onClose}>取消</button>
    </div>
  </section>
}
