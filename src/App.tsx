import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import GraphViewer from './components/GraphViewer'
import OutlineSheet from './components/OutlineSheet'
import { applyEdits, compileThoughts, type RetractedIdea } from './lib/compiler'
import { classifySpeechError, shouldRetrySpeech } from './lib/speech'
import { buildOutline } from './lib/outline'
import { clearSession, loadSession, saveSession, type SavedSession } from './lib/store'
import type { ClarifyingQuestion, Edits, IdeaGraph, Role } from './lib/types'
import { EMPTY_EDITS, ROLE_LABEL, ROLES, SCHEMA_VERSION } from './lib/types'

type SpeechEvent = {
  resultIndex: number
  results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>
}

type SpeechRecognitionLike = {
  lang: string
  continuous: boolean
  interimResults: boolean
  start: () => void
  stop: () => void
  abort: () => void
  onresult: ((event: SpeechEvent) => void) | null
  onend: (() => void) | null
  onerror: ((event: { error: string }) => void) | null
}

type SpeechCtor = new () => SpeechRecognitionLike

function getSpeechCtor(): SpeechCtor | null {
  if (typeof window === 'undefined') return null
  const scope = window as unknown as { SpeechRecognition?: SpeechCtor; webkitSpeechRecognition?: SpeechCtor }
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null
}

const EMPTY_GRAPH: IdeaGraph = { schemaVersion: SCHEMA_VERSION, nodes: [], edges: [] }

function formatClock(seconds: number) {
  const mins = Math.floor(seconds / 60)
  const secs = seconds % 60
  return `${mins}:${secs.toString().padStart(2, '0')}`
}

function timeAgo(timestamp: number) {
  const minutes = Math.round((Date.now() - timestamp) / 60000)
  if (minutes < 1) return 'moments ago'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  return new Date(timestamp).toLocaleDateString()
}

