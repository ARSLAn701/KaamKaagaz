import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { CheckCircle2, FileText, Volume2, Square, AlertTriangle, PencilLine } from 'lucide-react'
import StatusBadge from '../components/StatusBadge'
import { api, formatINR, type PublicReceipt } from '../api/client'
import { useLang } from '../i18n/LangContext'

const TTS_LANG: Record<string, string> = { en: 'en-IN', hi: 'hi-IN', mr: 'mr-IN' }

export default function CustomerPage() {
  const { lang, tr } = useLang()
  const { token } = useParams<{ token: string }>()
  const [receipt, setReceipt] = useState<PublicReceipt | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [speaking, setSpeaking] = useState(false)
  const [showCorrection, setShowCorrection] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!token) return
    api.customerGet(token)
      .then(setReceipt)
      .catch(() => setError('Receipt not found. Please check the link.'))
      .finally(() => setLoading(false))
  }, [token])

  useEffect(() => () => window.speechSynthesis.cancel(), [])

  function summaryText(r: PublicReceipt): string {
    const lines = [
      `KaamKaagaz receipt ${r.receipt_number}.`,
      `Worker ${r.worker_name} ne ${r.service_date} ko ${r.category} ka kaam kiya.`,
      r.reported_problem ? `Problem: ${r.reported_problem}.` : '',
      `Kaam: ${r.work_performed.join(', ')}.`,
      `Total: ${formatINR(r.total_amount)}.`,
      `Payment: ${r.payment_status.replace('_', ' ')}.`,
      r.warranty_duration ? `Warranty: ${r.warranty_duration} ${r.warranty_unit}.` : 'No warranty details were provided.',
    ]
    return lines.filter(Boolean).join(' ')
  }

  function listen() {
    if (!receipt) return
    if (speaking) {
      window.speechSynthesis.cancel()
      setSpeaking(false)
      return
    }
    if (!('speechSynthesis' in window)) {
      setError('Text-to-speech is not supported in this browser.')
      return
    }
    const u = new SpeechSynthesisUtterance(summaryText(receipt))
    u.lang = TTS_LANG[lang] || 'hi-IN'
    u.onend = () => setSpeaking(false)
    u.onerror = () => setSpeaking(false)
    setSpeaking(true)
    window.speechSynthesis.speak(u)
  }

  async function confirm() {
    if (!token) return
    setBusy(true)
    try {
      setReceipt(await api.customerConfirm(token))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function sendCorrection() {
    if (!token || !note.trim()) return
    setBusy(true)
    try {
      setReceipt(await api.customerCorrection(token, note.trim()))
      setShowCorrection(false)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (loading) {
    return <div className="flex min-h-screen items-center justify-center bg-paper"><p className="text-gray-500">{tr('loading')}</p></div>
  }
  if (error || !receipt) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-paper px-4">
        <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center text-sm text-red-700">
          <AlertTriangle className="mx-auto mb-2 h-8 w-8" />
          {error || tr('error')}
        </div>
      </div>
    )
  }

  const confirmed = receipt.current_status === 'CONFIRMED'

  return (
    <div className="min-h-screen bg-paper pb-10">
      <header className="bg-navy-900 px-4 py-4 text-white">
        <div className="mx-auto flex max-w-xl items-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent-500">
            <FileText className="h-5 w-5 text-white" />
          </span>
          <div>
            <p className="text-lg font-bold leading-5">KaamKaagaz</p>
            <p className="text-[11px] text-navy-100">{tr('tagline')}</p>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-xl px-4 pt-5">
        <div className="mb-3 flex items-center justify-between">
          <h1 className="text-xl font-bold text-navy-900">{receipt.receipt_number}</h1>
          <StatusBadge status={receipt.current_status} big />
        </div>

        <div className="space-y-4">
          <section className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
            <dl className="space-y-1.5 text-sm">
              <div className="flex justify-between"><dt className="text-gray-500">{tr('workerName')}</dt><dd className="font-semibold">{receipt.worker_name}</dd></div>
              <div className="flex justify-between"><dt className="text-gray-500">{tr('jobDate')}</dt><dd className="font-semibold">{receipt.service_date}</dd></div>
              <div className="flex justify-between"><dt className="text-gray-500">{tr('category')}</dt><dd className="font-semibold">{receipt.category}</dd></div>
              <div className="flex justify-between"><dt className="text-gray-500">{tr('customer')}</dt><dd className="font-semibold">{receipt.customer_name}</dd></div>
            </dl>
          </section>

          <section className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
            <h2 className="mb-2 font-bold text-navy-900">{tr('workDone')}</h2>
            <p className="text-sm text-gray-600">{tr('reportedProblem')}: {receipt.reported_problem || '—'}</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm">
              {receipt.work_performed.map((w, i) => <li key={i}>{w}</li>)}
            </ul>
          </section>

          <section className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
            <h2 className="mb-2 font-bold text-navy-900">{tr('costBreakdown')}</h2>
            <dl className="space-y-1.5 text-sm">
              {receipt.material_details.map((m, i) => (
                <div key={i} className="flex justify-between">
                  <dt className="text-gray-600">{m.name}{m.quantity ? ` × ${m.quantity}` : ''}</dt>
                  <dd className="font-semibold">{formatINR(m.price)}</dd>
                </div>
              ))}
              <div className="flex justify-between"><dt className="text-gray-600">{tr('labour')}</dt><dd className="font-semibold">{formatINR(receipt.labour_charge)}</dd></div>
              {receipt.additional_charge ? (
                <div className="flex justify-between"><dt className="text-gray-600">{tr('additional')}</dt><dd className="font-semibold">{formatINR(receipt.additional_charge)}</dd></div>
              ) : null}
              <div className="flex justify-between border-t pt-2"><dt className="font-bold">{tr('total')}</dt><dd className="text-lg font-bold text-navy-900">{formatINR(receipt.total_amount)}</dd></div>
              <div className="flex justify-between"><dt className="text-gray-600">{tr('paymentStatus')}</dt><dd className="font-semibold">{receipt.payment_status.replace('_', ' ')}</dd></div>
              <div className="flex justify-between"><dt className="text-gray-600">{tr('paymentMethod')}</dt><dd className="font-semibold">{receipt.payment_method}</dd></div>
              {receipt.outstanding_amount ? (
                <div className="flex justify-between"><dt className="text-gray-600">{tr('outstanding')}</dt><dd className="font-semibold text-red-600">{formatINR(receipt.outstanding_amount)}</dd></div>
              ) : null}
              <div className="flex justify-between"><dt className="text-gray-600">{tr('warranty')}</dt><dd className="font-semibold">{receipt.warranty_duration ? `${receipt.warranty_duration} ${receipt.warranty_unit}` : tr('noWarranty')}</dd></div>
            </dl>
          </section>

          <section className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
            <dl className="space-y-1.5 text-sm">
              <div className="flex justify-between"><dt className="text-gray-600">{tr('version')}</dt><dd className="font-semibold">{receipt.current_version}</dd></div>
              <div className="flex justify-between"><dt className="text-gray-600">{tr('workerVerified')}</dt><dd className="font-semibold">{receipt.worker_verified_at ? new Date(receipt.worker_verified_at).toLocaleString() : '—'}</dd></div>
              <div className="flex justify-between"><dt className="text-gray-600">{tr('customerConfirmed')}</dt><dd className="font-semibold">{receipt.customer_confirmed_at ? new Date(receipt.customer_confirmed_at).toLocaleString() : '—'}</dd></div>
            </dl>
          </section>

          <button
            onClick={listen}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-navy-900 px-4 py-3.5 font-bold text-white"
          >
            {speaking ? <Square className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
            {speaking ? tr('stopListening') : tr('listenSummary')}
          </button>

          {confirmed ? (
            <div className="flex items-center gap-2 rounded-2xl border border-green-200 bg-green-50 p-4 text-green-800">
              <CheckCircle2 className="h-6 w-6 shrink-0" />
              <p className="text-sm font-semibold">
                {tr('confirmedBadge')} — {tr('customerConfirmed')}
                {receipt.customer_confirmed_at ? ` ${new Date(receipt.customer_confirmed_at).toLocaleString()}` : ''}
              </p>
            </div>
          ) : receipt.current_status === 'AWAITING_CUSTOMER_CONFIRMATION' ? (
            <>
              <div className="grid grid-cols-2 gap-3">
                <button
                  onClick={confirm}
                  disabled={busy}
                  className="flex items-center justify-center gap-2 rounded-xl bg-green-600 px-4 py-4 font-bold text-white disabled:opacity-50"
                >
                  <CheckCircle2 className="h-5 w-5" /> {tr('confirmDetails')}
                </button>
                <button
                  onClick={() => setShowCorrection(!showCorrection)}
                  className="flex items-center justify-center gap-2 rounded-xl border-2 border-red-500 px-4 py-4 font-bold text-red-600"
                >
                  <PencilLine className="h-5 w-5" /> {tr('requestCorrection')}
                </button>
              </div>
              {showCorrection && (
                <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
                  <label className="mb-1 block text-sm font-semibold text-navy-900">{tr('correctionNote')}</label>
                  <textarea
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    rows={3}
                    className="w-full rounded-xl border border-gray-300 p-3 text-sm focus:border-accent-500 focus:outline-none"
                  />
                  <button
                    onClick={sendCorrection}
                    disabled={busy || !note.trim()}
                    className="mt-2 w-full rounded-xl bg-red-600 px-4 py-3 font-bold text-white disabled:opacity-50"
                  >
                    {tr('sendCorrection')}
                  </button>
                </div>
              )}
            </>
          ) : receipt.current_status === 'CORRECTION_REQUESTED' ? (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
              Correction requested — the worker has been notified and will send a revised receipt for your review.
            </div>
          ) : (
            <div className="rounded-2xl border border-gray-200 bg-white p-4 text-sm text-gray-600">
              This receipt is still a draft and has not been sent for confirmation yet.
            </div>
          )}

          <p className="text-center text-xs leading-5 text-gray-400">
            This receipt is a record of the service details agreed by the worker and the customer.
            It is a shared service record, not independent proof of payment or a legal warranty guarantee.
          </p>
        </div>
      </main>
    </div>
  )
}
