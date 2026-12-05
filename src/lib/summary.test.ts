import { describe, expect, it } from 'vitest'
import { formatSummary, summarizeGraph } from './summary'
import { SCHEMA_VERSION, type IdeaGraph, type IdeaNode, type Role } from './types'

function node(id: string, label: string, role: Role = 'support'): IdeaNode {
  return { id, label, role, certainty: 0.7, mentions: 1, span: [0, 1], status: 'active' }
}

function graph(nodes: IdeaNode[], edges: Array<[string, string]> = []): IdeaGraph {
  return {
    schemaVersion: SCHEMA_VERSION,
    nodes,
    edges: edges.map(([from, to]) => ({ from, to, relation: 'supports', confidence: 0.8 })),
  }
}

describe('summarizeGraph', () => {
  it('counts one cluster and no orphans when everything is linked', () => {
    const summary = summarizeGraph(graph([node('a', 'Alpha'), node('b', 'Beta'), node('c', 'Gamma')], [['a', 'b'], ['b', 'c']]))
    expect(summary).toEqual({ ideas: 3, clusters: 1, orphans: 0 })
    expect(formatSummary(summary)).toBe('3 ideas · 1 cluster · 0 orphans')
  })

  it('separates unlinked ideas into orphans and counts each group', () => {
    const summary = summarizeGraph(
      graph(
        [node('a', 'Alpha'), node('b', 'Beta'), node('c', 'Gamma'), node('d', 'Delta'), node('e', 'Epsilon')],
        [['a', 'b'], ['c', 'd']],
      ),
    )
    expect(summary).toEqual({ ideas: 5, clusters: 2, orphans: 1 })
  })

  it('ignores retracted ideas and edges pointing at them', () => {
    const nodes: IdeaNode[] = [node('a', 'Alpha'), node('b', 'Beta'), { ...node('c', 'Old idea'), status: 'retracted' }]
    const summary = summarizeGraph(graph(nodes, [['a', 'c']]))
    expect(summary).toEqual({ ideas: 2, clusters: 0, orphans: 2 })
  })

  it('treats a lone idea as an orphan, not a cluster', () => {
    expect(summarizeGraph(graph([node('a', 'Alpha', 'anchor')]))).toEqual({ ideas: 1, clusters: 0, orphans: 1 })
    expect(formatSummary({ ideas: 1, clusters: 0, orphans: 1 })).toBe('1 idea · 0 clusters · 1 orphan')
  })

  it('handles an empty graph', () => {
    expect(summarizeGraph(graph([]))).toEqual({ ideas: 0, clusters: 0, orphans: 0 })
  })
})
