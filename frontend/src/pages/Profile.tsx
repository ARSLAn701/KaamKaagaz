import { useEffect, useState } from 'react'
import { CheckCircle2, AlertTriangle } from 'lucide-react'
import Layout from '../components/Layout'
import { api, type Worker } from '../api/client'
import { LANGS } from '../i18n/translations'
import { useLang } from '../i18n/LangContext'

const CATEGORIES = ['Electrical', 'Plumbing', 'AC Repair', 'Appliance Repair', 'Other']

export default function Profile() {
  const { lang, setLang, tr } = useLang()
  const [worker, setWorker] = useState<Worker | null>(null)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [category, setCategory] = useState('Electrical')
  const [businessName, setBusinessName] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    api.getWorker()
      .then((w) => {
        setWorker(w)
        setName(w.name)
        setPhone(w.phone || '')
        setCategory(w.service_category)
        setBusinessName(w.business_name || '')
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false))
  }, [])

  async function save() {
    if (!worker) return
    setError(null)
    setSaved(false)
    try {
      const updated = await api.updateWorker({
        name: name.trim(),
        phone: phone.trim() || undefined,
        service_category: category,
        business_name: businessName.trim() || undefined,
        preferred_language: lang,
      })
      setWorker(updated)
      setSaved(true)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <Layout lang={lang} title={tr('profile')}>
      {loading && <p className="text-gray-500">{tr('loading')}</p>}
      {error && (
        <div className="mb-4 flex items-start gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-700">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
        </div>
      )}
      {worker && (
        <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
          <label className="mb-1 block text-sm font-semibold text-navy-900">{tr('workerName')}</label>
          <input value={name} onChange={(e) => setName(e.target.value)} className="mb-3 w-full rounded-xl border border-gray-300 p-3 text-base focus:border-accent-500 focus:outline-none" />

          <label className="mb-1 block text-sm font-semibold text-navy-900">{tr('mobile')}</label>
          <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" className="mb-3 w-full rounded-xl border border-gray-300 p-3 text-base focus:border-accent-500 focus:outline-none" />

          <label className="mb-1 block text-sm font-semibold text-navy-900">{tr('businessName')}</label>
          <input value={businessName} onChange={(e) => setBusinessName(e.target.value)} className="mb-3 w-full rounded-xl border border-gray-300 p-3 text-base focus:border-accent-500 focus:outline-none" />

          <label className="mb-1 block text-sm font-semibold text-navy-900">{tr('category')}</label>
          <div className="mb-3 grid grid-cols-2 gap-2">
            {CATEGORIES.map((c) => (
              <button
                key={c}
                onClick={() => setCategory(c)}
                className={`rounded-xl border-2 px-3 py-2.5 text-sm font-semibold ${category === c ? 'border-accent-500 bg-accent-50 text-accent-600' : 'border-gray-200 text-gray-700'}`}
              >
                {c}
              </button>
            ))}
          </div>

          <label className="mb-1 block text-sm font-semibold text-navy-900">{tr('preferredLanguage')}</label>
          <div className="mb-4 grid grid-cols-3 gap-2">
            {LANGS.map((l) => (
              <button
                key={l.code}
                onClick={() => setLang(l.code)}
                className={`rounded-xl border-2 px-3 py-2.5 text-sm font-semibold ${lang === l.code ? 'border-accent-500 bg-accent-50 text-accent-600' : 'border-gray-200 text-gray-700'}`}
              >
                {l.native}
              </button>
            ))}
          </div>

          <button onClick={save} className="w-full rounded-xl bg-accent-500 px-6 py-3.5 text-base font-bold text-white">
            {tr('saveProfile')}
          </button>
          {saved && (
            <p className="mt-3 flex items-center justify-center gap-1 text-sm font-semibold text-green-700">
              <CheckCircle2 className="h-4 w-4" /> {tr('saved')}
            </p>
          )}
        </div>
      )}
    </Layout>
  )
}
