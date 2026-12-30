/**
 * Dedicated local TTS inference worker (plain CommonJS, runs under
 * ELECTRON_RUN_AS_NODE=1 via DSH ctx.subprocess.spawn).
 *
 * Communicates with the Host over newline-delimited JSON on stdin/stdout.
 * Native library diagnostics go to stderr and never corrupt the protocol.
 *
 * Electron's V8 memory cage forbids external TypedArrays wrapping native heap
 * memory, so every request passes `enableExternalBuffer: false` and copies
 * samples into a fresh Node Buffer before sending.
 */
'use strict'

const readline = require('node:readline')

function send(obj) {
  try {
    process.stdout.write(JSON.stringify(obj) + '\n')
  } catch {}
}

function float32ToPcm16(samples) {
  const n = samples.length
  const buf = Buffer.allocUnsafe(n * 2)
  for (let i = 0; i < n; i++) {
    let s = Number(samples[i])
    if (!(s >= -1 && s <= 1)) s = s > 0 ? 1 : s < -1 ? -1 : 0
    const v = s < 0 ? Math.round(s * 32768) : Math.round(s * 32767)
    buf.writeInt16LE(v, i * 2)
  }
  return buf
}

function buildNativeConfig(cfg) {
  const model = { numThreads: cfg.numThreads || 4, debug: false, provider: 'cpu' }
  if (cfg.family === 'kokoro') {
    model.kokoro = { model: cfg.model, voices: cfg.voices, tokens: cfg.tokens }
    if (cfg.dataDir) model.kokoro.dataDir = cfg.dataDir
    if (cfg.lexicon) model.kokoro.lexicon = cfg.lexicon
    if (cfg.kokoroLang) model.kokoro.lang = cfg.kokoroLang
  } else {
    model.vits = { model: cfg.model, tokens: cfg.tokens }
    if (cfg.lexicon) model.vits.lexicon = cfg.lexicon
    if (cfg.dataDir) model.vits.dataDir = cfg.dataDir
  }
  const nativeConfig = {
    model,
    // Kokoro handles sentence grouping internally and warns when this is not 1.
    maxNumSentences: 1,
    silenceScale: cfg.silenceScale || 0.2,
  }
  if (cfg.ruleFsts) nativeConfig.ruleFsts = cfg.ruleFsts
  return nativeConfig
}

async function main() {
  const boot = JSON.parse(process.argv[2] || '{}')
  const sherpa = require(boot.sherpaPath)
  const ttsConfig = buildNativeConfig(boot)
  const tts = typeof sherpa.OfflineTts.createAsync === 'function'
    ? await sherpa.OfflineTts.createAsync(ttsConfig)
    : new sherpa.OfflineTts(ttsConfig)

  let shuttingDown = false
  const queue = []
  const cancelledJobs = new Set()
  let processing = false

  send({ type: 'ready', sampleRate: tts.sampleRate, numSpeakers: tts.numSpeakers })

  async function runNext() {
    if (processing || shuttingDown) return
    processing = true
    try {
      while (queue.length > 0 && !shuttingDown) {
        const job = queue.shift()
        if (cancelledJobs.has(job.jobId)) {
          send({ type: 'done', jobId: job.jobId, id: job.id, cancelled: true })
          continue
        }
        let emittedSamples = 0
        try {
          const audio = await tts.generateAsync({
            text: job.text,
            sid: job.sid,
            speed: job.speed,
            enableExternalBuffer: false,
            onProgress: (info) => {
              if (shuttingDown || cancelledJobs.has(job.jobId)) return false
              const samples = info && info.samples
              if (!samples || !samples.length) return true
              const pcm = float32ToPcm16(samples)
              emittedSamples += samples.length
              send({ type: 'chunk', jobId: job.jobId, id: job.id, pcm: pcm.toString('base64') })
              return true
            },
          })
          // Fallback if no streaming progress callback fired (e.g. very short input).
          if (emittedSamples === 0 && audio && audio.samples && audio.samples.length && !cancelledJobs.has(job.jobId)) {
            const pcm = float32ToPcm16(audio.samples)
            send({ type: 'chunk', jobId: job.jobId, id: job.id, pcm: pcm.toString('base64') })
          }
          send({ type: 'done', jobId: job.jobId, id: job.id, cancelled: cancelledJobs.has(job.jobId) })
        } catch (err) {
          if (cancelledJobs.has(job.jobId)) {
            send({ type: 'done', jobId: job.jobId, id: job.id, cancelled: true })
          } else {
            send({ type: 'error', jobId: job.jobId, id: job.id, message: String((err && err.message) || err) })
          }
        } finally {
          cancelledJobs.delete(job.jobId)
        }
      }
    } finally {
      processing = false
    }
  }

  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity })
  rl.on('line', (line) => {
    const s = line.trim()
    if (!s) return
    let msg
    try { msg = JSON.parse(s) } catch { return }
    if (msg.cmd === 'synth') {
      queue.push(msg)
      void runNext()
    } else if (msg.cmd === 'cancel') {
      if (msg.jobId) {
        cancelledJobs.add(msg.jobId)
        for (let i = queue.length - 1; i >= 0; i--) {
          if (queue[i].jobId === msg.jobId) queue.splice(i, 1)
        }
      }
      if (msg.id) cancelledJobs.add(String(msg.id))
    } else if (msg.cmd === 'shutdown') {
      shuttingDown = true
      send({ type: 'bye' })
      try { rl.close() } catch {}
      process.exit(0)
    }
  })
  process.stdin.on('end', () => process.exit(0))
  process.on('SIGTERM', () => process.exit(0))
  process.on('SIGINT', () => process.exit(0))
}

if (require.main === module) {
  main().catch((err) => {
    send({ type: 'fatal', message: String((err && err.message) || err) })
    process.exit(1)
  })
}

module.exports = { buildNativeConfig, float32ToPcm16 }