export default function App() {
  const [transcript, setTranscript] = useState('')
  const [graph, setGraph] = useState<IdeaGraph | null>(null)
  const [question, setQuestion] = useState<ClarifyingQuestion | null>(null)
  const [asked, setAsked] = useState<string[]>([])
  const [edits, setEdits] = useState<Edits>(EMPTY_EDITS)
  const [restoredSpans, setRestoredSpans] = useState<string[]>([])
  const [retracted, setRetracted] = useState<RetractedIdea[]>([])
  const [hidden, setHidden] = useState<{ id: string; label: string }[]>([])
  const [focusId, setFocusId] = useState<string | null>(null)
  const [listening, setListening] = useState(false)
  const [interim, setInterim] = useState('')
  const [error, setError] = useState('')
  const [tooShort, setTooShort] = useState(false)
  const [saved, setSaved] = useState<SavedSession | null>(null)
  const [booting, setBooting] = useState(true)
  const [outlineOpen, setOutlineOpen] = useState(false)
  const [resetSignal, setResetSignal] = useState(0)
  const [elapsed, setElapsed] = useState(0)
  const [reducedMotion, setReducedMotion] = useState(false)

  const speechCtor = useMemo(getSpeechCtor, [])
  const micSupported = Boolean(speechCtor)

  const graphRef = useRef<IdeaGraph | null>(graph)
  const questionRef = useRef<ClarifyingQuestion | null>(question)
  const askedRef = useRef<string[]>(asked)
  const editsRef = useRef<Edits>(edits)
  const restoredRef = useRef<string[]>(restoredSpans)
  const recRef = useRef<SpeechRecognitionLike | null>(null)
  const wantMicRef = useRef(false)
  const restartTimerRef = useRef<number | undefined>(undefined)
  const errorStreakRef = useRef(0)
  const startedAtRef = useRef(0)
  const transcriptBoxRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    graphRef.current = graph
  }, [graph])
  useEffect(() => {
    questionRef.current = question
  }, [question])
  useEffect(() => {
    askedRef.current = asked
  }, [asked])
  useEffect(() => {
    editsRef.current = edits
  }, [edits])
  useEffect(() => {
    restoredRef.current = restoredSpans
  }, [restoredSpans])

  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    setReducedMotion(query.matches)
    const handler = () => setReducedMotion(query.matches)
    query.addEventListener('change', handler)
    return () => query.removeEventListener('change', handler)
  }, [])

  // Restore a previous session instead of silently showing an empty map.
  useEffect(() => {
    let cancelled = false
    loadSession().then((session) => {
      if (cancelled) return
      setSaved(session && session.transcript.trim() ? session : null)
      setBooting(false)
    })
    return () => {
      cancelled = true
    }
  }, [])

  // Compile on pauses, not on every word.
  useEffect(() => {
    if (booting || saved) return
    const text = transcript.trim()
    if (!text) {
      setGraph(null)
      setQuestion(null)
      setTooShort(false)
      return
    }

    const timer = window.setTimeout(() => {
      const result = compileThoughts(text, graphRef.current, { restoredSpans: restoredRef.current })
      const next = applyEdits(result.graph, editsRef.current)
      graphRef.current = next
      setGraph(next)
      setRetracted(result.retracted)
      setTooShort(result.tooShort)

      const candidate = result.question
      const stillThere = candidate ? next.nodes.some((node) => node.id === candidate.fromId) : false
      if (candidate && stillThere && !askedRef.current.includes(candidate.id)) setQuestion(candidate)
      else setQuestion(null)
    }, 1200)

    return () => window.clearTimeout(timer)
  }, [transcript, restoredSpans, booting, saved])

  // Autosave the transcript and graph after every compile.
  useEffect(() => {
    if (booting || saved || !transcript.trim()) return
    const timer = window.setTimeout(() => {
      void saveSession({
        schemaVersion: SCHEMA_VERSION,
        transcript,
        graph: graph ?? EMPTY_GRAPH,
        edits,
        askedQuestions: asked,
        restoredSpans,
        savedAt: Date.now(),
      })
    }, 600)
    return () => window.clearTimeout(timer)
  }, [transcript, graph, edits, asked, restoredSpans, booting, saved])

  // Drop a stale selection when the graph is recompiled.
  useEffect(() => {
    if (focusId && graph && !graph.nodes.some((node) => node.id === focusId)) setFocusId(null)
  }, [graph, focusId])

  useEffect(() => {
    if (!listening) return
    const timer = window.setInterval(() => {
      setElapsed(Math.floor((Date.now() - startedAtRef.current) / 1000))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [listening])

  useEffect(() => {
    return () => {
      wantMicRef.current = false
      window.clearTimeout(restartTimerRef.current)
      recRef.current?.abort()
    }
  }, [])

  const dismissQuestion = useCallback(() => {
    setQuestion((current) => {
      if (current) setAsked((prev) => (prev.includes(current.id) ? prev : [...prev, current.id]))
      return null
    })
  }, [])

  const answerQuestion = useCallback(
    (optionId: string) => {
      const current = questionRef.current
      if (!current) return
      setAsked((prev) => (prev.includes(current.id) ? prev : [...prev, current.id]))

      if (current.kind === 'attach' && optionId === 'attach') {
        const nextEdits: Edits = {
          ...editsRef.current,
          attach: [...editsRef.current.attach, [current.toId, current.fromId]],
        }
        editsRef.current = nextEdits
        setEdits(nextEdits)
        setGraph((previous) => (previous ? applyEdits(previous, nextEdits) : previous))
      } else if (current.kind === 'merge' && optionId === 'merge') {
        const nextEdits: Edits = {
          ...editsRef.current,
          merge: [...editsRef.current.merge, [current.fromId, current.toId]],
        }
        editsRef.current = nextEdits
        setEdits(nextEdits)
        setGraph((previous) => (previous ? applyEdits(previous, nextEdits) : previous))
        setFocusId(null)
      }

      setQuestion(null)
    },
    [],
  )

  const appendSpeech = useCallback((text: string) => {
    const clean = text.replace(/\s+/g, ' ').trim()
    if (!clean) return
    setTranscript((previous) => {
      if (!previous.trim()) return clean
      return `${previous.replace(/\s+$/, '')} ${clean}`
    })
  }, [])

  /** Voice answers count as a reply to the single question, not as new content. */
  const tryVoiceAnswer = useCallback((text: string): boolean => {
    const current = questionRef.current
    if (!current) return false
    const lower = text.toLowerCase()
    if (/(keep it separate|keep separate|two separate|its own idea|separate idea|separate)/.test(lower)) {
      answerQuestion('separate')
      return true
    }
    if (/(attach|link it|put it under|fold it|one idea|merge)/.test(lower)) {
      answerQuestion(current.kind === 'merge' ? 'merge' : 'attach')
      return true
    }
    return false
  }, [answerQuestion])

  const startListening = useCallback(() => {
    if (!speechCtor) return

    window.clearTimeout(restartTimerRef.current)
    errorStreakRef.current = 0
    recRef.current?.abort()

    const recognizer = new speechCtor()
    recognizer.lang = 'en-US'
    recognizer.continuous = true
    recognizer.interimResults = true

    recognizer.onresult = (event) => {
      errorStreakRef.current = 0
      setError('')
      let finalText = ''
      let interimText = ''
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i]
        if (result.isFinal) finalText += `${result[0].transcript} `
        else interimText += result[0].transcript
      }
      setInterim(interimText.trim())
      if (finalText.trim() && !tryVoiceAnswer(finalText)) appendSpeech(finalText)
    }

    recognizer.onerror = (event) => {
      const kind = classifySpeechError(event.error)
      if (kind === 'ignore') return

      if (kind === 'fatal') {
        wantMicRef.current = false
        setListening(false)
        setError(
          event.error === 'audio-capture'
            ? 'No microphone was found. Connect one, or type instead.'
            : 'Microphone access was blocked. Allow it in the browser, or type instead.',
        )
        return
      }

      errorStreakRef.current += 1
      if (!shouldRetrySpeech(kind, errorStreakRef.current)) {
        wantMicRef.current = false
        setListening(false)
        setError('Speech recognition keeps failing in this browser. Your words are kept — type instead, or press start to try again.')
      } else {
        setError('Speech recognition hiccup — retrying…')
      }
    }

    recognizer.onend = () => {
      setInterim('')
      if (!wantMicRef.current || !shouldRetrySpeech('retry', errorStreakRef.current)) {
        setListening(false)
        return
      }

      window.clearTimeout(restartTimerRef.current)
      const delay = 250 + errorStreakRef.current * 400
      restartTimerRef.current = window.setTimeout(() => {
        if (!wantMicRef.current) return
        try {
          recognizer.start()
        } catch {
          wantMicRef.current = false
          setListening(false)
        }
      }, delay)
    }

    recRef.current = recognizer
    wantMicRef.current = true
    startedAtRef.current = Date.now()
    setElapsed(0)
    setError('')
    try {
      recognizer.start()
      setListening(true)
    } catch {
      wantMicRef.current = false
      setError('Could not start the microphone. Try again, or type instead.')
    }
  }, [appendSpeech, speechCtor, tryVoiceAnswer])

  const stopListening = useCallback(() => {
    wantMicRef.current = false
    window.clearTimeout(restartTimerRef.current)
    try {
      recRef.current?.stop()
    } catch {
      /* already stopped */
    }
    setListening(false)
    setInterim('')
  }, [])

  const focusTranscript = useCallback(() => transcriptBoxRef.current?.focus(), [])

  const startFresh = useCallback(() => {
    stopListening()
    setTranscript('')
    setGraph(null)
    setQuestion(null)
    setAsked([])
    setEdits(EMPTY_EDITS)
    setRestoredSpans([])
    setRetracted([])
    setHidden([])
    setFocusId(null)
    setError('')
    setTooShort(false)
    setSaved(null)
    setElapsed(0)
    void clearSession()
  }, [stopListening])

  const continueSession = useCallback(() => {
    if (!saved) return
    setTranscript(saved.transcript)
    setGraph(saved.graph)
    setEdits(saved.edits)
    setAsked(saved.askedQuestions)
    setRestoredSpans(saved.restoredSpans)
    setHidden([])
    setSaved(null)
  }, [saved])

  /** Rebuild from the transcript so a restored idea comes back with its current shape. */
  const recompileWith = useCallback(
    (nextEdits: Edits) => {
      editsRef.current = nextEdits
      setEdits(nextEdits)
      const text = transcript.trim()
      if (!text) return
      const result = compileThoughts(text, graphRef.current, { restoredSpans: restoredRef.current })
      const next = applyEdits(result.graph, nextEdits)
      graphRef.current = next
      setGraph(next)
    },
    [transcript],
  )

  const hideIdea = useCallback((id: string) => {
    const label = graphRef.current?.nodes.find((node) => node.id === id)?.label ?? 'that idea'
    const nextEdits: Edits = { ...editsRef.current, hide: [...editsRef.current.hide, id] }
    editsRef.current = nextEdits
    setEdits(nextEdits)
    setHidden((previous) => [...previous, { id, label }])
    setGraph((previous) => (previous ? applyEdits(previous, nextEdits) : previous))
    setFocusId(null)
  }, [])

  const undoHide = useCallback(() => {
    const last = hidden[hidden.length - 1]
    if (!last) return
    setHidden((previous) => previous.slice(0, -1))
    recompileWith({ ...editsRef.current, hide: editsRef.current.hide.filter((id) => id !== last.id) })
    setFocusId(last.id)
  }, [hidden, recompileWith])

  const restoreHidden = useCallback(() => {
    setHidden([])
    recompileWith({ ...editsRef.current, hide: [] })
    setFocusId(null)
  }, [recompileWith])

  const undoRetraction = useCallback(() => {
    const last = retracted[retracted.length - 1]
    if (!last) return
    setRestoredSpans((previous) => [...previous, last.raw])
    setRetracted((previous) => previous.slice(0, -1))
  }, [retracted])

  const handleSettled = useCallback((positions: Record<string, { x: number; y: number; z: number }>) => {
    setGraph((previous) => {
      if (!previous) return previous
      let changed = false
      const nodes = previous.nodes.map((node) => {
        const pos = positions[node.id]
        if (!pos) return node
        if (node.pos && Math.abs(node.pos.x - pos.x) < 0.03 && Math.abs(node.pos.y - pos.y) < 0.03 && Math.abs(node.pos.z - pos.z) < 0.03) {
          return node
        }
        changed = true
        return { ...node, pos: { x: pos.x, y: pos.y, z: pos.z, pinned: true } }
      })
      return changed ? { ...previous, nodes } : previous
    })
  }, [])

  const counts = useMemo(() => {
    const base = Object.fromEntries(ROLES.map((role) => [role, 0])) as Record<Role, number>
    for (const node of graph?.nodes ?? []) base[node.role] += 1
    return base
  }, [graph])

  const outline = useMemo(() => (graph ? buildOutline(graph) : ''), [graph])
  const nodeCount = graph?.nodes.length ?? 0
  const selected = graph?.nodes.find((node) => node.id === focusId) ?? null
  const hasIdeas = nodeCount > 0

  if (booting) {
    return <div className="boot">Opening your space…</div>
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true" />
          <div>
            <h1>Thought Builder</h1>
            <p>Speak freely. See the shape of it.</p>
          </div>
        </div>
        <div className="topbar-actions">
          <span className="badge">on-device · saved locally</span>
          <button type="button" className="ghost" onClick={startFresh}>
            New session
          </button>
          <button
            type="button"
            className="primary"
            onClick={() => setOutlineOpen(true)}
            disabled={!hasIdeas}
          >
            Export outline
          </button>
        </div>
      </header>

      <main className="layout">
        <aside className="panel">
          <section className="capture">
            <div className="capture-head">
              <span className={`status-dot ${listening ? 'is-live' : ''}`} aria-hidden="true" />
              <span>
                {listening ? `Listening · ${formatClock(elapsed)}` : hasIdeas ? 'Captured' : 'Ready when you are'}
              </span>
            </div>

            <button
              type="button"
              className={`mic ${listening ? 'is-live' : ''}`}
              onClick={listening ? stopListening : micSupported ? startListening : focusTranscript}
              aria-pressed={listening}
            >
              <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                <path
                  d="M12 15a3.5 3.5 0 0 0 3.5-3.5v-5a3.5 3.5 0 1 0-7 0v5A3.5 3.5 0 0 0 12 15Zm6-3.5a6 6 0 0 1-12 0M12 17.5V21m-3 0h6"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                />
              </svg>
              {micSupported ? (listening ? 'Stop listening' : 'Start listening') : 'Type instead'}
            </button>

            <textarea
              ref={transcriptBoxRef}
              className="transcript"
              value={transcript}
              onChange={(event) => setTranscript(event.target.value)}
              placeholder="Your words land here. You can type or correct them too."
              rows={7}
              spellCheck={false}
              aria-label="Transcript"
            />

            {interim && <p className="interim">{interim}</p>}

            {error && <p className="error">{error}</p>}

            {tooShort && !error && <p className="notice">Keep talking — a few more words and the map starts.</p>}

            <p className="hint">
              Pauses never end the session. Say “scratch that” to retract the last idea, or stop whenever you like.
            </p>
          </section>

          {question && (
            <section className="question" aria-live="polite">
              <span className="question-kicker">One clarifying question</span>
              <p>{question.question}</p>
              <div className="question-options">
                {question.options.map((option) => (
                  <button key={option.id} type="button" onClick={() => answerQuestion(option.id)}>
                    {option.label}
                  </button>
                ))}
              </div>
              <button type="button" className="link" onClick={dismissQuestion}>
                Skip
              </button>
            </section>
          )}

          {retracted.length > 0 && (
            <div className="undo">
              <span>Retracted “{retracted[retracted.length - 1].label}”</span>
              <button type="button" onClick={undoRetraction}>
                Undo
              </button>
            </div>
          )}

          {hidden.length > 0 ? (
            <div className="undo">
              <span>Hidden “{hidden[hidden.length - 1].label}”</span>
              <button type="button" onClick={undoHide}>
                Undo
              </button>
            </div>
          ) : (
            edits.hide.length > 0 && (
              <div className="undo">
                <span>
                  {edits.hide.length} hidden idea{edits.hide.length === 1 ? '' : 's'}
                </span>
                <button type="button" onClick={restoreHidden}>
                  Restore
                </button>
              </div>
            )
          )}

          <section className="counts" aria-label="Ideas by role">
            {ROLES.map((role) => (
              <div key={role} className={`count role-${role}`}>
                <span className="count-mark" aria-hidden="true" />
                <span className="count-value">{counts[role]}</span>
                <span className="count-label">{ROLE_LABEL[role]}</span>
              </div>
            ))}
          </section>

          <p className="privacy">
            Compiling and saving happen in this browser. Speech recognition is provided by your browser, so audio may be
            processed by your browser vendor’s service. Nothing is sent anywhere else.
          </p>
        </aside>

        <section className="stage">
          <GraphViewer
            graph={graph ?? EMPTY_GRAPH}
            focusId={focusId}
            onSelect={setFocusId}
            onSettled={handleSettled}
            resetSignal={resetSignal}
            reducedMotion={reducedMotion}
          />

          {hasIdeas ? (
            <>
              <div className="legend" aria-hidden="true">
                {ROLES.map((role) => (
                  <div key={role} className={`legend-item role-${role}`}>
                    <span className="legend-shape" />
                    {ROLE_LABEL[role]}
                  </div>
                ))}
                <p className="legend-note">wireframe = unsure</p>
              </div>

              <div className="stage-tools">
                <button type="button" className="ghost" onClick={() => setResetSignal((value) => value + 1)}>
                  Reset view
                </button>
                {focusId && (
                  <button type="button" className="ghost" onClick={() => setFocusId(null)}>
                    Clear focus
                  </button>
                )}
              </div>

              <p className="stage-hint">drag to orbit · scroll to zoom · click an idea</p>

              {selected && (
                <div className="node-card">
                  <div className="node-card-head">
                    <span className={`role-chip role-${selected.role}`}>{ROLE_LABEL[selected.role]}</span>
                    <button
                      type="button"
                      className="icon"
                      onClick={() => setFocusId(null)}
                      aria-label="Close idea details"
                    >
                      ×
                    </button>
                  </div>
                  <p className="node-card-label">{selected.label}</p>
                  <div className="certainty" aria-hidden="true">
                    <span style={{ width: `${Math.round(selected.certainty * 100)}%` }} />
                  </div>
                  <p className="node-card-meta">
                    certainty {Math.round(selected.certainty * 100)}%
                    {selected.mentions > 1 ? ` · said ${selected.mentions}×` : ''}
                    {selected.role === 'tangent' ? ' · parked' : ''}
                  </p>
                  <button type="button" className="ghost small" onClick={() => hideIdea(selected.id)}>
                    Hide this idea
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="stage-empty">
              <h2>Nothing mapped yet</h2>
              <p>
                Press <strong>Start listening</strong> and think out loud for about thirty seconds. Ideas arrive as
                points of light you can wander through.
              </p>
              <p className="stage-empty-note">
                Or type into the transcript box. You’ll get at most one clarifying question, and an outline whenever
                you want it.
              </p>
              <button type="button" className="ghost" onClick={() => transcriptBoxRef.current?.focus()}>
                Type instead
              </button>
            </div>
          )}
        </section>
      </main>

      <OutlineSheet open={outlineOpen} outline={outline} onClose={() => setOutlineOpen(false)} />

      {saved && (
        <div className="resume-backdrop">
          <div className="resume" role="dialog" aria-modal="true" aria-label="Continue a saved session">
            <span className="question-kicker">Welcome back</span>
            <h2>You left a session {timeAgo(saved.savedAt)}</h2>
            <p className="resume-preview">“{saved.transcript.trim().slice(0, 180)}{saved.transcript.trim().length > 180 ? '…' : ''}”</p>
            <p className="resume-meta">
              {saved.graph?.nodes?.length ?? 0} ideas saved in this browser.
            </p>
            <div className="resume-actions">
              <button type="button" className="ghost" onClick={startFresh}>
                Start fresh
              </button>
              <button type="button" className="primary" onClick={continueSession}>
                Continue session
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
