import { statusLabel } from '../api/client'

const STYLES: Record<string, string> = {
  DRAFT: 'bg-amber-100 text-amber-800 border-amber-300',
  WORKER_REVIEWED: 'bg-amber-100 text-amber-800 border-amber-300',
  AWAITING_CUSTOMER_CONFIRMATION: 'bg-sky-100 text-sky-800 border-sky-300',
  CONFIRMED: 'bg-green-100 text-green-800 border-green-300',
  CORRECTION_REQUESTED: 'bg-red-100 text-red-800 border-red-300',
  REVISED: 'bg-violet-100 text-violet-800 border-violet-300',
}

export default function StatusBadge({ status, big = false }: { status: string; big?: boolean }) {
  const cls = STYLES[status] || 'bg-gray-100 text-gray-800 border-gray-300'
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-1 font-semibold ${cls} ${big ? 'text-sm' : 'text-xs'}`}>
      {statusLabel(status)}
    </span>
  )
}
