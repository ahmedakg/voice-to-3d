import type { IdeaGraph, Role } from './types'

export type SimNode = {
  id: string
  role: Role
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  pinned: boolean
}

export type Sim = {
  nodes: SimNode[]
  index: Map<string, number>
  links: Array<[number, number]>
  step: (dt: number) => number
  positions: () => Record<string, { x: number; y: number; z: number }>
}

function hash(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** Deterministic unit value for a node id and salt. Same id → same start position. */
function rand(id: string, salt: number): number {
  const h = hash(`${id}:${salt}`)
  return (h % 10000) / 10000
}

export const TANGENT_RADIUS = 8.4

export function createSim(graph: IdeaGraph): Sim {
  const nodes: SimNode[] = graph.nodes.map((node, i) => {
    if (node.pos) {
      return {
        id: node.id,
        role: node.role,
        x: node.pos.x,
        y: node.pos.y,
        z: node.pos.z,
        vx: 0,
        vy: 0,
        vz: 0,
        pinned: node.pos.pinned,
      }
    }

    if (node.role === 'anchor') {
      return { id: node.id, role: node.role, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, pinned: false }
    }

    if (node.role === 'tangent') {
      const angle = (i / Math.max(graph.nodes.length, 1)) * Math.PI * 2 + rand(node.id, 1) * 0.6
      return {
        id: node.id,
        role: node.role,
        x: Math.cos(angle) * TANGENT_RADIUS,
        y: (rand(node.id, 2) - 0.5) * 1.8,
        z: Math.sin(angle) * TANGENT_RADIUS,
        vx: 0,
        vy: 0,
        vz: 0,
        pinned: false,
      }
    }

    const radius = 2.6 + rand(node.id, 3) * 3.2
    const theta = rand(node.id, 4) * Math.PI * 2
    const phi = Math.acos(2 * rand(node.id, 5) - 1)
    return {
      id: node.id,
      role: node.role,
      x: radius * Math.sin(phi) * Math.cos(theta),
      y: radius * Math.cos(phi) * 0.8,
      z: radius * Math.sin(phi) * Math.sin(theta),
      vx: 0,
      vy: 0,
      vz: 0,
      pinned: false,
    }
  })

  const index = new Map(nodes.map((node, i) => [node.id, i]))
  const links: Array<[number, number]> = []
  for (const edge of graph.edges) {
    const from = index.get(edge.from)
    const to = index.get(edge.to)
    if (from === undefined || to === undefined) continue
    links.push([from, to])
  }

  const repulsion = 9
  const spring = 0.9
  const rest = 2.9
  const center = 0.055

  const step = (dt: number): number => {
    const f = Math.min(Math.max(dt, 0.001), 0.04)

    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i]
      if (a.pinned) continue
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j]
        const dx = b.x - a.x
        const dy = b.y - a.y
        const dz = b.z - a.z
        const d2 = dx * dx + dy * dy + dz * dz
        if (d2 < 0.0004) {
          const jitter = rand(a.id + b.id, 7) * 0.05
          a.x += jitter
          b.x -= jitter
          continue
        }
        const d = Math.sqrt(d2)
        const force = Math.min(repulsion / (d2 + 0.8), 5) * f
        const fx = (dx / d) * force
        const fy = (dy / d) * force
        const fz = (dz / d) * force
        a.vx -= fx
        a.vy -= fy
        a.vz -= fz
        if (!b.pinned) {
          b.vx += fx
          b.vy += fy
          b.vz += fz
        }
      }
    }

    for (const [from, to] of links) {
      const a = nodes[from]
      const b = nodes[to]
      const dx = b.x - a.x
      const dy = b.y - a.y
      const dz = b.z - a.z
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 0.001
      const desired = a.role === 'tangent' || b.role === 'tangent' ? rest + 1.1 : rest
      const force = (d - desired) * spring * f
      const fx = (dx / d) * force
      const fy = (dy / d) * force
      const fz = (dz / d) * force
      if (!a.pinned) {
        a.vx += fx
        a.vy += fy
        a.vz += fz
      }
      if (!b.pinned) {
        b.vx -= fx
        b.vy -= fy
        b.vz -= fz
      }
    }

    let energy = 0
    for (const node of nodes) {
      if (node.pinned) continue

      // Calm gravity toward the centre; the anchor sits at the centre.
      const pull = node.role === 'anchor' ? center * 8 : center
      node.vx -= node.x * pull * f * 60
      node.vy -= node.y * pull * f * 60
      node.vz -= node.z * pull * f * 60

      if (node.role === 'tangent') {
        // Tangents orbit the periphery in a parking ring.
        const horizontal = Math.hypot(node.x, node.z)
        const angle = horizontal < 0.001 ? rand(node.id, 8) * Math.PI * 2 : Math.atan2(node.z, node.x)
        const tx = Math.cos(angle) * TANGENT_RADIUS
        const tz = Math.sin(angle) * TANGENT_RADIUS
        node.vx += (tx - node.x) * 0.22 * f * 60
        node.vz += (tz - node.z) * 0.22 * f * 60
        node.vy += (0 - node.y) * 0.06 * f * 60
      }

      const damping = Math.pow(0.9, f * 60)
      node.vx *= damping
      node.vy *= damping
      node.vz *= damping

      const speed = Math.hypot(node.vx, node.vy, node.vz)
      if (speed > 6) {
        const scale = 6 / speed
        node.vx *= scale
        node.vy *= scale
        node.vz *= scale
      }

      node.x += node.vx * f * 60 * 0.016
      node.y += node.vy * f * 60 * 0.016
      node.z += node.vz * f * 60 * 0.016

      const distance = Math.hypot(node.x, node.y, node.z)
      if (distance > 18) {
        const scale = 18 / distance
        node.x *= scale
        node.y *= scale
        node.z *= scale
      }

      energy += node.vx * node.vx + node.vy * node.vy + node.vz * node.vz
    }

    return energy
  }

  const positions = () => {
    const out: Record<string, { x: number; y: number; z: number }> = {}
    for (const node of nodes) out[node.id] = { x: node.x, y: node.y, z: node.z }
    return out
  }

  return { nodes, index, links, step, positions }
}
