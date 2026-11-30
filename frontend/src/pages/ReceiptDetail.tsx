import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { AlertTriangle, Download, Link2, RefreshCw, Send } from 'lucide-react'
import Layout from '../components/Layout'
import StatusBadge from '../components/StatusBadge'
import { api, formatINR, type Receipt } from '../api/client'
import { useLang } from '../i18n/LangContext'

export default function ReceiptDetail() {
  const { lang, tr } = useLang()
  const { id } = useParams<{ id: string }>()
  const [receipt, setReceipt] = useState<Receipt | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!id) return
    api.getReceipt(parseInt(id, 10))
      .then(setReceipt)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false))
  }, [id])

  async function submit() {
    if (!receipt) return
    setBusy(true)
    try {
      setReceipt(await api.submit(receipt.id))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function revise() {
    if (!receipt) return
    setBusy(true)
    try {
      setReceipt(await api.revise(receipt.id, {}))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (loading) return <Layout lang={lang}><p className="text-gray-500">{tr('loading')}</p></Layout>
  if (error || !receipt) {
    return (
      <Layout lang={lang}>
        <div className="rounded-xl bg-red-50 p-4 text-sm text-red-700">{tr('error')} {error}</div>
      </Layout>
    )
  }

  const customerUrl = receipt.customer_token
    ? `${window.location.origin}/c/${receipt.customer_token}`
    : ''
  const latestNote = [...(receipt.confirmations || [])]
    .reverse()
    .find((c) => c.confirmation_status === 'correction_requested')

  return (
    <Layout lang={lang}>
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-navy-900">{receipt.receipt_number}</h1>
          <p className="text-sm text-gray-500">{receipt.service_date} · {receipt.category}</p>
        </div>
        <StatusBadge status={receipt.current_status} big />
      </div>

      {latestNote && (
        <div className="mb-4 rounded-xl bg-red-50 p-3 text-sm text-red-800">
          <b>Customer correction:</b> {latestNote.correction_note}
        </div>
      )}
      {error && (
        <div className="mb-4 flex items-start gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-700">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
        </div>
      )}

      <div className="space-y-4">
        <section className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
          <h2 className="mb-2 font-bold text-navy-900">{tr('customer')}</h2>
          <p className="text-sm"><b>{receipt.customer?.name}</b>{receipt.customer?.phone ? ` · ${receipt.customer.phone}` : ''}</p>
          {receipt.location && <p className="text-sm text-gray-500">{receipt.location}</p>}
          <p className="mt-2 text-sm text-gray-500">{tr('workerName')}: {receipt.worker?.name}</p>
        </section>

        <section className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
          <h2 className="mb-2 font-bold text-navy-900">{tr('workDone')}</h2>
          <p className="text-sm text-gray-600">{tr('reportedProblem')}: {receipt.reported_problem || '—'}</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm">
            {receipt.work_performed.map((w, i) => <li key={i}>{w}</li>)}
          </ul>
          {receipt.original_transcript && (
            <details className="mt-2">
              <summary className="cursor-pointer text-xs font-semibold text-gray-500">{tr('transcript')}</summary>
              <p className="mt-1 whitespace-pre-wrap text-sm text-gray-600">{receipt.original_transcript}</p>
            </details>
          )}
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
          </dl>
        </section>

        <section className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
          <h2 className="mb-2 font-bold text-navy-900">{tr('payment')} · {tr('warranty')}</h2>
          <dl className="space-y-1.5 text-sm">
            <div className="flex justify-between"><dt className="text-gray-600">{tr('paymentStatus')}</dt><dd className="font-semibold">{receipt.payment_status.replace('_', ' ')}</dd></div>
            <div className="flex justify-between"><dt className="text-gray-600">{tr('paymentMethod')}</dt><dd className="font-semibold">{receipt.payment_method}</dd></div>
            <div className="flex justify-between"><dt className="text-gray-600">{tr('amountReceived')}</dt><dd className="font-semibold">{formatINR(receipt.amount_received)}</dd></div>
            {receipt.outstanding_amount ? (
              <div className="flex justify-between"><dt className="text-gray-600">{tr('outstanding')}</dt><dd className="font-semibold text-red-600">{formatINR(receipt.outstanding_amount)}</dd></div>
            ) : null}
            <div className="flex justify-between"><dt className="text-gray-600">{tr('warranty')}</dt><dd className="font-semibold">{receipt.warranty_duration ? `${receipt.warranty_duration} ${receipt.warranty_unit}` : tr('noWarranty')}</dd></div>
          </dl>
        </section>

        <section className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
          <h2 className="mb-2 font-bold text-navy-900">{tr('version')} · Verification</h2>
          <dl className="space-y-1.5 text-sm">
            <div className="flex justify-between"><dt className="text-gray-600">{tr('version')}</dt><dd className="font-semibold">{receipt.current_version}</dd></div>
            <div className="flex justify-between"><dt className="text-gray-600">{tr('workerVerified')}</dt><dd className="font-semibold">{receipt.worker_verified_at ? new Date(receipt.worker_verified_at).toLocaleString() : '—'}</dd></div>
            <div className="flex justify-between"><dt className="text-gray-600">{tr('customerConfirmed')}</dt><dd className="font-semibold">{receipt.customer_confirmed_at ? new Date(receipt.customer_confirmed_at).toLocaleString() : '—'}</dd></div>
          </dl>
          {receipt.versions.length > 1 && (
            <details className="mt-2">
              <summary className="cursor-pointer text-xs font-semibold text-gray-500">Version history ({receipt.versions.length})</summary>
              <ul className="mt-1 space-y-1 text-xs text-gray-600">
                {receipt.versions.map((v) => (
                  <li key={v.version_number}>v{v.version_number} — {v.created_by} — {v.created_at ? new Date(v.created_at).toLocaleString() : ''}</li>
                ))}
              </ul>
            </details>
          )}
        </section>

        <div className="flex flex-col gap-2">
          {receipt.current_status === 'DRAFT' || receipt.current_status === 'WORKER_REVIEWED' ? (
            <button onClick={submit} disabled={busy} className="flex items-center justify-center gap-2 rounded-xl bg-accent-500 px-4 py-3.5 font-bold text-white disabled:opacity-50">
              <Send className="h-5 w-5" /> {tr('reviewSend')}
            </button>
          ) : null}
          {receipt.current_status === 'CORRECTION_REQUESTED' ? (
            <button onClick={revise} disabled={busy} className="flex items-center justify-center gap-2 rounded-xl bg-accent-500 px-4 py-3.5 font-bold text-white disabled:opacity-50">
              <RefreshCw className="h-5 w-5" /> Revise &amp; resend to customer
            </button>
          ) : null}
          <a href={api.pdfUrl(receipt.id)} download className="flex items-center justify-center gap-2 rounded-xl bg-navy-900 px-4 py-3.5 font-bold text-white">
            <Download className="h-5 w-5" /> {tr('downloadPdf')}
          </a>
          {customerUrl && (
            <button
              onClick={() => navigator.clipboard.writeText(customerUrl).then(() => setCopied(true))}
              className="flex items-center justify-center gap-2 rounded-xl border-2 border-navy-900 px-4 py-3.5 font-bold text-navy-900"
            >
              <Link2 className="h-5 w-5" /> {copied ? tr('linkCopied') : tr('copyLink')}
            </button>
          )}
          <Link to="/records" className="text-center text-sm font-medium text-gray-500">
            ← {tr('records')}
          </Link>
        </div>
      </div>
    </Layout>
  )
}
