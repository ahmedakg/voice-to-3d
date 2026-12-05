import { describe, expect, it } from 'vitest'
import { buildKidAnswer, kidCountLine } from './kidAnswer'
import { SCHEMA_VERSION, type IdeaGraph, type IdeaNode, type Role } from './types'

function node(id: string, label: string, role: Role): IdeaNode {
  return { id, label, role, certainty: 0.8, mentions: 1, span: [0, 1], status: 'active' }
}

function graph(nodes: IdeaNode[], edges: Array<[string, string]> = []): IdeaGraph {
  return {
    schemaVersion: SCHEMA_VERSION,
    nodes,
    edges: edges.map(([from, to]) => ({ from, to, relation: 'supports', confidence: 0.8 })),
  }
}

describe('buildKidAnswer', () => {
  it('has nothing to say about an empty map', () => {
    expect(buildKidAnswer(graph([]))).toBeNull()
  })

  it('names the big idea and suggests a tiny next step when the child is still thinking', () => {
    const answer = buildKidAnswer(graph([node('a', 'Build a rocket', 'anchor')]))
    expect(answer).not.toBeNull()
    if (!answer) return

    expect(answer.answer).toContain('“Build a rocket”')
    expect(answer.nextStep).toBe('Add one tiny detail about “Build a rocket”.')
    expect(answer.countLine).toContain('1 idea')
  })

  it('reflects helpers, reasons and worries back in the child’s words', () => {
    const answer = buildKidAnswer(
      graph([
        node('a', 'Build a rocket', 'anchor'),
        node('b', 'Paint it silver', 'support'),
        node('c', 'It needs a big engine', 'evidence'),
        node('d', 'I am scared it will fall', 'blocker'),
        node('e', 'Ask grandpa for boxes', 'action'),
      ]),
    )
    expect(answer).not.toBeNull()
    if (!answer) return

    expect(answer.answer).toContain('“Paint it silver”')
    expect(answer.answer).toContain('“It needs a big engine”')
    expect(answer.answer).toContain('“I am scared it will fall”')
    expect(answer.answer).toContain('kept it on your map')
    expect(answer.nextStep).toBe('Start with “Ask grandpa for boxes”.')
    expect(answer.readAloud.startsWith(answer.greeting)).toBe(true)
    expect(answer.readAloud).toContain(answer.answer)
  })

  it('counts groups that fit together and ideas on their own', () => {
    const map = graph(
      [
        node('a', 'Build a rocket', 'anchor'),
        node('b', 'Paint it silver', 'support'),
        node('c', 'A moon base', 'tangent'),
      ],
      [['a', 'b']],
    )
    expect(kidCountLine(map)).toBe('You have 3 ideas · 1 group that fits together · 1 on its own')
  })

  it('stays friendly before the first idea arrives', () => {
    expect(kidCountLine(graph([]))).toBe('No ideas yet — your first one can be tiny.')
  })
})
