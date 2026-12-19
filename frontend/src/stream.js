import {
  TranscribeStreamingClient,
  StartStreamTranscriptionCommand,
} from "@aws-sdk/client-transcribe-streaming";
import { fromCognitoIdentityPool } from "@aws-sdk/credential-providers";

const REGION = import.meta.env.VITE_AWS_REGION || "ap-south-1";
// Transcribe works out which of the two is being spoken, so English comes back in English letters.
// If a region ever refuses this, use { LanguageCode: "en-IN" } instead.
const STREAM_LANGUAGE = {
  IdentifyLanguage: true,
  LanguageOptions: "en-IN,hi-IN",
  PreferredLanguage: "en-IN",
};
const POOL = import.meta.env.VITE_COGNITO_POOL_ID;

function downsample(f32, from, to) {
  if (from === to) return f32;
  const ratio = from / to;
  const out = new Float32Array(Math.floor(f32.length / ratio));
  for (let i = 0; i < out.length; i++) out[i] = f32[Math.floor(i * ratio)];
  return out;
}

function toPcm16(f32) {
  const buf = new ArrayBuffer(f32.length * 2);
  const view = new DataView(buf);
  for (let i = 0; i < f32.length; i++) {
    const s = Math.max(-1, Math.min(1, f32[i]));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Uint8Array(buf);
}

async function* audioChunks(now) {
  while (!now.stopped || now.queue.length) {
    if (now.queue.length) yield { AudioEvent: { AudioChunk: now.queue.shift() } };
    else await new Promise((r) => setTimeout(r, 20));
  }
}

// `mic` is a microphone that is already open. Closing it is then up to whoever opened it.
// Resolves with a function that ends this recording and gives everything that was heard.
export async function startStream(onPartial, onFinal, mic) {
  const now = { stopped: false, queue: [], text: "", rest: "", loop: Promise.resolve(), close() {} };
  const own = mic
    ? null
    : await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
      });
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  now.close = () => {
    own && own.getTracks().forEach((t) => t.stop());
    ctx.state !== "closed" && ctx.close();
  };
  try {
    await ctx.audioWorklet.addModule("/pcm-worklet.js");
    const node = new AudioWorkletNode(ctx, "pcm-worklet");
    node.port.onmessage = (e) =>
      now.stopped || now.queue.push(toPcm16(downsample(e.data, ctx.sampleRate, 16000)));
    ctx.createMediaStreamSource(mic || own).connect(node);
    const client = new TranscribeStreamingClient({
      region: REGION,
      credentials: fromCognitoIdentityPool({
        clientConfig: { region: REGION },
        identityPoolId: POOL,
      }),
    });
    const res = await client.send(
      new StartStreamTranscriptionCommand({
        ...STREAM_LANGUAGE,
        MediaSampleRateHertz: 16000,
        MediaEncoding: "pcm",
        AudioStream: audioChunks(now),
      })
    );
    now.loop = (async () => {
      for await (const ev of res.TranscriptResultStream) {
        for (const r of ev.TranscriptEvent?.Transcript?.Results ?? []) {
          const text = r.Alternatives?.[0]?.Transcript ?? "";
          now.rest = r.IsPartial ? text : "";
          if (r.IsPartial) onPartial((now.text + " " + text).trim());
          else {
            now.text = (now.text + " " + text).trim();
            onFinal(now.text);
          }
        }
      }
    })().catch((e) => console.error("stream error", e));
  } catch (e) {
    now.stopped = true;
    now.close();
    throw e;
  }
  return async () => {
    now.stopped = true;
    await now.loop;
    now.close();
    // The last words sometimes never get a final version.
    return (now.text + " " + now.rest).trim();
  };
}
