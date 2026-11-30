import { useEffect, useRef, useState } from 'react'
import { Mic, Square, RotateCcw, Pencil, Volume2, AlertTriangle } from 'lucide-react'
import type { Lang } from '../i18n/translations'
import { t } from '../i18n/translations'

// Minimal Web Speech API typings (not in the default TS DOM lib).
interface SpeechRecognitionResultLike {
  isFinal: boolean
  0: { transcript: string }
}
interface SpeechRecognitionEventLike {
  resultIndex: number
  results: SpeechRecognitionResultLike[]
}
interface SpeechRecognitionLike {
  lang: string
  interimResults: boolean
  continuous: boolean
  onresult: ((e: SpeechRecognitionEventLike) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
}
declare global {
  interface Window {
    SpeechRecognition?: new () => SpeechRecognitionLike
    webkitSpeechRecognition?: new () => SpeechRecognitionLike
  }
}

const RECOG_LANG: Record<Lang, string> = { en: 'en-IN', hi: 'hi-IN', mr: 'mr-IN' }

export const SAMPLE_TRANSCRIPTS = [
  'Rahul Sharma ke ghar AC repair kiya. Gas refill 1200 rupaye ka, capacitor 450 rupaye ka, labour 500 rupaye. Total 2150 rupaye. 30 din ki warranty hai. Cash payment mil gaya.',
  'Priya Patil ke ghar kitchen tap leakage repair kiya. Washer replace kiya 80 rupaye ka, labour 300 rupaye. Total 380 rupaye. 7 din ki warranty di hai. Payment abhi nahi mila.',
  'Amit Verma ke ghar switchboard repair kiya. Do switch badle 200 rupaye ke, wiring 150 rupaye ki, labour 400 rupaye. Total 750 rupaye. 15 din ki warranty hai. UPI se payment mil gaya.',
]

export default function VoiceRecorder({
  lang,
  transcript,
  onTranscript,
}: {
  lang: Lang
  transcript: string
  onTranscript: (text: string) => void
}) {
  const [recording, setRecording] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [speechSupported] = useState(
    () => typeof window !== 'undefined' &&
      !!(window.SpeechRecognition || window.webkitSpeechRecognition),
  )
  const [mediaSupported] = useState(
    () => typeof navigator !== 'undefined' &&
      !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia),
  )
  const mediaRecorder = useRef<MediaRecorder | null>(null)
  const recognition = useRef<SpeechRecognitionLike | null>(null)
  const timer = useRef<number | null>(null)
  const liveText = useRef('')

  useEffect(() => () => {
    if (timer.current) window.clearInterval(timer.current)
    if (mediaRecorder.current && mediaRecorder.current.state !== 'inactive') {
      mediaRecorder.current.stop()
    }
    if (recognition.current) recognition.current.stop()
  }, [])

  const fmt = (s: number) =>
    `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`

