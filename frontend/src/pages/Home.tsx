import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Mic, Search, User, Clock, CheckCircle2, FileText, AlertTriangle } from 'lucide-react'
import Layout from '../components/Layout'
import StatusBadge from '../components/StatusBadge'
import { api, formatINR, type Receipt, type Worker } from '../api/client'
import { useLang } from '../i18n/LangContext'

export default function Home() {
  const { lang, tr } = useLang()
  const nav = useNavigate()
  const [worker, setWorker] = useState<Worker | null>(null)
  const [receipts, setReceipts] = useState<Receipt[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    Promise.all([api.getWorker(), api.listReceipts()])
      .then(([w, r]) => {
        setWorker(w)
        setReceipts(r)
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false))
  }, [])

  const total = receipts.length
  const confirmed = receipts.filter((r) => r.current_status === 'CONFIRMED').length
  const awaiting = receipts.filter(
    (r) => r.current_status === 'AWAITING_CUSTOMER_CONFIRMATION' ||
      r.current_status === 'CORRECTION_REQUESTED' ||
      r.current_status === 'REVISED',
  )
  const pendingList = receipts.filter(
    (r) => r.current_status === 'AWAITING_CUSTOMER_CONFIRMATION' ||
      r.current_status === 'CORRECTION_REQUESTED',
  ).slice(0, 5)

  return (
    <Layout lang={lang}>
      {loading && <p className="text-gray-500">{tr('loading')}</p>}
      {error && (
        <div className="mb-4 flex items-start gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-700">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {tr('error')} ({error})
        </div>
      )}
      {worker && (
        <p className="mb-4 text-sm text-gray-600">
          {tr('home')} · <span className="font-semibold text-navy-900">{worker.name}</span>
          {worker.business_name ? ` — ${worker.business_name}` : ''} · {worker.service_category}
        </p>
      )}

      <button
        onClick={() => nav('/new')}
        className="flex w-full items-center justify-center gap-3 rounded-2xl bg-accent-500 px-6 py-5 text-xl font-bold text-white shadow-lg transition hover:bg-accent-600"
      >
        <Mic className="h-7 w-7" />
        {tr('newReceipt')}
      </button>

      <div className="mt-4 grid grid-cols-3 gap-3">
        <div className="rounded-2xl border border-gray-200 bg-white p-3 text-center shadow-sm">
          <p className="text-2xl font-bold text-navy-900">{total}</p>
          <p className="text-xs text-gray-500">{tr('totalJobs')}</p>
        </div>
        <div className="rounded-2xl border border-gray-200 bg-white p-3 text-center shadow-sm">
          <p className="flex items-center justify-center gap-1 text-2xl font-bold text-green-700">
            <CheckCircle2 className="h-5 w-5" /> {confirmed}
          </p>
          <p className="text-xs text-gray-500">{tr('confirmed')}</p>
        </div>
        <div className="rounded-2xl border border-gray-200 bg-white p-3 text-center shadow-sm">
          <p className="flex items-center justify-center gap-1 text-2xl font-bold text-sky-700">
            <Clock className="h-5 w-5" /> {awaiting.length}
          </p>
          <p className="text-xs text-gray-500">{tr('awaiting')}</p>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-3 gap-3">
        <Link to="/records" className="flex flex-col items-center gap-1 rounded-2xl border border-gray-200 bg-white p-3 text-center shadow-sm">
          <FileText className="h-5 w-5 text-navy-900" />
          <span className="text-xs font-medium">{tr('records')}</span>
        </Link>
        <Link to="/records?filter=pending" className="flex flex-col items-center gap-1 rounded-2xl border border-gray-200 bg-white p-3 text-center shadow-sm">
          <Clock className="h-5 w-5 text-navy-900" />
          <span className="text-xs font-medium">{tr('pending')}</span>
        </Link>
        <Link to="/profile" className="flex flex-col items-center gap-1 rounded-2xl border border-gray-200 bg-white p-3 text-center shadow-sm">
          <User className="h-5 w-5 text-navy-900" />
          <span className="text-xs font-medium">{tr('profile')}</span>
        </Link>
      </div>

      <div className="mt-6">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-lg font-bold text-navy-900">{tr('pending')}</h2>
          <Link to="/records" className="flex items-center gap-1 text-sm font-medium text-accent-600">
            <Search className="h-4 w-4" /> {tr('search')}
          </Link>
        </div>
        {pendingList.length === 0 ? (
          <p className="rounded-2xl border border-gray-200 bg-white p-4 text-sm text-gray-500 shadow-sm">
            {tr('noRecords')}
          </p>
        ) : (
          <div className="space-y-2">
            {pendingList.map((r) => (
              <button
                key={r.id}
                onClick={() => nav(`/records/${r.id}`)}
                className="flex w-full items-center justify-between rounded-2xl border border-gray-200 bg-white p-3 text-left shadow-sm"
              >
                <span>
                  <span className="block font-semibold text-navy-900">{r.customer?.name}</span>
                  <span className="block text-xs text-gray-500">
                    {r.receipt_number} · {r.category} · {r.service_date} · {formatINR(r.total_amount)}
                  </span>
                </span>
                <StatusBadge status={r.current_status} />
              </button>
            ))}
          </div>
        )}
      </div>
    </Layout>
  )
}
