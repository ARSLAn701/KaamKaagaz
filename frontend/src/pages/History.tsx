import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Mic, Search, Square, AlertTriangle } from 'lucide-react'
import Layout from '../components/Layout'
import StatusBadge from '../components/StatusBadge'
import { api, formatINR, type Receipt } from '../api/client'
import { useLang } from '../i18n/LangContext'

declare global {
  interface Window {
    SpeechRecognition?: new () => {
      lang: string
      interimResults: boolean
      continuous: boolean
      onresult: ((e: { resultIndex: number; results: { isFinal: boolean; 0: { transcript: string } }[] }) => void) | null
      onerror: ((e: { error: string }) => void) | null
      onend: (() => void) | null
      start: () => void
      stop: () => void
    }
    webkitSpeechRecognition?: Window['SpeechRecognition']
  }
}

const RECOG_LANG: Record<string, string> = { en: 'en-IN', hi: 'hi-IN', mr: 'mr-IN' }

export default function History() {
  const { lang, tr } = useLang()
  const nav = useNavigate()
  const [params] = useSearchParams()
  const [query, setQuery] = useState('')
  const [receipts, setReceipts] = useState<Receipt[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [listening, setListening] = useState(false)
  const [searched, setSearched] = useState(false)

  useEffect(() => {
    const filter = params.get('filter')
    if (filter === 'pending') {
      api.listReceipts('AWAITING_CUSTOMER_CONFIRMATION')
        .then(setReceipts)
        .catch((e) => setError(e.message))
        .finally(() => setLoading(false))
    } else {
      api.listReceipts()
        .then(setReceipts)
        .catch((e) => setError(e.message))
        .finally(() => setLoading(false))
    }
  }, [params])

  async function doSearch(q: string) {
    const text = q.trim()
    setQuery(text)
    if (!text) {
      setSearched(false)
      const all = await api.listReceipts()
      setReceipts(all)
      return
    }
    setLoading(true)
    try {
      const res = await api.searchReceipts(text)
      setReceipts(res)
      setSearched(true)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }

  function voiceSearch() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!SR) {
      setError(tr('speechUnsupported'))
      return
    }
    const recog = new SR()
    recog.lang = RECOG_LANG[lang] || 'hi-IN'
    recog.interimResults = false
    recog.continuous = false
    recog.onresult = (e) => {
      const text = e.results[0][0].transcript
      setListening(false)
      doSearch(text)
    }
    recog.onerror = () => setListening(false)
    recog.onend = () => setListening(false)
    setListening(true)
    try {
      recog.start()
    } catch {
      setListening(false)
    }
  }

  return (
    <Layout lang={lang} title={tr('records')}>
      <div className="mb-4 flex gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            value={query}
            onChange={(e) => doSearch(e.target.value)}
            placeholder={tr('searchPlaceholder')}
            className="w-full rounded-xl border border-gray-300 bg-white py-3 pl-9 pr-3 text-sm focus:border-accent-500 focus:outline-none"
          />
        </div>
        <button
          onClick={listening ? undefined : voiceSearch}
          className={`flex items-center gap-1 rounded-xl px-4 py-3 text-sm font-semibold text-white ${listening ? 'bg-red-500' : 'bg-accent-500'}`}
          aria-label={tr('voiceSearch')}
        >
          {listening ? <Square className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          {listening ? tr('listening') : tr('voiceSearch')}
        </button>
      </div>

      <p className="mb-3 text-xs text-gray-500">
        Try: “Rahul Sharma ka AC repair”, “unpaid”, “pending”, “plumbing”…
      </p>

      {error && (
        <div className="mb-4 flex items-start gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-700">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
        </div>
      )}
      {loading && <p className="text-gray-500">{tr('loading')}</p>}

      {!loading && receipts.length === 0 && (
        <div className="rounded-2xl border border-gray-200 bg-white p-6 text-center shadow-sm">
          <p className="font-semibold text-navy-900">{tr('noRecords')}</p>
          {searched && query && (
            <p className="mt-1 text-sm text-gray-500">“{query}” — no matching service record was found.</p>
          )}
        </div>
      )}

      <div className="space-y-2">
        {receipts.map((r) => (
          <button
            key={r.id}
            onClick={() => nav(`/records/${r.id}`)}
            className="flex w-full items-center justify-between gap-2 rounded-2xl border border-gray-200 bg-white p-3 text-left shadow-sm"
          >
            <span className="min-w-0">
              <span className="block truncate font-semibold text-navy-900">{r.customer?.name}</span>
              <span className="block text-xs text-gray-500">
                {r.receipt_number} · {r.category} · {r.service_date}
              </span>
              <span className="block text-xs font-semibold text-navy-900">{formatINR(r.total_amount)}</span>
            </span>
            <StatusBadge status={r.current_status} />
          </button>
        ))}
      </div>
    </Layout>
  )
}
