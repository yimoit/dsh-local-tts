/**
 * SynthesisProvider adapter bridging a local sherpa-onnx model into the
 * official @deepseek-ai/dsh-text-to-speech registry.
 */
import { splitForTts } from './worker-manager.js'

export function createLocalTtsProvider({ id, name = '本地开源模型 (sherpa-onnx)', getInspection, getSettings, manager }) {
  const listeners = new Set()

  const info = {
    id,
    name,
    location: 'host-local',
    maxCharacters: 1000,
    get audio() {
      const insp = getInspection()
      return { encoding: 'pcm-s16le', sampleRate: (insp && insp.sampleRate) || 24000 }
    },
    get voices() {
      const insp = getInspection()
      const voices = insp && insp.speakers && insp.speakers.length ? insp.speakers : ['default']
      return voices
    },
  }

  const availability = {
    snapshot() {
      const insp = getInspection()
      if (insp && insp.ok) return { phase: 'ready' }
      // Use `failed` (not `unavailable`) so read-aloud does not ask the user to sign in to DeepSeek.
      return { phase: 'failed', message: (insp && insp.message) || '本地模型未就绪' }
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }

  return {
    info,
    availability,
    notifyAvailability() {
      for (const fn of [...listeners]) { try { fn() } catch {} }
    },
    async *synthesize({ text, voice }, signal) {
      const chunks = splitForTts(text, 240)
      if (!chunks.length) return
      const insp = getInspection()
      const voices = info.voices
      let idx = voices.indexOf(voice)
      if (idx < 0 && insp && insp.defaultVoice) idx = voices.indexOf(insp.defaultVoice)
      if (idx < 0) idx = 0
      const settings = getSettings()
      const speed = Number.isFinite(Number(settings.speed)) ? Number(settings.speed) : 1.0

      for await (const pcm of manager.synthesizeStream(chunks, { sid: idx, speed, signal })) {
        if (signal?.aborted) return
        yield pcm
      }
    },
  }
}
