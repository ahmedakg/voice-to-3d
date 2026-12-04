import { describe, expect, it } from 'vitest'
import { MAX_SPEECH_RETRIES, classifySpeechError, shouldRetrySpeech } from './speech'

describe('speech restart policy', () => {
  it('treats permission and missing-microphone errors as fatal', () => {
    expect(classifySpeechError('not-allowed')).toBe('fatal')
    expect(classifySpeechError('service-not-allowed')).toBe('fatal')
    expect(classifySpeechError('audio-capture')).toBe('fatal')
    expect(shouldRetrySpeech('fatal', 0)).toBe(false)
    expect(shouldRetrySpeech('fatal', 1)).toBe(false)
  })

  it('does not count silence or a user abort as failures', () => {
    expect(classifySpeechError('no-speech')).toBe('ignore')
    expect(classifySpeechError('aborted')).toBe('ignore')
    expect(shouldRetrySpeech('ignore', 0)).toBe(false)
  })

  it('retries transient errors but stops at the retry cap', () => {
    expect(classifySpeechError('network')).toBe('retry')
    expect(classifySpeechError('language-not-supported')).toBe('retry')

    for (let attempt = 0; attempt < MAX_SPEECH_RETRIES; attempt++) {
      expect(shouldRetrySpeech('retry', attempt)).toBe(true)
    }
    expect(shouldRetrySpeech('retry', MAX_SPEECH_RETRIES)).toBe(false)
    expect(shouldRetrySpeech('retry', MAX_SPEECH_RETRIES + 5)).toBe(false)
  })
})
