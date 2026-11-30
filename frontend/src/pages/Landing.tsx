import { useNavigate } from 'react-router-dom'
import { FileText, Mic, Sparkles, Users, ArrowRight } from 'lucide-react'
import { LANGS } from '../i18n/translations'
import { useLang } from '../i18n/LangContext'

export default function Landing() {
  const { lang, setLang, tr } = useLang()
  const nav = useNavigate()

  const steps = [
    { icon: Mic, title: tr('step1'), desc: tr('step1d') },
    { icon: Sparkles, title: tr('step2'), desc: tr('step2d') },
    { icon: Users, title: tr('step3'), desc: tr('step3d') },
  ]

  return (
    <div className="min-h-screen bg-navy-900 text-white">
      <div className="mx-auto flex min-h-screen w-full max-w-2xl flex-col px-5 py-8">
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-500">
            <FileText className="h-7 w-7 text-white" />
          </span>
          <div>
            <h1 className="text-2xl font-bold leading-7">KaamKaagaz</h1>
            <p className="text-sm text-navy-100">{tr('tagline')}</p>
          </div>
        </div>

        <div className="mt-10">
          <h2 className="text-lg font-semibold">{tr('language')}</h2>
          <p className="mt-1 text-sm text-navy-100">Choose your language / अपनी भाषा चुनें / तुमची भाषा निवडा</p>
          <div className="mt-4 grid grid-cols-3 gap-3">
            {LANGS.map((l) => (
              <button
                key={l.code}
                onClick={() => setLang(l.code)}
                className={`rounded-2xl border-2 px-3 py-4 text-center transition ${
                  lang === l.code
                    ? 'border-accent-500 bg-accent-500 text-white'
                    : 'border-navy-700 bg-navy-800 text-white hover:border-navy-100'
                }`}
              >
                <span className="block text-base font-bold">{l.native}</span>
                <span className="block text-xs opacity-80">{l.label}</span>
              </button>
            ))}
          </div>
        </div>

        <button
          onClick={() => nav('/home')}
          className="mt-8 flex w-full items-center justify-center gap-2 rounded-2xl bg-accent-500 px-6 py-4 text-lg font-bold text-white shadow-lg transition hover:bg-accent-600"
        >
          {tr('startDemo')} <ArrowRight className="h-5 w-5" />
        </button>
        <p className="mt-3 text-center text-xs leading-5 text-navy-100">{tr('demoNote')}</p>

        <div className="mt-10">
          <h2 className="text-lg font-semibold">{tr('howItWorks')}</h2>
          <div className="mt-4 space-y-3">
            {steps.map((s, i) => (
              <div key={i} className="flex items-start gap-3 rounded-2xl bg-navy-800 p-4">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-navy-700">
                  <s.icon className="h-5 w-5 text-accent-500" />
                </span>
                <div>
                  <p className="font-semibold">{s.title}</p>
                  <p className="text-sm text-navy-100">{s.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <p className="mt-auto pt-10 text-center text-xs text-navy-100">
          Kaam unka. Record KaamKaagaz ka.
        </p>
      </div>
    </div>
  )
}
