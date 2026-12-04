import type { ClarifyingQuestion, Edits, IdeaEdge, IdeaGraph, IdeaNode, Role } from './types'
import { LABEL_LIMIT, NODE_CAP, SCHEMA_VERSION } from './types'

export type RetractedIdea = { label: string; span: [number, number]; raw: string }

export type CompileResult = {
  graph: IdeaGraph
  question: ClarifyingQuestion | null
  retracted: RetractedIdea[]
  wordCount: number
  tooShort: boolean
}

type Chunk = { raw: string; start: number; end: number; lead: string }

const RETRACT =
  /\b(scratch that|scratch this|ignore that|forget that|delete that|strike that|take that back|no wait|wait no)\b/i

const STOP = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'so', 'then', 'than', 'that', 'this', 'these', 'those', 'is', 'are', 'was',
  'were', 'be', 'been', 'being', 'to', 'of', 'in', 'on', 'at', 'for', 'with', 'about', 'from', 'by', 'as', 'it', 'its',
  'i', 'im', 'i\'m', 'me', 'my', 'we', 'our', 'you', 'your', 'he', 'she', 'they', 'them', 'their', 'do', 'does', 'did',
  'have', 'has', 'had', 'will', 'would', 'can', 'could', 'should', 'just', 'really', 'like', 'um', 'uh', 'erm', 'oh',
  'ah', 'okay', 'ok', 'yeah', 'well', 'actually', 'basically', 'literally', 'kind', 'sort', 'maybe', 'think', 'guess',
  'there', 'here', 'when', 'what', 'how', 'if', 'not', 'no', 'yes', 'also', 'plus', 'because', 'going', 'get', 'got',
  'want', 'need', 'needs', 'let', 'lets', 'up', 'out', 'into', 'some', 'any', 'very', 'much', 'more', 'most', 'thing',
  'things', 'stuff', 'lot', 'bit', 'one', 'two', 'first', 'next', 'now', 'still', 'even', 'make', 'makes', 'made',
])

const ROLE_SIGNALS: Array<{ role: Role; test: RegExp; weight: number }> = [
  {
    role: 'tangent',
    weight: 3,
    test: /\b(by the way|random thought|off topic|side note|tangent|reminds me|unrelated|as an aside|anyway|parking lot|not important right now)\b/i,
  },
  {
    role: 'blocker',
    weight: 2,
    test: /\b(can'?t|won'?t|stuck|problem|trouble|worr(?:y|ied)|anxious|anxiety|afraid|scared|fear|block(?:ed|ing)?|hard|difficult|struggle|struggling|fail(?:ed|ing)?|hate|confus(?:ed|ing)?|overwhelm(?:ed|ing)?|no idea|dread|barrier|impossible|guilty|ashamed|procrastinat\w*)\b/i,
  },
  {
    role: 'action',
    weight: 2,
    test: /\b(need to|have to|has to|should|must|plan to|planning to|going to|i'?ll|we'?ll|to-?do|next step|steps?|try to|start by|remember to|schedule|book|email|write|draft|study|practice|ask|make a list|break it down|budget)\b/i,
  },
  {
    role: 'evidence',
    weight: 3,
    test: /\b(because|research|studies|data|statistic\w*|evidence|for example|for instance|according to|i read|i heard|i saw that|shows that|proves|measured|survey|found that|report\w*)\b/i,
  },
  {
    role: 'support',
    weight: 1,
    test: /\b(helps?|supports?|means|leads? to|so that|which|allows?|enables?|good for|works?|useful|reminds? me that|idea is)\b/i,
  },
]

