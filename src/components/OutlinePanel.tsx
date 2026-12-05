import { useEffect, useState } from 'react'

export async function copyOutlineText(outline: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(outline)
    return true
  } catch {
    return false
  }
}

export function downloadOutline(outline: string) {
  const blob = new Blob([outline], { type: 'text/markdown;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `thought-outline-${new Date().toISOString().slice(0, 10)}.md`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 4000)
}

type Props = {
  outline: string
}

export default function OutlinePanel({ outline }: Props) {
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    setCopied(false)
  }, [outline])

  const copy = async () => {
    const ok = await copyOutlineText(outline)
    setCopied(ok)
    if (ok) window.setTimeout(() => setCopied(false), 2000)
  }

  const hasOutline = outline.trim().length > 0

  return (
    <aside className="outline-panel" aria-label="Outline of your ideas">
      <div className="outline-panel-head">
        <h2>Outline</h2>
        <span>{hasOutline ? 'live' : 'empty'}</span>
      </div>

      {hasOutline ? (
        <pre className="outline-body">{outline}</pre>
      ) : (
        <p className="outline-empty">
          Talk for a few seconds and this fills in. This is the part you keep — the map is just how you check it.
        </p>
      )}

      <div className="outline-actions">
        <button type="button" className="ghost" onClick={copy} disabled={!hasOutline}>
          {copied ? 'Copied' : 'Copy'}
        </button>
        <button type="button" className="ghost" onClick={() => downloadOutline(outline)} disabled={!hasOutline}>
          Download .md
        </button>
      </div>
    </aside>
  )
}
