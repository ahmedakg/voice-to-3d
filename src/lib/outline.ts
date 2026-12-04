import type { IdeaGraph, Role } from './types'

const RANK: Record<Role, number> = { blocker: 0, action: 1, evidence: 2, support: 3, anchor: 4, tangent: 4 }

function heading(role: Role): string {
  switch (role) {
    case 'blocker':
      return 'Blocker: '
    case 'action':
      return 'Action: '
    case 'evidence':
      return 'Evidence: '
    case 'tangent':
      return 'Parked: '
    default:
      return ''
  }
}

export function buildOutline(graph: IdeaGraph): string {
  const active = graph.nodes.filter((node) => node.status === 'active')
  if (active.length === 0) return ''

  const byId = new Map(active.map((node) => [node.id, node]))
  const children = new Map<string, string[]>()
  for (const edge of graph.edges) {
    if (!byId.has(edge.from) || !byId.has(edge.to)) continue
    const list = children.get(edge.from) ?? []
    if (!list.includes(edge.to)) list.push(edge.to)
    children.set(edge.from, list)
  }

  const visited = new Set<string>()
  const lines: string[] = []

  const walk = (id: string, depth: number) => {
    if (visited.has(id) || depth > 6) return
    visited.add(id)
    const node = byId.get(id)!
    if (depth > 0) {
      lines.push(`${'  '.repeat(depth - 1)}- ${heading(node.role)}${node.label}`)
    }
    const kids = (children.get(id) ?? []).filter(
      (childId) => !visited.has(childId) && byId.get(childId)?.role !== 'tangent',
    )
    kids.sort((a, b) => RANK[byId.get(a)!.role] - RANK[byId.get(b)!.role])
    for (const child of kids) walk(child, depth + 1)
  }

  const anchors = active.filter((node) => node.role === 'anchor')
  const roots = anchors.length ? anchors : [active[0]]

  for (const root of roots) {
    visited.add(root.id)
    lines.push(`# ${root.label}`)
    const kids = (children.get(root.id) ?? []).filter((childId) => !visited.has(childId))
    for (const child of kids) walk(child, 1)
    lines.push('')
  }

  const unvisited = active.filter((node) => !visited.has(node.id))
  // Tangents live in the parking lot whether or not they are linked to the map.
  const parked = active.filter((node) => node.role === 'tangent')
  const loose = unvisited.filter((node) => node.role !== 'tangent')

  if (parked.length) {
    lines.push('## Parking lot')
    for (const node of parked) {
      visited.add(node.id)
      lines.push(`- ${node.label}`)
    }
    lines.push('')
  }

  if (loose.length) {
    lines.push('## Unlinked')
    for (const node of loose) {
      visited.add(node.id)
      lines.push(`- ${heading(node.role)}${node.label}`)
    }
    lines.push('')
  }

  const blockerCount = active.filter((node) => node.role === 'blocker').length
  const actionCount = active.filter((node) => node.role === 'action').length
  const summary = [
    `${active.length} idea${active.length === 1 ? '' : 's'}`,
    blockerCount ? `${blockerCount} blocker${blockerCount === 1 ? '' : 's'}` : null,
    actionCount ? `${actionCount} action${actionCount === 1 ? '' : 's'}` : null,
  ]
    .filter(Boolean)
    .join(' · ')

  lines.push('---')
  lines.push(`${summary} · exported ${new Date().toLocaleDateString()} · Voice → 3D Thought Builder`)

  return lines.join('\n').trim()
}
