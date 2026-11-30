const BASE = '/api'

export interface Worker {
  id: number
  name: string
  phone: string | null
  preferred_language: string
  service_category: string
  business_name: string | null
}

export interface Customer {
  id: number
  name: string
  phone: string | null
}

export interface Material {
  name: string
  quantity: number | null
  unit: string
  price: number | null
}

export interface Receipt {
  id: number
  receipt_number: string
  worker_id: number
  customer_id: number
  worker: Worker | null
  customer: Customer | null
  category: string
  service_date: string
  location: string | null
  original_transcript: string | null
  reported_problem: string | null
  work_performed: string[]
  material_details: Material[]
  labour_charge: number | null
  additional_charge: number | null
  total_amount: number | null
  spoken_total: number | null
  payment_status: string
  payment_method: string
  amount_received: number | null
  outstanding_amount: number | null
  warranty_duration: number | null
  warranty_unit: string | null
  warranty_terms: string | null
  extraction_meta: {
    missing_fields: string[]
    uncertain_fields: string[]
    needs_review: boolean
  } | null
  current_status: string
  current_version: number
  worker_verified_at: string | null
  customer_confirmed_at: string | null
  created_at: string | null
  updated_at: string | null
  customer_token?: string
  versions: { version_number: number; created_at: string | null; created_by: string }[]
  confirmations: {
    confirmed_by: string
    confirmation_type: string
    confirmation_status: string
    correction_note: string | null
    timestamp: string | null
  }[]
}

export interface PublicReceipt {
  receipt_number: string
  worker_name: string
  worker_phone: string
  business_name: string
  customer_name: string
  customer_phone: string
  category: string
  service_date: string
  location: string | null
  reported_problem: string | null
  work_performed: string[]
  material_details: Material[]
  labour_charge: number | null
  additional_charge: number | null
  total_amount: number | null
  payment_status: string
  payment_method: string
  amount_received: number | null
  outstanding_amount: number | null
  warranty_duration: number | null
  warranty_unit: string | null
  warranty_terms: string | null
  current_status: string
  current_version: number
  worker_verified_at: string | null
  customer_confirmed_at: string | null
  created_at: string | null
}

export interface ExtractionResult {
  customer: { name: string; phone: string }
  service: { category: string; reported_problem: string; work_performed: string[] }
  materials: Material[]
  charges: { labour: number | null; additional: number | null; subtotal: number | null; total: number | null }
  payment: { status: string; method: string; amount_received: number | null }
  warranty: { duration: number | null; unit: string | null; terms: string }
  extraction: { missing_fields: string[]; uncertain_fields: string[]; needs_review: boolean }
  spoken_total?: number | null
}

export interface ClarificationQuestion {
  field: string
  question: string
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`)
  }
  return data as T
}

export const api = {
  health: () => req<{ status: string }>('/health'),
  getWorker: () => req<Worker>('/workers/me'),
  updateWorker: (body: Partial<Worker>) =>
    req<Worker>('/workers/me', { method: 'PUT', body: JSON.stringify(body) }),

  listReceipts: (status?: string) =>
    req<Receipt[]>(`/receipts${status ? `?status=${encodeURIComponent(status)}` : ''}`),
  searchReceipts: (q: string) =>
    req<Receipt[]>(`/receipts/search?q=${encodeURIComponent(q)}`),
  getReceipt: (id: number) => req<Receipt>(`/receipts/${id}`),
  createReceipt: (body: Record<string, unknown>) =>
    req<Receipt>('/receipts', { method: 'POST', body: JSON.stringify(body) }),
  updateReceipt: (id: number, body: Record<string, unknown>) =>
    req<Receipt>(`/receipts/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  extract: (id: number, transcript: string) =>
    req<{ receipt: Receipt; extraction: ExtractionResult; engine: string; clarification_questions: ClarificationQuestion[] }>(
      `/receipts/${id}/extract`, { method: 'POST', body: JSON.stringify({ transcript }) }),
  submit: (id: number) =>
    req<Receipt>(`/receipts/${id}/submit`, { method: 'POST' }),
  revise: (id: number, body: Record<string, unknown>) =>
    req<Receipt>(`/receipts/${id}/revise`, { method: 'POST', body: JSON.stringify(body) }),

  customerGet: (token: string) => req<PublicReceipt>(`/customer/receipts/${token}`),
  customerConfirm: (token: string) =>
    req<PublicReceipt>(`/customer/receipts/${token}/confirm`, { method: 'POST' }),
  customerCorrection: (token: string, note: string) =>
    req<PublicReceipt>(`/customer/receipts/${token}/correction`, {
      method: 'POST', body: JSON.stringify({ note }),
    }),

  pdfUrl: (id: number) => `${BASE}/receipts/${id}/pdf`,
}

export function formatINR(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—'
  return `₹${Math.round(value).toLocaleString('en-IN')}`
}

export function statusLabel(status: string): string {
  const map: Record<string, string> = {
    DRAFT: 'DRAFT',
    WORKER_REVIEWED: 'WORKER REVIEWED',
    AWAITING_CUSTOMER_CONFIRMATION: 'AWAITING CONFIRMATION',
    CONFIRMED: 'CONFIRMED',
    CORRECTION_REQUESTED: 'CORRECTION REQUESTED',
    REVISED: 'REVISED',
  }
  return map[status] || status
}
