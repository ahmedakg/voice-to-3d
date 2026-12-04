import { describe, expect, it } from 'vitest'
import { applyEdits, compileThoughts } from './compiler'
import { buildOutline } from './outline'
import type { IdeaGraph, IdeaNode, Role } from './types'
import { SCHEMA_VERSION } from './types'

function node(id: string, label: string, role: Role): IdeaNode {
  return {
    id,
    label,
    role,
    certainty: 0.8,
    mentions: 1,
    span: [0, 10],
    status: 'active',
  }
}

describe('outline export', () => {
  it('is cycle-safe and lists each idea once', () => {
    const cyclic: IdeaGraph = {
      schemaVersion: SCHEMA_VERSION,
      nodes: [node('a', 'Alpha idea', 'anchor'), node('b', 'Beta idea', 'support'), node('c', 'Gamma idea', 'action')],
      edges: [
        { from: 'a', to: 'b', relation: 'supports', confidence: 0.8 },
        { from: 'b', to: 'c', relation: 'leads to', confidence: 0.8 },
        { from: 'c', to: 'a', relation: 'supports', confidence: 0.8 },
      ],
    }

    const outline = buildOutline(cyclic)

    expect(outline.startsWith('# Alpha idea')).toBe(true)
    for (const label of ['Alpha idea', 'Beta idea', 'Gamma idea']) {
      expect(outline.split(label)).toHaveLength(2)
    }
  })

  it('omits hidden ideas and keeps the anchor', () => {
    const { graph } = compileThoughts(
      'I have this exam on Friday and I am really worried about it, I should study in short blocks.',
      null,
    )
    const hidden = graph.nodes.find((candidate) => candidate.role !== 'anchor')
    const anchor = graph.nodes.find((candidate) => candidate.role === 'anchor')
    expect(hidden).toBeDefined()
    expect(anchor).toBeDefined()
    if (!hidden || !anchor) return

    const edited = applyEdits(graph, { attach: [], merge: [], hide: [hidden.id] })
    const outline = buildOutline(edited)

    expect(outline).toContain(anchor.label)
    expect(outline).not.toContain(hidden.label)
  })

  it('parks tangents separately and skips retracted nodes', () => {
    const graph: IdeaGraph = {
      schemaVersion: SCHEMA_VERSION,
      nodes: [
        node('a', 'Shipping plan', 'anchor'),
        node('b', 'Buy milk', 'tangent'),
        { ...node('c', 'Old idea', 'support'), status: 'retracted' },
      ],
      edges: [{ from: 'a', to: 'b', relation: 'parked from', confidence: 0.6 }],
    }

    const outline = buildOutline(graph)

    expect(outline).toContain('## Parking lot')
    expect(outline).toContain('Buy milk')
    expect(outline).not.toContain('Old idea')
  })

  it('returns nothing for an empty graph', () => {
    expect(buildOutline({ schemaVersion: SCHEMA_VERSION, nodes: [], edges: [] })).toBe('')
  })
})
