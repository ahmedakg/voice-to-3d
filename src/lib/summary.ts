import type { IdeaGraph } from './types'

export type IdeaSummary = {
  ideas: number
  clusters: number
  orphans: number
}

/**
 * Reads the map the way a person would: how many ideas are on it, how many
 * groups of connected ideas exist, and how many ideas sit on their own.
 */
export function summarizeGraph(graph: IdeaGraph): IdeaSummary {
  const active = graph.nodes.filter((node) => node.status === 'active')
  const ids = new Set(active.map((node) => node.id))

  const parent = new Map<string, string>(active.map((node) => [node.id, node.id]))
  const linked = new Set<string>()

  const find = (id: string): string => {
    let root = id
    while (parent.get(root) !== root) root = parent.get(root) as string
    let current = id
    while (parent.get(current) !== root) {
      const next = parent.get(current) as string
      parent.set(current, root)
      current = next
    }
    return root
  }

  for (const edge of graph.edges) {
    if (edge.from === edge.to) continue
    if (!ids.has(edge.from) || !ids.has(edge.to)) continue
    linked.add(edge.from)
    linked.add(edge.to)
    const from = find(edge.from)
    const to = find(edge.to)
    if (from !== to) parent.set(to, from)
  }

  const sizes = new Map<string, number>()
  for (const node of active) {
    const root = find(node.id)
    sizes.set(root, (sizes.get(root) ?? 0) + 1)
  }

  let clusters = 0
  for (const size of sizes.values()) if (size > 1) clusters += 1

  return {
    ideas: active.length,
    clusters,
    orphans: active.filter((node) => !linked.has(node.id)).length,
  }
}

export function formatSummary({ ideas, clusters, orphans }: IdeaSummary): string {
  const count = (value: number, one: string, many: string) => `${value} ${value === 1 ? one : many}`
  return [
    count(ideas, 'idea', 'ideas'),
    count(clusters, 'cluster', 'clusters'),
    count(orphans, 'orphan', 'orphans'),
  ].join(' · ')
}
