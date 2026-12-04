import { describe, expect, it } from 'vitest'
import { applyEdits, compileThoughts } from './compiler'
import { validateGraph } from './validate'
import type { IdeaGraph } from './types'

const CORPUS = [
  "um so I have this exam on Friday and I'm really worried about it because last time I panicked and ran out of time, I think I should study in short blocks, maybe use flashcards, by the way I also need to buy milk",
  'I want to start a small garden. But I keep killing plants because I forget to water them. So I should set a phone reminder for every morning. I read that succulents are hard to kill.',
  'We need to plan the launch. The budget is a problem because we only have two weeks. I will email the printer tomorrow. For example last time the flyers arrived late.',
  'maybe the real issue is that I do not know what I want to do next',
  'I need to study for exams. I am scared I will fail because I forget everything.',
]

function expectValid(graph: IdeaGraph) {
  expect(validateGraph(graph)).toEqual([])
}

function labelSharesWordWithSpan(label: string, spanText: string): boolean {
  const words = label.toLowerCase().match(/[a-z']{4,}/g) ?? []
  return words.some((word) => spanText.includes(word))
}

describe('compiler validator invariants', () => {
  it.each(CORPUS)('produces a schema-valid graph for: %s', (transcript) => {
    const { graph } = compileThoughts(transcript, null)
    expect(graph.nodes.length).toBeGreaterThan(0)
    expectValid(graph)

    const ids = new Set(graph.nodes.map((node) => node.id))
    expect(ids.size).toBe(graph.nodes.length)
    expect(graph.nodes.filter((node) => node.role === 'anchor')).toHaveLength(1)
    expect(graph.edges.every((edge) => ids.has(edge.from) && ids.has(edge.to) && edge.from !== edge.to)).toBe(true)
  })

  it.each(CORPUS)('grounds every node in its transcript span for: %s', (transcript) => {
    const { graph } = compileThoughts(transcript, null)
    for (const node of graph.nodes) {
      expect(node.span[0]).toBeGreaterThanOrEqual(0)
      expect(node.span[1]).toBeLessThanOrEqual(transcript.length)
      expect(node.span[1]).toBeGreaterThan(node.span[0])

      const spanText = transcript.slice(node.span[0], node.span[1])
      expect(spanText.trim().length).toBeGreaterThan(0)
      expect(labelSharesWordWithSpan(node.label, spanText)).toBe(true)
    }
  })

  it('never emits dangling edges or self-loops', () => {
    for (const transcript of CORPUS) {
      const { graph } = compileThoughts(transcript, null)
      for (const edge of graph.edges) {
        expect(graph.nodes.some((node) => node.id === edge.from)).toBe(true)
        expect(graph.nodes.some((node) => node.id === edge.to)).toBe(true)
        expect(edge.from).not.toBe(edge.to)
      }
    }
  })

  it('keeps ids stable when the transcript grows', () => {
    const previous = compileThoughts('I want to learn guitar.', null).graph
    const next = compileThoughts('I want to learn guitar. I should practise every evening.', previous).graph

    expect(previous.nodes.length).toBeGreaterThan(0)
    for (const node of previous.nodes) {
      expect(next.nodes.some((candidate) => candidate.id === node.id)).toBe(true)
    }
    expectValid(next)
  })

  it('is deterministic for the same input and previous graph', () => {
    const transcript = CORPUS[0]
    const first = compileThoughts(transcript, null).graph
    const second = compileThoughts(transcript, null).graph
    expect(second.nodes.map((node) => [node.id, node.label, node.role])).toEqual(
      first.nodes.map((node) => [node.id, node.label, node.role]),
    )
    expect(second.edges.map((edge) => [edge.from, edge.to, edge.relation])).toEqual(
      first.edges.map((edge) => [edge.from, edge.to, edge.relation]),
    )
  })

  it('asks at most one question, and only about nodes that exist', () => {
    const { graph, question } = compileThoughts(CORPUS[0], null)
    expect(question).not.toBeNull()
    if (!question) return

    const ids = new Set(graph.nodes.map((node) => node.id))
    expect(ids.has(question.fromId)).toBe(true)
    expect(ids.has(question.toId)).toBe(true)
    expect(question.options.length).toBeGreaterThanOrEqual(2)
    expect(new Set(question.options.map((option) => option.id)).size).toBe(question.options.length)
  })
})

describe('retraction', () => {
  it('drops the idea before “scratch that” and reports it for Undo', () => {
    const transcript = 'I need to call the dentist tomorrow. Scratch that.'
    const { graph, retracted } = compileThoughts(transcript, null)

    expect(graph.nodes.some((node) => /dentist/i.test(node.label))).toBe(false)
    expect(retracted).toHaveLength(1)
    expect(retracted[0].label).toMatch(/dentist/i)
    expectValid(graph)
  })

  it('restores the idea when its span is exempted', () => {
    const transcript = 'I need to call the dentist tomorrow. Scratch that.'
    const first = compileThoughts(transcript, null)
    const restored = compileThoughts(transcript, null, { restoredSpans: [first.retracted[0].raw] })

    expect(restored.graph.nodes.some((node) => /dentist/i.test(node.label))).toBe(true)
    expect(restored.retracted).toHaveLength(0)
    expectValid(restored.graph)
  })

  it('ignores a filler-only transcript instead of inventing a graph', () => {
    const { graph, tooShort } = compileThoughts('um uh like so', null)
    expect(tooShort).toBe(true)
    expect(graph.nodes).toHaveLength(0)
    expectValid(graph)
  })
})

describe('duplicates and edits', () => {
  it('counts a repeated idea as mentions instead of a second node', () => {
    const { graph } = compileThoughts('I need to buy milk. I need to buy milk.', null)
    expect(graph.nodes).toHaveLength(1)
    expect(graph.nodes[0].mentions).toBe(2)
    expectValid(graph)
  })

  it('merge removes the source node, rewires edges and keeps one anchor', () => {
    const { graph } = compileThoughts(CORPUS[4], null)
    const anchor = graph.nodes.find((node) => node.role === 'anchor')
    const other = graph.nodes.find((node) => node.id !== anchor?.id)
    expect(anchor).toBeDefined()
    expect(other).toBeDefined()
    if (!anchor || !other) return

    const merged = applyEdits(graph, { attach: [], merge: [[other.id, anchor.id]], hide: [] })

    expect(merged.nodes).toHaveLength(graph.nodes.length - 1)
    expect(merged.nodes.some((node) => node.id === other.id)).toBe(false)
    expect(merged.nodes.filter((node) => node.role === 'anchor')).toHaveLength(1)
    expect(merged.edges.some((edge) => edge.from === other.id || edge.to === other.id)).toBe(false)
    expectValid(merged)
  })

  it('hide drops the node and every edge that touched it', () => {
    const { graph } = compileThoughts(CORPUS[0], null)
    const target = graph.nodes.find((node) => node.role !== 'anchor')
    expect(target).toBeDefined()
    if (!target) return

    const hidden = applyEdits(graph, { attach: [], merge: [], hide: [target.id] })

    expect(hidden.nodes.some((node) => node.id === target.id)).toBe(false)
    expect(hidden.edges.some((edge) => edge.from === target.id || edge.to === target.id)).toBe(false)
    expectValid(hidden)
  })

  it('undoing a hide rebuilds the idea from the transcript', () => {
    const graph = compileThoughts(CORPUS[0], null).graph
    const target = graph.nodes.find((node) => node.role !== 'anchor')
    expect(target).toBeDefined()
    if (!target) return

    const hideEdits = { attach: [], merge: [], hide: [target.id] }
    expect(applyEdits(graph, hideEdits).nodes.some((node) => node.id === target.id)).toBe(false)

    // The hidden graph no longer contains the node, so undo recompiles and reapplies the edits.
    const undone = applyEdits(compileThoughts(CORPUS[0], null).graph, { ...hideEdits, hide: [] })

    expect(undone.nodes.some((node) => node.id === target.id)).toBe(true)
    expectValid(undone)
  })

  it('attach adds the link once, even when answered twice', () => {
    const { graph } = compileThoughts(CORPUS[4], null)
    const anchor = graph.nodes.find((node) => node.role === 'anchor')
    const other = graph.nodes.find((node) => node.id !== anchor?.id)
    if (!anchor || !other) return

    const once = applyEdits(graph, { attach: [[other.id, anchor.id]], merge: [], hide: [] })
    const twice = applyEdits(once, { attach: [[other.id, anchor.id]], merge: [], hide: [] })

    const links = once.edges.filter((edge) => edge.from === anchor.id && edge.to === other.id)
    expect(links).toHaveLength(1)
    expect(twice.edges).toHaveLength(once.edges.length)
    expectValid(twice)
  })
})

describe('validator catches broken graphs', () => {
  const base = compileThoughts('I want to learn guitar. I should practise every evening.', null).graph
  const node = base.nodes[0]

  it('detects dangling edges', () => {
    const broken: IdeaGraph = {
      ...base,
      edges: [...base.edges, { from: 'ghost', to: node.id, relation: 'supports', confidence: 0.4 }],
    }
    expect(validateGraph(broken).join(' ')).toMatch(/dangling/i)
  })

  it('detects self-loops and duplicate ids', () => {
    const looped: IdeaGraph = {
      ...base,
      edges: [...base.edges, { from: node.id, to: node.id, relation: 'supports', confidence: 0.4 }],
    }
    expect(validateGraph(looped).join(' ')).toMatch(/self-loop/i)

    const duplicated: IdeaGraph = { ...base, nodes: [...base.nodes, { ...node }] }
    expect(validateGraph(duplicated).join(' ')).toMatch(/duplicate node id/i)
  })

  it('detects missing spans, oversized labels and retracted nodes', () => {
    const noSpan: IdeaGraph = {
      ...base,
      nodes: base.nodes.map((candidate, index) =>
        index === 0 ? { ...candidate, span: [5, 5] as [number, number] } : candidate,
      ),
    }
    expect(validateGraph(noSpan).join(' ')).toMatch(/span/i)

    const longLabel: IdeaGraph = {
      ...base,
      nodes: base.nodes.map((candidate, index) =>
        index === 0 ? { ...candidate, label: 'x'.repeat(60) } : candidate,
      ),
    }
    expect(validateGraph(longLabel).join(' ')).toMatch(/label exceeds/i)

    const retracted: IdeaGraph = {
      ...base,
      nodes: base.nodes.map((candidate, index) =>
        index === 0 ? { ...candidate, status: 'retracted' as const } : candidate,
      ),
    }
    expect(validateGraph(retracted).join(' ')).toMatch(/retracted node/i)
  })
})
