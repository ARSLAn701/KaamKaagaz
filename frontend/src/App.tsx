import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { LangProvider } from './i18n/LangContext'
import Landing from './pages/Landing'
import Home from './pages/Home'
import NewReceipt from './pages/NewReceipt'
import ReceiptDetail from './pages/ReceiptDetail'
import CustomerPage from './pages/CustomerPage'
import History from './pages/History'
import Profile from './pages/Profile'

export default function App() {
  return (
    <LangProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/home" element={<Home />} />
          <Route path="/new" element={<NewReceipt />} />
          <Route path="/records" element={<History />} />
          <Route path="/records/:id" element={<ReceiptDetail />} />
          <Route path="/c/:token" element={<CustomerPage />} />
          <Route path="/profile" element={<Profile />} />
          <Route path="*" element={<Landing />} />
        </Routes>
      </BrowserRouter>
    </LangProvider>
  )
}
