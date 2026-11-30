import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertTriangle, ArrowLeft, ArrowRight, CheckCircle2, Copy, Plus, Trash2, Mic } from 'lucide-react'
import Layout from '../components/Layout'
import StatusBadge from '../components/StatusBadge'
import VoiceRecorder from '../components/VoiceRecorder'
import { api, formatINR, type ClarificationQuestion, type ExtractionResult, type Material, type Receipt } from '../api/client'
import { useLang } from '../i18n/LangContext'

const CATEGORIES = ['Electrical', 'Plumbing', 'AC Repair', 'Appliance Repair', 'Other']

export default function NewReceipt() {
  const { lang, tr } = useLang()
  const nav = useNavigate()
  const [step, setStep] = useState(1)
  const [receipt, setReceipt] = useState<Receipt | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // Step 1 fields
  const [customerName, setCustomerName] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [location, setLocation] = useState('')
  const [category, setCategory] = useState('Electrical')
  const [serviceDate, setServiceDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [suggestedCategory, setSuggestedCategory] = useState<string | null>(null)

  // Step 2 fields
  const [transcript, setTranscript] = useState('')
  const [extraction, setExtraction] = useState<ExtractionResult | null>(null)
  const [questions, setQuestions] = useState<ClarificationQuestion[]>([])
  const [dismissed, setDismissed] = useState<Set<string>>(new Set())

  // Step 4 edit state (mirrors receipt fields)
  const [materials, setMaterials] = useState<Material[]>([])
  const [labour, setLabour] = useState<string>('')
  const [additional, setAdditional] = useState<string>('')
  const [paymentStatus, setPaymentStatus] = useState('unknown')
  const [paymentMethod, setPaymentMethod] = useState('unknown')
  const [amountReceived, setAmountReceived] = useState<string>('')
  const [warrantyDuration, setWarrantyDuration] = useState<string>('')
  const [warrantyUnit, setWarrantyUnit] = useState('days')
  const [warrantyTerms, setWarrantyTerms] = useState('')
  const [workPerformed, setWorkPerformed] = useState<string[]>([])
  const [reportedProblem, setReportedProblem] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (receipt) {
      setMaterials(receipt.material_details || [])
      setLabour(receipt.labour_charge != null ? String(receipt.labour_charge) : '')
      setAdditional(receipt.additional_charge != null ? String(receipt.additional_charge) : '')
      setPaymentStatus(receipt.payment_status)
      setPaymentMethod(receipt.payment_method)
      setAmountReceived(receipt.amount_received != null ? String(receipt.amount_received) : '')
      setWarrantyDuration(receipt.warranty_duration != null ? String(receipt.warranty_duration) : '')
      setWarrantyUnit(receipt.warranty_unit || 'days')
      setWarrantyTerms(receipt.warranty_terms || '')
      setWorkPerformed(receipt.work_performed || [])
      setReportedProblem(receipt.reported_problem || '')
    }
  }, [receipt])

  const computedTotal = () => {
    const mat = materials.reduce((s, m) => s + (m.price || 0), 0)
    return mat + (parseFloat(labour) || 0) + (parseFloat(additional) || 0)
  }
  const hasPriced = materials.some((m) => m.price != null) || labour !== '' || additional !== ''

  async function createReceipt() {
    if (!customerName.trim()) {
      setError(tr('customer') + ' — ' + tr('name'))
      return
    }
    setBusy(true)
    setError(null)
    try {
      const r = await api.createReceipt({
        customer_name: customerName.trim(),
        customer_phone: customerPhone.trim() || undefined,
        category,
        service_date: serviceDate,
        location: location.trim() || undefined,
      })
      setReceipt(r)
      setStep(2)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function runExtraction() {
    if (!receipt || !transcript.trim()) return
    setBusy(true)
    setError(null)
    try {
      const res = await api.extract(receipt.id, transcript.trim())
      setExtraction(res.extraction)
      setQuestions(res.clarification_questions)
      setReceipt(res.receipt)
      if (res.extraction.service.category && res.extraction.service.category !== category) {
        setSuggestedCategory(res.extraction.service.category)
      }
      setStep(3)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  function parseNumber(text: string): number | null {
    const m = text.replace(/,/g, '').match(/(\d+(?:\.\d+)?)/)
    return m ? parseFloat(m[1]) : null
  }

  async function answerQuestion(q: ClarificationQuestion, answer: string) {
    if (!receipt) return
    const val = parseNumber(answer)
    const body: Record<string, unknown> = {}
    if (q.field.startsWith('material_price:')) {
      const name = q.field.split(':')[1]
      if (val === null) return
      body.material_details = materials.map((m) =>
        m.name === name ? { ...m, price: val } : m,
      )
    } else if (q.field === 'labour_charge') {
      if (val === null) return
      body.labour_charge = val
    } else if (q.field === 'warranty') {
      if (val === null) return
      body.warranty_duration = val
      body.warranty_unit = /mahina|month/i.test(answer) ? 'months' : 'days'
      body.warranty_terms = `${val} ${/mahina|month/i.test(answer) ? 'month' : 'day'} warranty`
    } else if (q.field === 'payment_status') {
      const low = answer.toLowerCase()
      if (/nahi|pending|baad|udhaar|unpaid/.test(low)) {
        body.payment_status = 'unpaid'
      } else if (/upi|phonepe|gpay|paytm/.test(low)) {
        body.payment_status = 'paid'
        body.payment_method = 'upi'
      } else if (/cash|nagad|rokad/.test(low)) {
        body.payment_status = 'paid'
        body.payment_method = 'cash'
      } else if (/online|card/.test(low)) {
        body.payment_status = 'paid'
        body.payment_method = 'online'
      } else {
        body.payment_status = 'paid'
        body.payment_method = 'cash'
      }
    } else if (q.field === 'customer_name') {
      return
    }
    try {
      const updated = await api.updateReceipt(receipt.id, body)
      setReceipt(updated)
      setQuestions((qs) => qs.filter((x) => x.field !== q.field))
    } catch (e) {
      setError((e as Error).message)
    }
  }

  function dismissQuestion(field: string) {
    setDismissed(new Set(dismissed).add(field))
    setQuestions((qs) => qs.filter((x) => x.field !== field))
  }

  async function saveEdits() {
    if (!receipt) return
    setBusy(true)
    setError(null)
    try {
      const updated = await api.updateReceipt(receipt.id, {
        material_details: materials,
        labour_charge: labour === '' ? null : parseFloat(labour),
        additional_charge: additional === '' ? null : parseFloat(additional),
        payment_status: paymentStatus,
        payment_method: paymentMethod,
        amount_received: amountReceived === '' ? null : parseFloat(amountReceived),
        warranty_duration: warrantyDuration === '' ? null : parseInt(warrantyDuration, 10),
        warranty_unit: warrantyDuration === '' ? null : warrantyUnit,
        warranty_terms: warrantyTerms || undefined,
        work_performed: workPerformed,
        reported_problem: reportedProblem || undefined,
      })
      setReceipt(updated)
      return updated
    } catch (e) {
      setError((e as Error).message)
      return null
    } finally {
      setBusy(false)
    }
  }

  async function submitReceipt() {
    const updated = await saveEdits()
    if (!updated) return
    setBusy(true)
    try {
      const final = await api.submit(receipt!.id)
      setReceipt(final)
      setSubmitted(true)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const customerUrl = receipt?.customer_token
    ? `${window.location.origin}/c/${receipt.customer_token}`
    : ''

  const stepTitles = [
    tr('customer'),
    tr('recordJob'),
    tr('extractionReview'),
    tr('reviewSend'),
  ]

  return (
    <Layout lang={lang} title={tr('newReceipt')}>
      {/* Stepper */}
      <div className="mb-5 flex items-center gap-1">
        {stepTitles.map((title, i) => (
          <div key={i} className="flex flex-1 flex-col items-center">
            <div
              className={`flex h-8 w-8 items-center justify-center rounded-full text-sm font-bold ${
                step > i + 1 || submitted
                  ? 'bg-green-600 text-white'
                  : step === i + 1
                    ? 'bg-accent-500 text-white'
                    : 'bg-gray-200 text-gray-500'
              }`}
            >
              {step > i + 1 || submitted ? '✓' : i + 1}
            </div>
            <span className="mt-1 text-center text-[10px] leading-3 text-gray-500">{title}</span>
          </div>
        ))}
      </div>

      {error && (
        <div className="mb-4 flex items-start gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-700">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
        </div>
      )}

      {submitted && receipt ? (
        <div className="rounded-2xl border border-green-200 bg-green-50 p-5 text-center shadow-sm">
          <CheckCircle2 className="mx-auto h-12 w-12 text-green-600" />
          <h2 className="mt-3 text-xl font-bold text-navy-900">{tr('submit')} ✓</h2>
          <p className="mt-1 text-sm text-gray-600">
            {receipt.receipt_number} · {formatINR(receipt.total_amount)} · <StatusBadge status={receipt.current_status} />
          </p>
          <div className="mt-4 rounded-xl bg-white p-3 text-left">
            <p className="text-xs font-semibold text-gray-500">Customer link</p>
            <p className="break-all text-sm text-navy-900">{customerUrl}</p>
          </div>
          <div className="mt-4 flex gap-2">
            <button
              onClick={() => {
                navigator.clipboard.writeText(customerUrl).then(() => setCopied(true))
              }}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-navy-900 px-4 py-3 text-sm font-semibold text-white"
            >
              <Copy className="h-4 w-4" /> {copied ? tr('linkCopied') : tr('copyLink')}
            </button>
            <button
              onClick={() => nav(`/records/${receipt.id}`)}
              className="flex-1 rounded-xl border-2 border-navy-900 px-4 py-3 text-sm font-semibold text-navy-900"
            >
              {tr('viewReceipt')}
            </button>
          </div>
          <button
            onClick={() => nav('/home')}
            className="mt-3 w-full rounded-xl bg-accent-500 px-4 py-3 text-sm font-bold text-white"
          >
            {tr('home')}
          </button>
        </div>
      ) : step === 1 ? (
        <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
          <label className="mb-1 block text-sm font-semibold text-navy-900">{tr('name')} *</label>
          <input
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
            placeholder="Rahul Sharma"
            className="mb-3 w-full rounded-xl border border-gray-300 p-3 text-base focus:border-accent-500 focus:outline-none"
          />
          <label className="mb-1 block text-sm font-semibold text-navy-900">{tr('phone')}</label>
          <input
            value={customerPhone}
            onChange={(e) => setCustomerPhone(e.target.value)}
            placeholder="98765 43210"
            inputMode="tel"
            className="mb-3 w-full rounded-xl border border-gray-300 p-3 text-base focus:border-accent-500 focus:outline-none"
          />
          <label className="mb-1 block text-sm font-semibold text-navy-900">{tr('location')}</label>
          <input
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder="Kothrud, Pune"
            className="mb-3 w-full rounded-xl border border-gray-300 p-3 text-base focus:border-accent-500 focus:outline-none"
          />
          <label className="mb-1 block text-sm font-semibold text-navy-900">{tr('category')}</label>
          <div className="mb-3 grid grid-cols-2 gap-2">
            {CATEGORIES.map((c) => (
              <button
                key={c}
                onClick={() => setCategory(c)}
                className={`rounded-xl border-2 px-3 py-3 text-sm font-semibold ${
                  category === c ? 'border-accent-500 bg-accent-50 text-accent-600' : 'border-gray-200 text-gray-700'
                }`}
              >
                {c}
              </button>
            ))}
          </div>
          <label className="mb-1 block text-sm font-semibold text-navy-900">{tr('jobDate')}</label>
          <input
            type="date"
            value={serviceDate}
            onChange={(e) => setServiceDate(e.target.value)}
            className="w-full rounded-xl border border-gray-300 p-3 text-base focus:border-accent-500 focus:outline-none"
          />
          <button
            onClick={createReceipt}
            disabled={busy}
            className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-accent-500 px-6 py-4 text-lg font-bold text-white disabled:opacity-50"
          >
            {tr('next')} <ArrowRight className="h-5 w-5" />
          </button>
        </div>
      ) : step === 2 ? (
        <div>
          <VoiceRecorder lang={lang} transcript={transcript} onTranscript={setTranscript} />
          <button
            onClick={runExtraction}
            disabled={busy || !transcript.trim()}
            className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-navy-900 px-6 py-4 text-lg font-bold text-white disabled:opacity-50"
          >
            <Mic className="h-5 w-5" /> {tr('processTranscript')}
          </button>
          <button onClick={() => setStep(1)} className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl border border-gray-300 px-4 py-3 text-sm font-semibold text-gray-700">
            <ArrowLeft className="h-4 w-4" /> {tr('back')}
          </button>
        </div>
      ) : step === 3 ? (
        <div>
          {suggestedCategory && suggestedCategory !== category && (
            <div className="mb-3 rounded-xl bg-sky-50 p-3 text-sm text-sky-800">
              AI suggests category: <b>{suggestedCategory}</b> (you chose {category}). It has been applied to the receipt.
            </div>
          )}
          {extraction && (
            <div className="mb-4 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
              <h3 className="mb-2 text-base font-bold text-navy-900">{tr('extractionReview')}</h3>
              <dl className="space-y-1.5 text-sm">
                <div className="flex justify-between"><dt className="text-gray-500">{tr('category')}</dt><dd className="font-semibold">{extraction.service.category}</dd></div>
                <div className="flex justify-between"><dt className="text-gray-500">{tr('reportedProblem')}</dt><dd className="font-semibold text-right">{extraction.service.reported_problem}</dd></div>
                <div><dt className="text-gray-500">{tr('workDone')}</dt><dd className="font-semibold">{extraction.service.work_performed.join(', ')}</dd></div>
                {extraction.materials.map((m, i) => (
                  <div key={i} className="flex justify-between"><dt className="text-gray-500">{m.name}</dt><dd className="font-semibold">{formatINR(m.price)}</dd></div>
                ))}
                <div className="flex justify-between"><dt className="text-gray-500">{tr('labour')}</dt><dd className="font-semibold">{formatINR(extraction.charges.labour)}</dd></div>
                <div className="flex justify-between border-t pt-1.5"><dt className="font-semibold">{tr('total')}</dt><dd className="font-bold text-navy-900">{formatINR(extraction.charges.total)}</dd></div>
                <div className="flex justify-between"><dt className="text-gray-500">{tr('payment')}</dt><dd className="font-semibold">{extraction.payment.status} · {extraction.payment.method}</dd></div>
                <div className="flex justify-between"><dt className="text-gray-500">{tr('warranty')}</dt><dd className="font-semibold">{extraction.warranty.duration ? `${extraction.warranty.duration} ${extraction.warranty.unit}` : '—'}</dd></div>
              </dl>
              {extraction.extraction.uncertain_fields.length > 0 && (
                <div className="mt-3 flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    <b>{tr('conflictWarning')}</b>
                    <br />{extraction.extraction.uncertain_fields.join(' ')}
                  </span>
                </div>
              )}
            </div>
          )}

          {questions.length > 0 && (
            <div className="mb-4 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
              <h3 className="mb-3 text-base font-bold text-navy-900">{tr('clarification')}</h3>
              <div className="space-y-3">
                {questions.map((q) => (
                  <QuestionRow key={q.field} q={q} lang={lang} onAnswer={answerQuestion} onDismiss={() => dismissQuestion(q.field)} />
                ))}
              </div>
            </div>
          )}

          <button
            onClick={() => setStep(4)}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-accent-500 px-6 py-4 text-lg font-bold text-white"
          >
            {tr('next')} — {tr('reviewSend')} <ArrowRight className="h-5 w-5" />
          </button>
          <button onClick={() => setStep(2)} className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl border border-gray-300 px-4 py-3 text-sm font-semibold text-gray-700">
            <ArrowLeft className="h-4 w-4" /> {tr('back')}
          </button>
        </div>
      ) : (
        <div>
          {receipt && (
            <div className="mb-3 flex items-center justify-between rounded-2xl border border-gray-200 bg-white p-3 shadow-sm">
              <span className="text-sm font-semibold text-navy-900">{receipt.receipt_number}</span>
              <StatusBadge status={receipt.current_status} />
            </div>
          )}
          <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
            <label className="mb-1 block text-sm font-semibold text-navy-900">{tr('reportedProblem')}</label>
            <input value={reportedProblem} onChange={(e) => setReportedProblem(e.target.value)} className="mb-3 w-full rounded-xl border border-gray-300 p-3 text-sm focus:border-accent-500 focus:outline-none" />
            <label className="mb-1 block text-sm font-semibold text-navy-900">{tr('workDone')} (comma separated)</label>
            <input
              value={workPerformed.join(', ')}
              onChange={(e) => setWorkPerformed(e.target.value.split(',').map((s) => s.trim()).filter(Boolean))}
              className="mb-4 w-full rounded-xl border border-gray-300 p-3 text-sm focus:border-accent-500 focus:outline-none"
            />
            <h3 className="mb-2 text-base font-bold text-navy-900">{tr('costBreakdown')}</h3>
            <div className="space-y-2">
              {materials.map((m, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input
                    value={m.name}
                    onChange={(e) => setMaterials(materials.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
                    className="flex-1 rounded-xl border border-gray-300 p-2.5 text-sm"
                  />
                  <input
                    type="number"
                    min={0}
                    value={m.price ?? ''}
                    placeholder="₹"
                    onChange={(e) => setMaterials(materials.map((x, j) => (j === i ? { ...x, price: e.target.value === '' ? null : parseFloat(e.target.value) } : x)))}
                    className="w-24 rounded-xl border border-gray-300 p-2.5 text-sm"
                  />
                  <button onClick={() => setMaterials(materials.filter((_, j) => j !== i))} className="rounded-lg p-2 text-red-600 hover:bg-red-50" aria-label={tr('remove')}>
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
            <button
              onClick={() => setMaterials([...materials, { name: '', quantity: 1, unit: 'pc', price: null }])}
              className="mt-2 flex items-center gap-1 rounded-lg border border-gray-300 px-3 py-2 text-xs font-semibold text-gray-700"
            >
              <Plus className="h-4 w-4" /> {tr('addMaterial')}
            </button>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-sm font-semibold">{tr('labour')} (₹)</label>
                <input type="number" min={0} value={labour} onChange={(e) => setLabour(e.target.value)} className="w-full rounded-xl border border-gray-300 p-3 text-sm" />
              </div>
              <div>
                <label className="mb-1 block text-sm font-semibold">{tr('additional')} (₹)</label>
                <input type="number" min={0} value={additional} onChange={(e) => setAdditional(e.target.value)} className="w-full rounded-xl border border-gray-300 p-3 text-sm" />
              </div>
            </div>
            <div className="mt-3 flex items-center justify-between rounded-xl bg-paper p-3">
              <span className="font-bold text-navy-900">{tr('total')}</span>
              <span className="text-xl font-bold text-navy-900">{hasPriced ? formatINR(computedTotal()) : '—'}</span>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-sm font-semibold">{tr('paymentStatus')}</label>
                <select value={paymentStatus} onChange={(e) => setPaymentStatus(e.target.value)} className="w-full rounded-xl border border-gray-300 p-3 text-sm">
                  <option value="unknown">{tr('unknown')}</option>
                  <option value="paid">{tr('paid')}</option>
                  <option value="partially_paid">{tr('partiallyPaid')}</option>
                  <option value="unpaid">{tr('unpaid')}</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-sm font-semibold">{tr('paymentMethod')}</label>
                <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} className="w-full rounded-xl border border-gray-300 p-3 text-sm">
                  <option value="unknown">{tr('unknown')}</option>
                  <option value="cash">{tr('cash')}</option>
                  <option value="upi">{tr('upi')}</option>
                  <option value="online">{tr('online')}</option>
                  <option value="card">{tr('card')}</option>
                </select>
              </div>
            </div>
            <div className="mt-3">
              <label className="mb-1 block text-sm font-semibold">{tr('amountReceived')} (₹)</label>
              <input type="number" min={0} value={amountReceived} onChange={(e) => setAmountReceived(e.target.value)} className="w-full rounded-xl border border-gray-300 p-3 text-sm" />
            </div>
            <div className="mt-4">
              <label className="mb-1 block text-sm font-semibold">{tr('warranty')}</label>
              <div className="flex gap-2">
                <input type="number" min={0} value={warrantyDuration} onChange={(e) => setWarrantyDuration(e.target.value)} placeholder="30" className="w-24 rounded-xl border border-gray-300 p-3 text-sm" />
                <select value={warrantyUnit} onChange={(e) => setWarrantyUnit(e.target.value)} className="rounded-xl border border-gray-300 p-3 text-sm">
                  <option value="days">{tr('days')}</option>
                  <option value="months">{tr('months')}</option>
                </select>
                <input value={warrantyTerms} onChange={(e) => setWarrantyTerms(e.target.value)} placeholder={tr('warrantyTerms')} className="flex-1 rounded-xl border border-gray-300 p-3 text-sm" />
              </div>
            </div>
          </div>
          <button
            onClick={submitReceipt}
            disabled={busy || !hasPriced}
            className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-accent-500 px-6 py-4 text-lg font-bold text-white disabled:opacity-50"
          >
            {tr('reviewSend')}
          </button>
          {!hasPriced && (
            <p className="mt-2 text-center text-xs text-amber-700">
              Add at least one priced item or labour charge before sending.
            </p>
          )}
          <button onClick={() => setStep(3)} className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl border border-gray-300 px-4 py-3 text-sm font-semibold text-gray-700">
            <ArrowLeft className="h-4 w-4" /> {tr('back')}
          </button>
        </div>
      )}
    </Layout>
  )
}

function QuestionRow({
  q,
  lang,
  onAnswer,
  onDismiss,
}: {
  q: ClarificationQuestion
  lang: 'en' | 'hi' | 'mr'
  onAnswer: (q: ClarificationQuestion, answer: string) => void
  onDismiss: () => void
}) {
  const { tr } = useLang()
  const [answer, setAnswer] = useState('')
  const [done, setDone] = useState(false)
  return (
    <div className="rounded-xl bg-paper p-3">
      <p className="text-sm font-semibold text-navy-900">{q.question}</p>
      {done ? (
        <p className="mt-1 text-sm text-green-700">✓ {answer || tr('markNotProvided')}</p>
      ) : (
        <div className="mt-2 flex gap-2">
          <input
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
            placeholder={tr('answer') + '…'}
            className="flex-1 rounded-lg border border-gray-300 p-2.5 text-sm"
          />
          <button
            onClick={() => { onAnswer(q, answer); setDone(true) }}
            disabled={!answer.trim()}
            className="rounded-lg bg-navy-900 px-3 py-2 text-xs font-semibold text-white disabled:opacity-40"
          >
            {tr('answer')}
          </button>
          <button
            onClick={() => { onDismiss(); setDone(true) }}
            className="rounded-lg border border-gray-300 px-3 py-2 text-xs font-semibold text-gray-600"
          >
            {tr('markNotProvided')}
          </button>
        </div>
      )}
      <p className="mt-1 text-[11px] text-gray-400">{lang === 'hi' ? 'Voice se bhi jawaab de sakte hain — upar mic use karein.' : ''}</p>
    </div>
  )
}
