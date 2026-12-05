import { useEffect, useState } from 'react'
import type { KidAnswer } from '../lib/kidAnswer'

type Props = {
  answer: KidAnswer | null
}

export default function KidAnswerCard({ answer }: Props) {
  const [speaking, setSpeaking] = useState(false)
  const supported = typeof window !== 'undefined' && 'speechSynthesis' in window

  useEffect(() => {
    return () => {
      try {
        window.speechSynthesis?.cancel()
      } catch {
        /* speech is optional */
      }
    }
  }, [])

  const startReading = () => {
    if (!answer || !supported) return
    const synth = window.speechSynthesis
    synth.cancel()
    const utterance = new SpeechSynthesisUtterance(answer.readAloud)
    utterance.rate = 0.92
    utterance.pitch = 1.2
    utterance.onend = () => setSpeaking(false)
    utterance.onerror = () => setSpeaking(false)
    setSpeaking(true)
    synth.speak(utterance)
  }

  const stopReading = () => {
    try {
      window.speechSynthesis?.cancel()
    } catch {
      /* speech is optional */
    }
    setSpeaking(false)
  }

  return (
    <section className="kid-answer" aria-live="polite" aria-label="What Idea Buddy heard">
      <div className="buddy-head">
        <span className="buddy-face" aria-hidden="true">
          🤖
        </span>
        <div>
          <h2>Idea Buddy</h2>
          <span>{answer ? answer.countLine : 'waiting for your voice'}</span>
        </div>
      </div>

      {answer ? (
        <>
          <p className="buddy-greeting">{answer.greeting}</p>
          <p className="buddy-answer">{answer.answer}</p>
          <div className="buddy-next">
            <span>Try this next</span>
            <p>{answer.nextStep}</p>
          </div>
          {supported && (
            <button type="button" className="buddy-read" onClick={speaking ? stopReading : startReading}>
              {speaking ? '⏹ Stop reading' : '🔊 Read it to me'}
            </button>
          )}
        </>
      ) : (
        <p className="buddy-empty">
          Tap the big button and say what is in your head. I’ll tell you what I heard, and what it all adds up to.
        </p>
      )}
    </section>
  )
}
