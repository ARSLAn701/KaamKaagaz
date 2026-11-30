import { Link, useLocation, useNavigate } from 'react-router-dom'
import { FileText, History, Home, Mic, User, LogOut } from 'lucide-react'
import type { Lang } from '../i18n/translations'
import { t } from '../i18n/translations'

export default function Layout({
  lang,
  children,
  title,
}: {
  lang: Lang
  children: React.ReactNode
  title?: string
}) {
  const loc = useLocation()
  const nav = useNavigate()
  const tabs = [
    { to: '/home', icon: Home, label: t(lang, 'home') },
    { to: '/records', icon: History, label: t(lang, 'records') },
    { to: '/profile', icon: User, label: t(lang, 'profile') },
  ]
  return (
    <div className="min-h-screen bg-paper pb-24">
      <header className="sticky top-0 z-40 bg-navy-900 text-white shadow-md">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-3">
          <Link to="/home" className="flex items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent-500">
              <FileText className="h-5 w-5 text-white" />
            </span>
            <span>
              <span className="block text-lg font-bold leading-5">KaamKaagaz</span>
              <span className="block text-[11px] leading-4 text-navy-100">{t(lang, 'tagline')}</span>
            </span>
          </Link>
          <button
            onClick={() => nav('/')}
            className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs text-navy-100 hover:bg-navy-800"
            title={t(lang, 'signOut')}
          >
            <LogOut className="h-4 w-4" />
            <span className="hidden sm:inline">{t(lang, 'signOut')}</span>
          </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-2xl px-4 pt-5">
        {title && <h1 className="mb-4 text-2xl font-bold text-navy-900">{title}</h1>}
        {children}
      </main>

      <nav className="fixed bottom-0 left-0 right-0 z-40 border-t border-gray-200 bg-white shadow-[0_-2px_10px_rgba(0,0,0,0.06)]">
        <div className="mx-auto grid max-w-2xl grid-cols-4">
          {tabs.map(({ to, icon: Icon, label }) => {
            const active = loc.pathname === to || (to === '/records' && loc.pathname.startsWith('/records'))
            return (
              <Link
                key={to}
                to={to}
                className={`flex flex-col items-center gap-0.5 py-2.5 text-[11px] font-medium ${active ? 'text-accent-600' : 'text-gray-500'}`}
              >
                <Icon className="h-5 w-5" />
                {label}
              </Link>
            )
          })}
          <Link
            to="/new"
            className={`flex flex-col items-center gap-0.5 py-2.5 text-[11px] font-medium ${loc.pathname === '/new' ? 'text-accent-600' : 'text-gray-500'}`}
          >
            <Mic className="h-5 w-5" />
            {t(lang, 'newReceipt')}
          </Link>
        </div>
      </nav>
    </div>
  )
}
