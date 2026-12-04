export type Role = 'anchor' | 'support' | 'blocker' | 'action' | 'tangent' | 'evidence'

export const ROLES: Role[] = ['anchor', 'support', 'blocker', 'action', 'tangent', 'evidence']

export const ROLE_LABEL: Record<Role, string> = {
  anchor: 'Anchor',
  support: 'Support',
  blocker: 'Blocker',
  action: 'Action',
  tangent: 'Tangent',
  evidence: 'Evidence',
}

export type NodePos = { x: number; y: number; z: number; pinned: boolean }

export type IdeaNode = {
  id: string
  label: string
  role: Role
  certainty: number
  mentions: number
  span: [number, number]
  status: 'active' | 'retracted'
  pos?: NodePos
}

export type IdeaEdge = {
  from: string
  to: string
  relation: string
  confidence: number
}

export type IdeaGraph = {
  schemaVersion: 2
  nodes: IdeaNode[]
  edges: IdeaEdge[]
}

export type ClarifyingQuestion = {
  id: string
  kind: 'attach' | 'merge'
  question: string
  fromId: string
  toId: string
  options: { id: string; label: string }[]
}

/** User decisions that survive every recompile of the transcript. */
export type Edits = {
  attach: [string, string][]
  merge: [string, string][]
  hide: string[]
}

export const EMPTY_EDITS: Edits = { attach: [], merge: [], hide: [] }

export const LABEL_LIMIT = 48
export const NODE_CAP = 60
export const SCHEMA_VERSION = 2
