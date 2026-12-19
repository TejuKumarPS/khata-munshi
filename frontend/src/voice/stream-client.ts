/**
 * Live transcription (Amazon Transcribe streaming). The client itself is `src/stream.js`. This
 * loads it when VITE_STREAMING is "true". Without it, the recorded clip is all there is.
 */
export interface StreamClient {
  startStream: (
    onPartial: (text: string) => void, onFinal: (text: string) => void, mic?: MediaStream,
  ) => Promise<() => Promise<string>>
}

const files = import.meta.glob<StreamClient>('../stream.{js,ts}')
const load = Object.values(files)[0]
const enabled = import.meta.env.VITE_STREAMING === 'true' && import.meta.env.VITE_USE_MOCK !== 'true'

export function streamClient(): Promise<StreamClient> | undefined {
  return enabled ? load?.() : undefined
}
