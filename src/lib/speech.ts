export type SpeechErrorKind = 'fatal' | 'retry' | 'ignore'

/** Give up after this many consecutive non-fatal recognition errors. */
export const MAX_SPEECH_RETRIES = 3

export function classifySpeechError(error: string): SpeechErrorKind {
  if (error === 'not-allowed' || error === 'service-not-allowed' || error === 'audio-capture') return 'fatal'
  if (error === 'no-speech' || error === 'aborted') return 'ignore'
  return 'retry'
}

export function shouldRetrySpeech(kind: SpeechErrorKind, consecutiveErrors: number): boolean {
  return kind === 'retry' && consecutiveErrors < MAX_SPEECH_RETRIES
}
