/**
 * Real subprocess integration smoke test.
 * Run with Electron Node: ELECTRON_RUN_AS_NODE=1 <DSH Electron> tests/worker-smoke.mjs
 */
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import { TtsWorkerManager, resolveSherpaModulePath } from '../lib/worker-manager.js'
import { inspectModelDirectory } from '../lib/model-inspect.js'
import { homedir } from 'node:os'
import { join } from 'node:path'

const require = createRequire(import.meta.url)
const sherpaDir = resolveSherpaModulePath()
assert.ok(sherpaDir, 'sherpa-onnx-node must be found')
const sherpa = require(sherpaDir)

function fakeSubprocess() {
  return {
    spawn(spec) {
      const child = spawn(spec.argv[0], spec.argv.slice(1), {
        cwd: spec.cwd,
        env: spec.env,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      })
      const done = new Promise((resolve, reject) => {
        child.once('error', reject)
        child.once('exit', (exitCode, signal) => resolve({ exitCode, signal }))
      })
      return {
        stdin: child.stdin,
        stdout: child.stdout,
        stderr: child.stderr,
        pid: child.pid,
        done,
        terminate() { try { child.kill() } catch {} },
        waitForExit() { return done.then(() => true, () => true) },
      }
    },
  }
}

// Load local SenseVoice model for objective ASR verification of synthesized audio.
const svRoot = process.env.DSH_HOME
  ? `${process.env.DSH_HOME}/speech-to-text/sensevoice/models`
  : join(homedir(), '.dsh', 'speech-to-text', 'sensevoice', 'models')
let recognizer = null
if (existsSync(`${svRoot}/sensevoice-onnx/model.int8.onnx`)) {
  recognizer = new sherpa.OfflineRecognizer({
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: {
      senseVoice: { model: `${svRoot}/sensevoice-onnx/model.int8.onnx`, language: 'auto', useInverseTextNormalization: 1 },
      tokens: `${svRoot}/sensevoice-onnx/tokens.txt`,
      numThreads: 2, provider: 'cpu', debug: 0,
    },
  })
}

function pcm16ToFloat32(buf) {
  const out = new Float32Array(buf.length / 2)
  for (let i = 0; i < out.length; i++) out[i] = buf.readInt16LE(i * 2) / 32768
  return out
}

function transcribe(pcmBuf, sampleRate) {
  if (!recognizer) return '(SenseVoice not cached, skipped ASR)'
  const samples = pcm16ToFloat32(pcmBuf)
  const stream = recognizer.createStream()
  stream.acceptWaveform({ samples, sampleRate })
  recognizer.decode(stream)
  return recognizer.getResult(stream).text.trim()
}

async function collect(gen) {
  const parts = []
  for await (const p of gen) parts.push(Buffer.from(p))
  return Buffer.concat(parts)
}