  async function startRecording() {
    setError(null)
    liveText.current = transcript
    // 1) MediaRecorder — real audio capture (kept locally, never uploaded).
    if (mediaSupported) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
        const rec = new MediaRecorder(stream)
        rec.onstop = () => stream.getTracks().forEach((tr) => tr.stop())
        rec.start()
        mediaRecorder.current = rec
      } catch (e) {
        if ((e as DOMException).name === 'NotAllowedError') {
          setError(t(lang, 'micDenied'))
          return
        }
        // MediaRecorder failure is not fatal: speech recognition may still work.
      }
    }
    // 2) Web Speech API — live transcription when supported.
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition
    if (SR) {
      try {
        const recog = new SR()
        recog.lang = RECOG_LANG[lang]
        recog.interimResults = true
        recog.continuous = true
        recog.onresult = (e) => {
          let finalText = liveText.current
          for (let i = e.resultIndex; i < e.results.length; i++) {
            const res = e.results[i]
            if (res.isFinal) {
              finalText = (finalText ? finalText + ' ' : '') + res[0].transcript.trim()
            }
          }
          liveText.current = finalText
          onTranscript(finalText)
        }
        recog.onerror = (e) => {
          if (e.error === 'not-allowed') setError(t(lang, 'micDenied'))
        }
        recog.start()
        recognition.current = recog
      } catch {
        setError(t(lang, 'speechUnsupported'))
      }
    } else {
      setError(t(lang, 'speechUnsupported'))
    }
    setRecording(true)
    setSeconds(0)
    timer.current = window.setInterval(() => setSeconds((s) => s + 1), 1000)
  }

  function stopRecording() {
    if (timer.current) window.clearInterval(timer.current)
    if (mediaRecorder.current && mediaRecorder.current.state !== 'inactive') {
      mediaRecorder.current.stop()
    }
    if (recognition.current) {
      try { recognition.current.stop() } catch { /* already stopped */ }
      recognition.current = null
    }
    setRecording(false)
  }

  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
      <p className="mb-4 text-center text-sm text-gray-600">{t(lang, 'speakInstruction')}</p>

      <div className="flex flex-col items-center gap-3">
        {recording ? (
          <>
            <button
              onClick={stopRecording}
              className="flex h-20 w-20 items-center justify-center rounded-full bg-red-500 text-white shadow-lg ring-4 ring-red-200"
              aria-label={t(lang, 'stopRecording')}
            >
              <Square className="h-8 w-8" />
            </button>
            <p className="flex items-center gap-2 text-sm font-semibold text-red-600">
              <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-red-500" />
              {t(lang, 'listening')} · {fmt(seconds)}
            </p>
            <button onClick={stopRecording} className="rounded-full bg-navy-900 px-5 py-2 text-sm font-semibold text-white">
              {t(lang, 'stopRecording')}
            </button>
          </>
        ) : (
          <>
            <button
              onClick={startRecording}
              className="flex h-20 w-20 items-center justify-center rounded-full bg-accent-500 text-white shadow-lg ring-4 ring-orange-200 transition hover:bg-accent-600"
              aria-label={t(lang, 'startRecording')}
            >
              <Mic className="h-9 w-9" />
            </button>
            <p className="text-sm font-semibold text-navy-900">{t(lang, 'startRecording')}</p>
            {seconds > 0 && (
              <p className="text-xs text-gray-500">Last recording: {fmt(seconds)}</p>
            )}
          </>
        )}
      </div>

      {!speechSupported && (
        <div className="mt-4 flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{t(lang, 'speechUnsupported')}</span>
        </div>
      )}
      {error && speechSupported && (
        <div className="mt-4 flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="mt-4">
        <div className="mb-2 flex items-center justify-between">
          <label className="text-sm font-semibold text-navy-900">{t(lang, 'transcript')}</label>
          <div className="flex gap-2">
            {transcript && (
              <>
                <button
                  onClick={() => setEditing(!editing)}
                  className="flex items-center gap-1 rounded-lg border border-gray-300 px-2.5 py-1 text-xs font-medium text-gray-700"
                >
                  <Pencil className="h-3.5 w-3.5" /> {t(lang, 'editTranscript')}
                </button>
                <button
                  onClick={() => { onTranscript(''); setEditing(false) }}
                  className="flex items-center gap-1 rounded-lg border border-gray-300 px-2.5 py-1 text-xs font-medium text-gray-700"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> {t(lang, 'retry')}
                </button>
              </>
            )}
          </div>
        </div>
        {editing ? (
          <textarea
            value={transcript}
            onChange={(e) => onTranscript(e.target.value)}
            rows={5}
            className="w-full rounded-xl border border-gray-300 p-3 text-sm focus:border-accent-500 focus:outline-none"
          />
        ) : (
          <p className="min-h-[72px] whitespace-pre-wrap rounded-xl bg-paper p-3 text-sm text-gray-800">
            {transcript || <span className="text-gray-400">{t(lang, 'typeInstead')}…</span>}
          </p>
        )}
        <textarea
          value={editing ? transcript : ''}
          onChange={(e) => onTranscript(e.target.value)}
          placeholder={t(lang, 'typeInstead') + '…'}
          rows={3}
          className="mt-2 w-full rounded-xl border border-gray-300 p-3 text-sm focus:border-accent-500 focus:outline-none"
        />
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            onClick={() => onTranscript(SAMPLE_TRANSCRIPTS[0])}
            className="flex items-center gap-1 rounded-full bg-accent-50 px-3 py-1.5 text-xs font-semibold text-accent-600"
          >
            <Volume2 className="h-3.5 w-3.5" /> {t(lang, 'trySample')} — AC Repair
          </button>
          <button
            onClick={() => onTranscript(SAMPLE_TRANSCRIPTS[1])}
            className="flex items-center gap-1 rounded-full bg-accent-50 px-3 py-1.5 text-xs font-semibold text-accent-600"
          >
            <Volume2 className="h-3.5 w-3.5" /> {t(lang, 'trySample')} — Plumbing
          </button>
          <button
            onClick={() => onTranscript(SAMPLE_TRANSCRIPTS[2])}
            className="flex items-center gap-1 rounded-full bg-accent-50 px-3 py-1.5 text-xs font-semibold text-accent-600"
          >
            <Volume2 className="h-3.5 w-3.5" /> {t(lang, 'trySample')} — Electrical
          </button>
        </div>
      </div>
    </div>
  )
}