const HEDGE = /\b(maybe|might|possibly|probably|not sure|unsure|i think|i guess|sort of|kind of|perhaps|no idea|don'?t know|not certain)\b/i
const STRONG = /\b(definitely|certainly|always|must|absolutely|for sure|obviously|really do)\b/i

const SKIP_WORDS = new Set(['um', 'uh', 'erm', 'oh', 'ah', 'like', 'so', 'yeah', 'well', 'okay', 'ok', 'hmm', 'mm'])

const LEAD_IN = /^\s*(by the way|random thought|side note|off topic|tangent|as an aside)\b[,\s]*/i

const LEADS: Record<string, Role | undefined> = {
  but: 'blocker',
  because: 'evidence',
  so: 'support',
  then: 'action',
}

function words(text: string): string[] {
  return text.toLowerCase().match(/[a-z0-9']+/g) ?? []
}

function contentWords(text: string): string[] {
  return words(text).filter((w) => w.length > 2 && !STOP.has(w))
}

function tokenSet(text: string): Set<string> {
  return new Set(contentWords(text).map((w) => w.replace(/'s$/, '')))
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0
  let inter = 0
  a.forEach((token) => {
    if (b.has(token)) inter++
  })
  return inter / (a.size + b.size - inter)
}

function hash(text: string): string {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0).toString(36)
}

function splitClauses(text: string): Chunk[] {
  const chunks: Chunk[] = []
  const delim = /[.!?;,]+|\n+|\s+(?:and|but|because|so|then|also|plus)\s+/gi
  let cursor = 0
  let lead = ''
  let match: RegExpExecArray | null

  const push = (end: number) => {
    const raw = text.slice(cursor, end)
    if (raw.trim()) chunks.push({ raw, start: cursor, end, lead })
    lead = ''
  }

  while ((match = delim.exec(text))) {
    push(match.index)
    lead = match[0].trim().toLowerCase().replace(/[^a-z]/g, '')
    cursor = match.index + match[0].length
  }
  push(text.length)
  return chunks
}

function stripFiller(text: string): string {
  let out = text.replace(/\s+/g, ' ').trim()
  const lead = /^(?:um+|uh+|erm|oh|ah|so|well|okay|ok|right|yeah|and|but|like|basically|actually|i mean|you know)[,\s]+/i
  for (let i = 0; i < 3 && lead.test(out); i++) out = out.replace(lead, '')
  return out
}

function makeLabel(raw: string): string {
  let text = stripFiller(raw).replace(LEAD_IN, '')
  text = text.replace(/^(?:i (?:think|guess|feel(?: like)?) (?:that )?|maybe |perhaps |i suppose )/i, '')
  text = text.replace(/[,;:\s]+$/, '')
  text = text.replace(/\s+(?:and|but|because|so|then|also|plus)$/i, '')
  text = text.replace(/^["'“”(]+|["'“”)]+$/g, '')
  text = text.trim()
  if (!text) return ''
  if (text.length > LABEL_LIMIT) {
    const cut = text.slice(0, LABEL_LIMIT)
    const lastSpace = cut.lastIndexOf(' ')
    text = `${cut.slice(0, lastSpace > 20 ? lastSpace : LABEL_LIMIT).replace(/[,\s]+$/, '')}…`
  }
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function detectRole(text: string, lead: string): Role {
  const scores: Record<Role, number> = { anchor: 0, support: 0, blocker: 0, action: 0, tangent: 0, evidence: 0 }
  for (const signal of ROLE_SIGNALS) {
    if (signal.test.test(text)) scores[signal.role] += signal.weight
  }
  const leadRole = LEADS[lead]
  if (leadRole) scores[leadRole] += 1
  const order: Role[] = ['tangent', 'blocker', 'evidence', 'action', 'support']
  let best: Role = 'support'
  let bestScore = 0.9
  for (const role of order) {
    if (scores[role] > bestScore) {
      best = role
      bestScore = scores[role]
    }
  }
  return best
}

function detectCertainty(text: string): number {
  let value = 0.82
  if (HEDGE.test(text)) value = 0.45
  if (STRONG.test(text)) value = 0.9
  const count = contentWords(text).length
  if (count <= 1) value = Math.min(value, 0.4)
  else if (count <= 3) value = Math.min(value, 0.68)
  return Math.round(value * 100) / 100
}

function relationFor(to: Role): string {
  switch (to) {
    case 'blocker':
      return 'blocks'
    case 'evidence':
      return 'evidenced by'
    case 'action':
      return 'leads to'
    case 'tangent':
      return 'parked from'
    default:
      return 'supports'
  }
}

function coalesce(chunks: Chunk[]): Chunk[] {
  const working = chunks.map((chunk) => ({ ...chunk }))
  const merged: Chunk[] = []

  for (let i = 0; i < working.length; i++) {
    const chunk = working[i]
    const trimmed = chunk.raw.trim()
    const leadIn = LEAD_IN.test(trimmed) && trimmed.split(/\s+/).length <= 4
    const wordList = words(trimmed)
    const dangling = /(?:^|\s)(?:the|a|an|and|or|but|of|to|by|for|with|i|we|you|my)$/.test(trimmed)
    const fragment = wordList.length <= 2 || (dangling && wordList.length <= 5 && !/[.!?]\s*$/.test(trimmed))

    if ((leadIn || fragment) && i + 1 < working.length) {
      const next = working[i + 1]
      working[i + 1] = {
        raw: `${trimmed.replace(/[,\s]+$/, '')} ${next.raw.replace(/^\s+/, '')}`,
        start: chunk.start,
        end: next.end,
        lead: chunk.lead || next.lead,
      }
      continue
    }
    merged.push(chunk)
  }

  return merged
}

function retractionCandidates(chunks: Chunk[], restored: string[]): { kept: Chunk[]; retracted: RetractedIdea[] } {
  const kept: Chunk[] = []
  const retracted: RetractedIdea[] = []

  for (const chunk of chunks) {
    const match = RETRACT.exec(chunk.raw)
    if (!match) {
      kept.push(chunk)
      continue
    }

    const before = chunk.raw.slice(0, match.index)
    const after = chunk.raw.slice(match.index + match[0].length).replace(/^[\s,.;:—-]+/, '')
    const beforeIsBare = contentWords(before).length === 0

    if (beforeIsBare) {
      const previous = kept.pop()
      if (previous) {
        const label = makeLabel(previous.raw)
        if (restored.some((span) => previous.raw.includes(span))) {
          kept.push(previous)
        } else if (label) {
          retracted.push({ label, span: [previous.start, previous.end], raw: previous.raw })
        }
      }
    } else {
      const label = makeLabel(before)
      if (label && !restored.some((span) => before.includes(span))) {
        retracted.push({ label, span: [chunk.start, chunk.start + match.index], raw: before })
      }
    }

    if (contentWords(after).length > 0) {
      kept.push({ raw: after, start: chunk.start + match.index + match[0].length, end: chunk.end, lead: '' })
    }
  }

  return { kept, retracted }
}

function pickAnchor(nodes: IdeaNode[], previous: IdeaGraph | null): IdeaNode {
  const previousAnchor = previous?.nodes.find((node) => node.role === 'anchor')
  const survivor = previousAnchor ? nodes.find((node) => node.id === previousAnchor.id) : undefined
  if (survivor) return survivor

  const substantial = nodes.find((node) => node.role !== 'tangent' && contentWords(node.label).length >= 2)
  if (substantial) return substantial
  return nodes[0]
}

function buildQuestion(nodes: IdeaNode[], edges: IdeaEdge[]): ClarifyingQuestion | null {
  const low = nodes
    .filter((node) => node.role !== 'anchor' && node.certainty < 0.55)
    .sort((a, b) => a.certainty - b.certainty)[0]

  if (low) {
    const edge = edges.find((candidate) => candidate.from === low.id || candidate.to === low.id)
    if (edge) {
      const otherId = edge.from === low.id ? edge.to : edge.from
      const other = nodes.find((node) => node.id === otherId)
      if (other && other.role !== 'tangent') {
        return {
          id: `attach:${low.id}:${other.id}`,
          kind: 'attach',
          fromId: low.id,
          toId: other.id,
          question: `You sounded unsure about “${low.label}”. Should that stay its own idea, or sit under “${other.label}”?`,
          options: [
            { id: 'separate', label: 'Keep it separate' },
            { id: 'attach', label: `Attach to “${other.label}”` },
          ],
        }
      }
    }
  }

  const tokens = new Map(nodes.map((node) => [node.id, tokenSet(node.label)]))
  let best: { a: IdeaNode; b: IdeaNode; score: number } | null = null
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const score = jaccard(tokens.get(nodes[i].id)!, tokens.get(nodes[j].id)!)
      if (score >= 0.4 && (!best || score > best.score)) best = { a: nodes[i], b: nodes[j], score }
    }
  }
  if (best) {
    return {
      id: `merge:${best.a.id}:${best.b.id}`,
      kind: 'merge',
      fromId: best.a.id,
      toId: best.b.id,
      question: `Are “${best.a.label}” and “${best.b.label}” really one idea, or two separate ones?`,
      options: [
        { id: 'merge', label: 'Yes, one idea' },
        { id: 'separate', label: 'Two separate ideas' },
      ],
    }
  }

  return null
}

function repair(nodes: IdeaNode[], edges: IdeaEdge[]): IdeaGraph {
  const seen = new Set<string>()
  const unique = nodes.filter((node) => {
    if (seen.has(node.id)) return false
    seen.add(node.id)
    return true
  })

  const ids = new Set(unique.map((node) => node.id))
  const edgeKeys = new Set<string>()
  const cleanEdges = edges.filter((edge) => {
    if (edge.from === edge.to || !ids.has(edge.from) || !ids.has(edge.to)) return false
    const key = `${edge.from}>${edge.to}`
    if (edgeKeys.has(key)) return false
    edgeKeys.add(key)
    return true
  })

  const anchors = unique.filter((node) => node.role === 'anchor')
  if (anchors.length === 0 && unique.length > 0) {
    unique[0].role = 'anchor'
  } else if (anchors.length > 1) {
    for (const extra of anchors.slice(1)) extra.role = 'support'
  }

  return { schemaVersion: SCHEMA_VERSION, nodes: unique, edges: cleanEdges }
}

export function compileThoughts(
  transcript: string,
  previous: IdeaGraph | null,
  options: { restoredSpans?: string[] } = {},
): CompileResult {
  const text = transcript.replace(/\u00a0/g, ' ').trim()
  const wordCount = words(text).filter((word) => !SKIP_WORDS.has(word)).length
  const empty: IdeaGraph = { schemaVersion: SCHEMA_VERSION, nodes: [], edges: [] }

  if (wordCount < 3) {
    return { graph: empty, question: null, retracted: [], wordCount, tooShort: true }
  }

  const chunks = splitClauses(text)
  const { kept, retracted } = retractionCandidates(chunks, options.restoredSpans ?? [])
  const ideas = coalesce(kept)

  const nodes: IdeaNode[] = []
  const byId = new Map<string, IdeaNode>()

  for (const chunk of ideas) {
    if (contentWords(chunk.raw).length === 0) continue
    const label = makeLabel(chunk.raw)
    if (!label || contentWords(label).length === 0) continue

    const normalized = contentWords(label).join(' ')
    const id = `n_${hash(normalized)}`
    const existing = byId.get(id)
    if (existing) {
      existing.mentions += 1
      existing.certainty = Math.max(existing.certainty, detectCertainty(chunk.raw))
      continue
    }

    const role = detectRole(chunk.raw, chunk.lead)
    const node: IdeaNode = {
      id,
      label,
      role,
      certainty: detectCertainty(chunk.raw),
      mentions: 1,
      span: [chunk.start, chunk.end],
      status: 'active',
    }
    nodes.push(node)
    byId.set(id, node)
  }

  if (nodes.length === 0) {
    return { graph: empty, question: null, retracted, wordCount, tooShort: true }
  }

  // Speak order is the source of truth for both traversal and layout seeds.
  nodes.sort((a, b) => a.span[0] - b.span[0])

  const anchor = pickAnchor(nodes, previous)
  const anchorId = anchor.id
  for (const node of nodes) {
    if (node.id === anchorId) node.role = 'anchor'
    else if (node.role === 'anchor') node.role = 'support'
  }

  if (nodes.length > NODE_CAP) {
    const ordered = [...nodes].sort((a, b) => {
      if (a.role === 'anchor') return -1
      if (b.role === 'anchor') return 1
      const weight = (node: IdeaNode) => (node.role === 'tangent' ? 0 : 1)
      return weight(b) - weight(a) || b.certainty - a.certainty
    })
    const keep = new Set(ordered.slice(0, NODE_CAP).map((node) => node.id))
    nodes.splice(0, nodes.length, ...nodes.filter((node) => keep.has(node.id)))
  }

  // Same idea said several times becomes one node with a mention count.
  const condensed: IdeaNode[] = []
  for (const node of nodes) {
    const duplicate = condensed.find(
      (candidate) =>
        candidate.role !== 'anchor' &&
        node.role !== 'anchor' &&
        jaccard(tokenSet(candidate.label), tokenSet(node.label)) >= 0.72,
    )
    if (duplicate) {
      duplicate.mentions += node.mentions
      duplicate.certainty = Math.max(duplicate.certainty, node.certainty)
      continue
    }
    condensed.push(node)
  }
  nodes.splice(0, nodes.length, ...condensed)

  const tokens = new Map(nodes.map((node) => [node.id, tokenSet(node.label)]))
  const edges: IdeaEdge[] = []

  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]
    if (node.role === 'anchor') continue

    let best: { index: number; score: number } | null = null
    const current = tokens.get(node.id)!
    for (let j = 0; j < i; j++) {
      if (nodes[j].role === 'tangent') continue
      const score = jaccard(current, tokens.get(nodes[j].id)!)
      if (score > 0 && (!best || score > best.score)) best = { index: j, score }
    }

    if (best && best.score >= 0.12) {
      edges.push({
        from: nodes[best.index].id,
        to: node.id,
        relation: relationFor(node.role),
        confidence: Math.round(Math.min(0.95, 0.5 + best.score) * 100) / 100,
      })
      continue
    }

    // Tangents are parked, not strapped to whatever was said before them.
    if (node.role === 'tangent') continue

    // Otherwise follow the train of thought: the nearest earlier live idea.
    let previousIndex = -1
    for (let j = i - 1; j >= 0; j--) {
      if (nodes[j].role !== 'tangent') {
        previousIndex = j
        break
      }
    }
    if (previousIndex >= 0) {
      edges.push({
        from: nodes[previousIndex].id,
        to: node.id,
        relation: node.role === 'support' ? 'relates to' : relationFor(node.role),
        confidence: 0.55,
      })
    }
  }

  const previousPos = new Map<string, { x: number; y: number; z: number; pinned: boolean }>()
  for (const node of previous?.nodes ?? []) {
    if (node.pos) previousPos.set(node.id, node.pos)
  }
  for (const node of nodes) {
    const pos = previousPos.get(node.id)
    if (pos) node.pos = pos
  }

  const graph = repair(nodes, edges)
  const question = buildQuestion(graph.nodes, graph.edges)
  return { graph, question, retracted, wordCount, tooShort: false }
}

/** Reapply the user's own decisions after every deterministic recompile. */
export function applyEdits(graph: IdeaGraph, edits: Edits): IdeaGraph {
  let nodes = graph.nodes.map((node) => ({ ...node }))
  let edges = graph.edges.map((edge) => ({ ...edge }))

  for (const [from, to] of edits.merge) {
    const source = nodes.find((node) => node.id === from)
    const target = nodes.find((node) => node.id === to)
    if (!source || !target || source.id === target.id) continue
    target.mentions += source.mentions
    edges = edges
      .filter((edge) => edge.from !== source.id || edge.to !== source.id)
      .map((edge) => ({ ...edge, from: edge.from === source.id ? target.id : edge.from, to: edge.to === source.id ? target.id : edge.to }))
    nodes = nodes.filter((node) => node.id !== source.id)
  }

  for (const [from, to] of edits.attach) {
    if (from === to) continue
    if (!nodes.some((node) => node.id === from) || !nodes.some((node) => node.id === to)) continue
    if (!edges.some((edge) => edge.from === to && edge.to === from)) {
      edges.push({ from: to, to: from, relation: 'supports', confidence: 0.9 })
    }
  }

  if (edits.hide.length) {
    const hidden = new Set(edits.hide)
    nodes = nodes.filter((node) => !hidden.has(node.id))
    edges = edges.filter((edge) => !hidden.has(edge.from) && !hidden.has(edge.to))
  }

  return repair(nodes, edges)
}
