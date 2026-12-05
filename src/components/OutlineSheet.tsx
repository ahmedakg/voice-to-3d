import { useEffect, useState } from 'react'
import { copyOutlineText, downloadOutline } from './OutlinePanel'

type Props = {
  open: boolean
  outline: string
  onClose: () => void
}

export default function OutlineSheet({ open, outline, onClose }: Props) {
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    setCopied(false)
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  const copy = async () => {
    const ok = await copyOutlineText(outline)
    setCopied(ok)
    if (ok) window.setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Linear outline of your ideas"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="sheet-head">
          <div>
            <h2>Your outline</h2>
            <p>Follows the map from the anchor, then lists parked and unlinked ideas.</p>
          </div>
          <button type="button" className="ghost" onClick={onClose} aria-label="Close outline">
            Close
          </button>
        </div>

        <pre className="sheet-body">{outline}</pre>

        <div className="sheet-actions">
          <button type="button" className="ghost" onClick={copy}>
            {copied ? 'Copied' : 'Copy text'}
          </button>
          <button type="button" className="primary" onClick={() => downloadOutline(outline)}>
            Download .md
          </button>
        </div>
      </div>
    </div>
  )
}
