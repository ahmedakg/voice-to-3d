import type { IdeaGraph } from './types'
import { LABEL_LIMIT, ROLES, SCHEMA_VERSION } from './types'

/**
 * The brief's validator invariants, used as the test oracle.
 * Returns human-readable problems; an empty array means the graph is valid.
 */
export function validateGraph(graph: IdeaGraph): string[] {
  const errors: string[] = []

  if (graph.schemaVersion !== SCHEMA_VERSION) {
    errors.push(`unexpected schemaVersion ${String(graph.schemaVersion)}`)
  }
  if (!Array.isArray(graph.nodes)) errors.push('nodes is not an array')
  if (!Array.isArray(graph.edges)) errors.push('edges is not an array')
  if (!Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) return errors

  const ids = new Set<string>()
  for (const node of graph.nodes) {
    if (!node.id || typeof node.id !== 'string') errors.push('node without an id')
    if (ids.has(node.id)) errors.push(`duplicate node id ${node.id}`)
    ids.add(node.id)

    if (!node.label || !node.label.trim()) errors.push(`node ${node.id} has an empty label`)
    if (node.label.length > LABEL_LIMIT) errors.push(`node ${node.id} label exceeds ${LABEL_LIMIT} chars`)
    if (!ROLES.includes(node.role)) errors.push(`node ${node.id} has an unknown role`)
    if (!Number.isFinite(node.certainty) || node.certainty < 0 || node.certainty > 1) {
      errors.push(`node ${node.id} certainty is outside 0–1`)
    }
    if (!Array.isArray(node.span) || node.span.length !== 2) {
      errors.push(`node ${node.id} has no transcript span`)
    } else if (!(node.span[0] >= 0) || !(node.span[1] > node.span[0])) {
      errors.push(`node ${node.id} has an invalid transcript span`)
    }
    if (node.status !== 'active' && node.status !== 'retracted') {
      errors.push(`node ${node.id} has an unknown status`)
    }
    if (node.status === 'retracted') errors.push(`retracted node ${node.id} is still in the graph`)
  }

  const pairs = new Set<string>()
  for (const edge of graph.edges) {
    if (!ids.has(edge.from)) errors.push(`dangling edge from ${edge.from}`)
    if (!ids.has(edge.to)) errors.push(`dangling edge to ${edge.to}`)
    if (edge.from === edge.to) errors.push(`self-loop on ${edge.from}`)
    const key = `${edge.from}>${edge.to}`
    if (pairs.has(key)) errors.push(`duplicate edge ${key}`)
    pairs.add(key)
    if (!Number.isFinite(edge.confidence) || edge.confidence < 0 || edge.confidence > 1) {
      errors.push(`edge ${key} confidence is outside 0–1`)
    }
  }

  if (graph.nodes.length > 0 && !graph.nodes.some((node) => node.role === 'anchor')) {
    errors.push('no anchor')
  }

  return errors
}
