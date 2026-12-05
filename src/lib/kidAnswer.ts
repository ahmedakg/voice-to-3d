import { summarizeGraph } from './summary'
import type { IdeaGraph, Role } from './types'

/** Child-sized names for the roles the compiler detects. */
export const KID_ROLE_LABEL: Record<Role, string> = {
  anchor: 'Big idea',
  support: 'Helper',
  blocker: 'Worry',
  action: 'Next step',
  tangent: 'Side thought',
  evidence: 'Good reason',
}

export type KidAnswer = {
  greeting: string
  answer: string
  nextStep: string
  countLine: string
  readAloud: string
}

const GREETINGS = [
  'Wow — I listened to every word!',
  'What a lot of thinking. Nice work!',
  'I heard you! Let’s look at what you said.',
  'Your ideas came through loud and clear!',
]

function quoteAll(labels: string[]): string {
  const quoted = labels.map((label) => `“${label}”`)
  if (quoted.length <= 1) return quoted[0] ?? ''
  if (quoted.length === 2) return `${quoted[0]} and ${quoted[1]}`
  return `${quoted.slice(0, -1).join(', ')} and ${quoted[quoted.length - 1]}`
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`
}

/** One friendly line about the shape of the map, in words a child can read. */
export function kidCountLine(graph: IdeaGraph): string {
  const { ideas, clusters, orphans } = summarizeGraph(graph)
  if (ideas === 0) return 'No ideas yet — your first one can be tiny.'

  const parts = [plural(ideas, 'idea', 'ideas')]
  if (clusters > 0) {
    parts.push(`${plural(clusters, 'group', 'groups')} that ${clusters === 1 ? 'fits' : 'fit'} together`)
  }
  parts.push(`${orphans} on its own`)
  return `You have ${parts.join(' · ')}`
}

/**
 * Turns the map back into something the child can hear: what the big idea is,
 * what helps it, what feels tricky, and one small next step. Deterministic and
 * on-device — it reflects the child's own words instead of inventing facts.
 */
export function buildKidAnswer(graph: IdeaGraph): KidAnswer | null {
  const active = graph.nodes.filter((node) => node.status === 'active')
  if (active.length === 0) return null

  const anchor = active.find((node) => node.role === 'anchor') ?? active[0]
  const supports = active.filter((node) => node.role === 'support').map((node) => node.label)
  const reasons = active.filter((node) => node.role === 'evidence').map((node) => node.label)
  const actions = active.filter((node) => node.role === 'action').map((node) => node.label)
  const worries = active.filter((node) => node.role === 'blocker').map((node) => node.label)
  const sides = active.filter((node) => node.role === 'tangent')

  const sentences: string[] = [`Your big idea is “${anchor.label}”.`]
  if (supports.length) sentences.push(`It grows with ${quoteAll(supports.slice(0, 2))}.`)
  if (reasons.length) sentences.push(`You even found a good reason: ${quoteAll(reasons.slice(0, 2))}.`)
  if (worries.length) {
    sentences.push(
      `Something feels tricky: ${quoteAll(worries.slice(0, 2))}. That’s okay — I kept it on your map so it doesn’t get lost.`,
    )
  }
  if (sides.length) {
    sentences.push(`You parked ${plural(sides.length, 'side thought', 'side thoughts')} for later.`)
  }

  const nextStep = actions.length
    ? `Start with “${actions[0]}”.`
    : `Add one tiny detail about “${anchor.label}”.`
  sentences.push(nextStep)

  const greeting = GREETINGS[active.length % GREETINGS.length]
  const answer = sentences.join(' ')

  return {
    greeting,
    answer,
    nextStep,
    countLine: kidCountLine(graph),
    readAloud: `${greeting} ${answer}`,
  }
}