async function main() {
  const modelRoot = process.env.LTT_MODEL_ROOT || ''
  if (!modelRoot) {
    console.log('SKIP: set LTT_MODEL_ROOT to a folder containing piper and kokoro test models (vits-piper-zh_CN-xiao_ya-medium-int8 / kokoro-multi-lang-v1_1) to run real-model smoke tests.')
    process.exit(0)
  }
  const piperDir = join(modelRoot, 'vits-piper-zh_CN-xiao_ya-medium-int8')
  const kokoroDir = join(modelRoot, 'kokoro-multi-lang-v1_1')
  assert.ok(existsSync(piperDir), 'piper test model missing under LTT_MODEL_ROOT')
  assert.ok(existsSync(kokoroDir), 'kokoro test model missing under LTT_MODEL_ROOT')

  let currentSpec = { inspection: inspectModelDirectory(piperDir), numThreads: 4, speed: 1.0 }
  assert.equal(currentSpec.inspection.ok, true)

  const manager = new TtsWorkerManager({
    subprocess: fakeSubprocess(),
    getSherpaPath: () => sherpaDir,
    getSpec: () => currentSpec,
    idleTimeoutMs: () => 0,
  })

  try {
    console.log('1) Piper cold load + synthesize')
    const t0 = Date.now()
    const pcm1 = await collect(manager.synthesizeStream(['你好，欢迎使用本地语音插件。'], { sid: 0, speed: 1 }))
    const wall1 = Date.now() - t0
    assert.ok(pcm1.length > 10000 && pcm1.length % 2 === 0)
    const sr1 = manager.sampleRate
    const asr1 = transcribe(pcm1, sr1)
    console.log(`   ok: pcm=${pcm1.length}B sr=${sr1} coldWall=${wall1}ms asr="${asr1}"`)
    assert.ok(asr1.includes('本地') || asr1.includes('语音'))

    console.log('2) Warm reuse (same worker pid, fast second call)')
    const pid1 = manager.worker.pid
    const pcm2 = await collect(manager.synthesizeStream(['第二次调用应该直接复用进程。'], { sid: 0, speed: 1 }))
    assert.equal(manager.worker.pid, pid1)
    assert.ok(pcm2.length > 10000)
    console.log(`   ok: same pid ${pid1}, pcm=${pcm2.length}B`)

    console.log('3) Early cancellation (abort after first chunk must stop promptly and worker stays healthy)')
    const ac = new AbortController()
    const longText = '这是一段很长的中文文本，用来验证当我们点击停止按钮的时候，后台的原生推理能不能立刻停下来，并且不会卡住后面的朗读任务。'.repeat(4)
    const cancelStart = Date.now()
    let firstChunkAt = 0
    let receivedChunks = 0
    for await (const p of manager.synthesizeStream([longText], { sid: 0, speed: 1, signal: ac.signal })) {
      receivedChunks++
      if (!firstChunkAt) {
        firstChunkAt = Date.now()
        setTimeout(() => ac.abort(), 30)
      }
      void p
    }
    const afterAbortMs = Date.now() - firstChunkAt
    console.log(`   cancel stream ended after first chunk: total=${receivedChunks} chunks, elapsedAfterFirst=${afterAbortMs}ms`)
    assert.ok(afterAbortMs < 5000, 'cancel took too long')
    assert.ok(receivedChunks < 60, 'cancelled generation kept streaming far too long')
    // Worker must still serve the next job cleanly
    const afterCancelPcm = await collect(manager.synthesizeStream(['取消后重新朗读测试。'], { sid: 0, speed: 1 }))
    assert.ok(afterCancelPcm.length > 8000)
    console.log('   post-cancel synthesis ok, pcm=' + afterCancelPcm.length + 'B')
    void cancelStart

    console.log('4) Hot-switch model to Kokoro FP32 (auto-reloads worker, sampleRate becomes 24000)')
    currentSpec = { inspection: inspectModelDirectory(kokoroDir), numThreads: 8, speed: 1.0 }
    assert.equal(currentSpec.inspection.ok, true)
    const kPcm = await collect(manager.synthesizeStream(['切换到高精度模型了，听起来非常清楚。'], { sid: 3, speed: 1 }))
    assert.equal(manager.sampleRate, 24000)
    const kAsr = transcribe(kPcm, 24000)
    console.log(`   kokoro ok: pcm=${kPcm.length}B sr=${manager.sampleRate} asr="${kAsr}"`)
    assert.ok(kAsr.includes('模型') || kAsr.includes('清楚') || kAsr.includes('切换'))

    const kokoroVoices = currentSpec.inspection.speakers
    const voiceIdx = kokoroVoices.indexOf('zf_002')
    assert.ok(voiceIdx > 0)
    const vPcm = await collect(manager.synthesizeStream(['这是另一个音色。'], { sid: voiceIdx, speed: 1 }))
    assert.ok(vPcm.length > 5000)
    console.log(`   voice switch to ${kokoroVoices[voiceIdx]} (sid=${voiceIdx}) ok`)

    console.log('ALL WORKER SMOKE TESTS PASSED')
  } finally {
    await manager.dispose()
  }
}

main().then(() => process.exit(0)).catch(e => {
  console.error('SMOKE FAILED:', e.stack || e)
  process.exit(1)
})
