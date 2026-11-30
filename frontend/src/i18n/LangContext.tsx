import { createContext, useContext, useEffect, useState } from 'react'
import type { Lang } from './translations'
import { t } from './translations'

interface LangCtx {
  lang: Lang
  setLang: (l: Lang) => void
  tr: (key: string) => string
}

const Ctx = createContext<LangCtx>({ lang: 'hi', setLang: () => {}, tr: (k) => k })

export function LangProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => {
    const saved = localStorage.getItem('kk-lang')
    return saved === 'en' || saved === 'hi' || saved === 'mr' ? saved : 'hi'
  })
  const setLang = (l: Lang) => {
    setLangState(l)
    localStorage.setItem('kk-lang', l)
  }
  useEffect(() => {
    document.documentElement.lang = lang === 'mr' ? 'mr' : lang
  }, [lang])
  return (
    <Ctx.Provider value={{ lang, setLang, tr: (k: string) => t(lang, k) }}>
      {children}
    </Ctx.Provider>
  )
}

export function useLang() {
  return useContext(Ctx)
}
