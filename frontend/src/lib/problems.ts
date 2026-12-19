import type { FlowError } from '../voice/useVoiceFlow'

/** One plain sentence for everything that can go wrong. */
export const problems: Record<FlowError, string> = {
  offline: 'You seem to be offline. Check your connection.',
  timeout: 'This is taking longer than usual.',
  key: 'This app is not signed in to the shop. Please sign in again.',
  input: 'That entry could not be read. Check the name and amount.',
  server: 'Something went wrong on our side.',
  phone: 'This number is already saved for someone else in your khata.',
  transcribe: 'I couldn’t hear that clearly.',
  mic_denied: 'Allow the microphone, or type instead.',
  mic_missing: 'No microphone was found. You can type instead.',
  unsure: 'The reply was lost, so this may already be saved. Check the ledger before adding it again.',
}
