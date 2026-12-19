/**
 * Live transcription (Amazon Transcribe streaming). The client itself is `src/stream.js`, owned
 * by the voice API. This loads it when the file exists and VITE_STREAMING is "true"; otherwise
 * the app records a clip and uses batch transcription.
 */
export interface StreamClient {
  startStream: (onPartial: (text: string) => void, onFinal: (text: string) => void) => Promise<void> | void
  stopStream: () => Promise<void> | void
}

const files = import.meta.glob<StreamClient>('../stream.{js,ts}')
const load = Object.values(files)[0]
const enabled = import.meta.env.VITE_STREAMING === 'true' && import.meta.env.VITE_USE_MOCK !== 'true'

export function streamClient(): Promise<StreamClient> | undefined {
  return enabled ? load?.() : undefined
}
