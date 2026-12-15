type PaymentRecord = { payment_reference?: string; payment_intents?: Array<{ status: string; provider_reference?: string; reference?: string }> }

/** Keep provider receipts distinct from the application's payment tracking ID. */
export function orderPaymentReference(order: PaymentRecord) {
  const succeeded = order.payment_intents?.find(intent => intent.status === 'succeeded')
  const candidates = [succeeded?.provider_reference, order.payment_reference].map(value => (value ?? '').trim())
  const receipt = candidates.find(value => value && value !== '0' && !value.startsWith('PAY-')) || ''
  const trackingId = succeeded?.reference || candidates.find(value => value.startsWith('PAY-')) || ''
  return { receipt, trackingId }
}
