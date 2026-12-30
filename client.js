/**
 * Browser half of dsh-local-tts: settings panel mounted on this bundle's
 * detail page via `plugins.bundle.config` (keyed by package name).
 * Pure React.createElement, theme-token CSS, SSE + loopback HTTP to our Host routes.
 */
window.__ModuleLoader__.load({
  id: 'dsh-local-tts',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useRef, useState } = React

    const NS = 'dsh-local-tts'
    const PREFIX = '/dsh-local-tts'

    const zh = { 'title': '本地语音设置' }
    const en = { 'title': 'Local TTS settings' }

    const CSS = `
.ltts-root{display:flex;flex-direction:column;gap:16px;max-width:960px;min-width:0;font-family:var(--dsw-font-family,system-ui,sans-serif);font-size:13px;line-height:20px;color:var(--dsw-alias-label-primary)}
.ltts-card{display:flex;flex-direction:column;gap:12px;min-width:0;padding:16px;border:0.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md,12px);background:var(--dsw-alias-bg-layer-1)}
.ltts-head{display:flex;align-items:center;justify-content:space-between;gap:12px;min-width:0;flex-wrap:wrap}
.ltts-title{font-size:14px;line-height:22px;font-weight:500;color:var(--dsw-alias-label-primary);min-width:0}
.ltts-sub{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);min-width:0}
.ltts-muted{font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary);min-width:0;overflow-wrap:anywhere}
.ltts-label{font-size:12px;line-height:18px;font-weight:500;color:var(--dsw-alias-label-secondary);display:block}
.ltts-field{display:flex;flex-direction:column;gap:4px;min-width:0}
.ltts-grid2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.ltts-row{display:flex;align-items:center;gap:8px;min-width:0;flex-wrap:wrap}
.ltts-row-between{display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0;flex-wrap:wrap}
.ltts-select,.ltts-input{box-sizing:border-box;width:100%;min-width:0;min-height:32px;padding:4px 8px;border:0.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-sm,8px);background:var(--dsw-specific-input-major,var(--dsw-alias-bg-layer-2));color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;line-height:20px;outline:none;transition:border-color var(--ds-transition-duration-fast,120ms) var(--ds-ease-in-out,ease)}
.ltts-select:hover,.ltts-input:hover{border-color:var(--dsw-alias-border-l4)}
.ltts-select:focus-visible,.ltts-input:focus-visible,.ltts-btn:focus-visible,.ltts-range:focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:2px}
.ltts-select:disabled,.ltts-input:disabled,.ltts-btn:disabled{opacity:.55;cursor:not-allowed}
.ltts-btn{appearance:none;display:inline-flex;align-items:center;justify-content:center;gap:4px;min-height:32px;padding:4px 12px;border:0.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-sm,8px);background:var(--dsw-alias-button-elevated-fill,var(--dsw-alias-bg-layer-2));color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;line-height:20px;font-weight:400;cursor:pointer;white-space:nowrap;transition:background var(--ds-transition-duration-fast,120ms) var(--ds-ease-in-out,ease),border-color var(--ds-transition-duration-fast,120ms) var(--ds-ease-in-out,ease)}
.ltts-btn:hover:not(:disabled){border-color:var(--dsw-alias-border-l4);background:var(--dsw-alias-interactive-bg-hover)}
.ltts-btn.ltts-btn-accent{border-color:var(--dsw-alias-state-business-primary);color:var(--dsw-alias-state-business-primary);font-weight:500}
.ltts-btn-sm{min-height:28px;padding:2px 8px;font-size:12px;line-height:18px}
.ltts-badge{display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:999px;font-size:11px;line-height:16px;font-weight:500;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);border:0.5px solid var(--dsw-alias-border-l1)}
.ltts-badge-ok{color:var(--dsw-alias-state-success-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 35%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 10%,transparent)}
.ltts-badge-warn{color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-2)}
.ltts-badge-brand{color:var(--dsw-alias-state-business-primary);border-color:var(--dsw-alias-state-business-primary)}
.ltts-dot{display:inline-block;width:8px;height:8px;border-radius:999px;background:var(--dsw-alias-label-tertiary);flex-shrink:0}
.ltts-dot-ok{background:var(--dsw-alias-state-success-primary)}
.ltts-dot-busy{background:var(--dsw-alias-state-business-primary)}
.ltts-dot-warn{background:var(--dsw-alias-state-warn-primary)}
.ltts-dot-bad{background:var(--dsw-alias-state-error-primary)}
.ltts-note{padding:8px 12px;border-radius:var(--dsw-radius-sm,8px);background:var(--dsw-alias-bg-layer-2);font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);min-width:0;overflow-wrap:anywhere}
.ltts-alert{display:flex;flex-direction:column;gap:8px;padding:8px 12px;border-radius:var(--dsw-radius-sm,8px);font-size:12px;line-height:18px;min-width:0;overflow-wrap:anywhere;border:0.5px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.ltts-alert-err{color:var(--dsw-alias-state-error-primary)}
.ltts-presets{display:flex;flex-direction:column;gap:8px;min-width:0}
.ltts-preset{display:flex;flex-direction:column;gap:8px;padding:12px;border:0.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-sm,8px);background:var(--dsw-alias-bg-layer-2);min-width:0}
.ltts-preset-active{border-color:var(--dsw-alias-state-business-primary)}
.ltts-preset-body{display:flex;flex-direction:column;gap:4px;min-width:0;flex:1}
.ltts-preset-name{font-size:13px;line-height:20px;font-weight:500;color:var(--dsw-alias-label-primary)}
.ltts-progress-track{width:100%;height:4px;border-radius:999px;background:var(--dsw-alias-border-l2);overflow:hidden}
.ltts-progress-fill{height:100%;background:var(--dsw-alias-state-business-primary);transition:width var(--ds-transition-duration-fast,120ms) var(--ds-ease-in-out,ease)}
.ltts-divider{height:0.5px;background:var(--dsw-alias-border-l1);width:100%}
.ltts-range{width:160px;accent-color:var(--dsw-alias-state-business-primary);cursor:pointer}
.ltts-num{width:72px}
.ltts-mono{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px;line-height:18px;word-break:break-all;white-space:pre-wrap;min-width:0}
.ltts-details{border:0.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-sm,8px);padding:8px 12px}
.ltts-details summary{cursor:pointer;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);font-weight:500;outline:none}
.ltts-details summary:focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));border-radius:var(--dsw-radius-xs,4px)}
@media(max-width:640px){.ltts-grid2{grid-template-columns:minmax(0,1fr)}.ltts-range{width:120px}}
@media(prefers-reduced-motion:reduce){.ltts-progress-fill,.ltts-btn,.ltts-select,.ltts-input{transition:none}}
`

    function formatBytes(n) {
      const v = Number(n) || 0
      if (v >= 1024 * 1024 * 1024) return (v / (1024 * 1024 * 1024)).toFixed(2) + ' GB'
      if (v >= 1024 * 1024) return (v / (1024 * 1024)).toFixed(1) + ' MB'
      if (v >= 1024) return Math.round(v / 1024) + ' KB'
      return v + ' B'
    }

    function voiceLabel(v) {
      const s = String(v || '')
      if (s === 'default') return '默认音色'
      const prefix = s.slice(0, 3)
      if (prefix === 'zf_') return s + '（中文女声）'
      if (prefix === 'zm_') return s + '（中文男声）'
      if (prefix === 'af_') return s + '（英语女声）'
      if (prefix === 'am_') return s + '（英语男声）'
      if (prefix === 'bf_') return s + '（英式女声）'
      if (prefix === 'bm_') return s + '（英式男声）'
      return s
    }

    function sampleTextForVoice(v) {
      return /^(af|am|bf|bm)_/.test(String(v || ''))
        ? 'Hello! This is a preview of your local voice.'
        : '你好，这是本地开源模型的语音朗读试听。'
    }

    function dirName(p) {
      const parts = String(p || '').split(/[\\/]/).filter(Boolean)
      return parts[parts.length - 1] || p || ''
    }

    function cardForTag(tag) {
      if (tag === 'engine') return 'engine'
      if (['dir', 'onnx', 'use-preset', 'download', 'cancel-dl', 'mirror', 'searchdirs'].includes(tag)) return 'model'
      return 'params'
    }

    async function fetchJson(path, options) {
      const res = await fetch(PREFIX + path, options)
      const data = await res.json().catch(() => ({}))
      if (!res.ok || data.ok === false) {
        throw new Error(data.error || ('请求失败 (HTTP ' + res.status + ')'))
      }
      return data
    }

    function post(path, body) {
      return fetchJson(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body || {}),
      })
    }

    function dotClass(kind) {
      return 'ltts-dot ' + (kind === 'ok' ? 'ltts-dot-ok' : kind === 'busy' ? 'ltts-dot-busy' : kind === 'warn' ? 'ltts-dot-warn' : kind === 'bad' ? 'ltts-dot-bad' : '')
    }

    function statusLine(kind, text, rightNode) {
      return h('div', { className: 'ltts-alert', role: 'status' },
        h('div', { className: 'ltts-row' },
          h('span', { className: dotClass(kind) }),
          h('span', { style: { flex: '1', minWidth: '160px' } }, text),
          rightNode || null,
        ),
      )
    }

    function Panel(props) {
      const view = props && props.view
      const [status, setStatus] = useState(null)
      const [connected, setConnected] = useState(false)
      const [errors, setErrors] = useState({ engine: '', model: '', params: '' })
      const [busy, setBusy] = useState('')
      const [dirInput, setDirInput] = useState('')
      const [searchInput, setSearchInput] = useState('')
      const [speedLocal, setSpeedLocal] = useState(null)
      const [speedText, setSpeedText] = useState('')
      const [audition, setAudition] = useState({ phase: 'idle', error: '' }) // idle | synth | playing
      const dirRef = useRef(null)
      const speedNumRef = useRef(null)
      const speedTimerRef = useRef(null)
      const previewAbortRef = useRef(null)
      const audioRef = useRef(null)
      const audioUrlRef = useRef('')

      const stopAudio = useCallback(() => {
        if (previewAbortRef.current) {
          try { previewAbortRef.current.abort() } catch {}
          previewAbortRef.current = null
        }
        if (audioRef.current) {
          try { audioRef.current.pause() } catch {}
          audioRef.current = null
        }
        if (audioUrlRef.current) {
          try { URL.revokeObjectURL(audioUrlRef.current) } catch {}
          audioUrlRef.current = ''
        }
        setAudition({ phase: 'idle', error: '' })
      }, [])

      useEffect(() => {
        let disposed = false
        let es = null

        fetchJson('/status')
          .then(data => {
            if (!disposed) { setStatus(data); setConnected(true) }
          })
          .catch(e => { if (!disposed) setErrors(prev => ({ ...prev, engine: e.message || String(e) })) })

        try {
          es = new EventSource(PREFIX + '/stream')
          es.addEventListener('message', (ev) => {
            if (disposed) return
            try { setStatus(JSON.parse(ev.data)); setConnected(true) } catch {}
          })
          es.onopen = () => { if (!disposed) setConnected(true) }
          es.onerror = () => { if (!disposed) setConnected(false) }
        } catch {}

        const poll = setInterval(() => {
          if (disposed) return
          if (view !== 'page' || !es || es.readyState !== 1) {
            fetchJson('/status').then(d => { if (!disposed) { setStatus(d); setConnected(true) } }).catch(() => { if (!disposed) setConnected(false) })
          }
        }, view !== 'page' ? 8000 : 5000)

        return () => {
          disposed = true
          clearInterval(poll)
          if (speedTimerRef.current) clearTimeout(speedTimerRef.current)
          if (es) es.close()
          stopAudio()
        }
      }, [view, stopAudio])

      useEffect(() => {
        if (!status) return
        if (!dirRef.current || document.activeElement !== dirRef.current) {
          setDirInput(status.settings.modelDirectory || '')
        }
        setSpeedLocal(status.settings.speed)
        if (document.activeElement !== speedNumRef.current) {
          setSpeedText(Number(status.settings.speed).toFixed(2))
        }
      }, [status && status.settings && status.settings.modelDirectory, status && status.settings && status.settings.speed]) // eslint-disable-line

      const runAction = useCallback(async (tag, fn) => {
        const group = cardForTag(tag)
        setBusy(tag)
        setErrors(prev => ({ ...prev, [group]: '' }))
        try {
          const data = await fn()
          if (data && data.status) setStatus(data.status)
          return data
        } catch (e) {
          const msg = String((e && e.message) || e)
          // Worker preload failures already render worker.lastError with stderr details in card 3.
          if (tag !== 'preload') setErrors(prev => ({ ...prev, [group]: msg }))
          return null
        } finally {
          setBusy('')
        }
      }, [])

      const saveSpeed = useCallback((rawVal) => {
        if (speedTimerRef.current) { clearTimeout(speedTimerRef.current); speedTimerRef.current = null }
        const parsed = Number(rawVal)
        if (!Number.isFinite(parsed)) {
          if (status) {
            const cur = Number(status.settings.speed)
            setSpeedLocal(cur)
            setSpeedText(cur.toFixed(2))
          }
          return
        }
        const v = Math.round(Math.min(2, Math.max(0.5, parsed)) * 100) / 100
        setSpeedLocal(v)
        setSpeedText(v.toFixed(2))
        if (status && Number(status.settings.speed) === v) return
        void runAction('speed', () => post('/settings', { speed: v }))
      }, [status, runAction])

      const scheduleSpeedSave = (v) => {
        if (speedTimerRef.current) clearTimeout(speedTimerRef.current)
        speedTimerRef.current = setTimeout(() => {
          speedTimerRef.current = null
          void runAction('speed', () => post('/settings', { speed: v }))
        }, 350)
      }

      const startAudition = useCallback(async (voice) => {
        // Works both during synthesis (cancel in-flight request) and playback (stop audio).
        if (audition.phase !== 'idle') {
          stopAudio()
          return
        }
        const ac = new AbortController()
        previewAbortRef.current = ac
        setErrors(prev => ({ ...prev, params: '' }))
        setAudition({ phase: 'synth', error: '' })
        try {
          const text = sampleTextForVoice(voice || (status && status.settings.localVoice) || '')
          const res = await fetch(PREFIX + '/preview', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ voice: voice || (status && status.settings.localVoice) || '', text }),
            signal: ac.signal,
          })
          if (ac.signal.aborted) return
          if (!res.ok) {
            const data = await res.json().catch(() => ({}))
            if (ac.signal.aborted) return
            throw new Error(data.error || ('试听失败 (HTTP ' + res.status + ')'))
          }
          const buf = await res.arrayBuffer()
          if (ac.signal.aborted) return
          const blob = new Blob([buf], { type: 'audio/wav' })
          const url = URL.createObjectURL(blob)
          const a = new Audio(url)
          audioRef.current = a
          audioUrlRef.current = url
          a.onended = () => stopAudio()
          a.onerror = () => stopAudio()
          await a.play()
          if (ac.signal.aborted) return
          setAudition({ phase: 'playing', error: '' })
        } catch (e) {
          if (ac.signal.aborted) return
          stopAudio()
          setAudition({ phase: 'idle', error: String((e && e.message) || e) })
        }
      }, [audition.phase, status, stopAudio])

      if (view === 'summary') {
        if (!status) return h('span', null, '正在读取本地语音状态…')
        const label = status.engine === 'local' ? '本地模型' : status.engine === 'deepseek' ? 'DeepSeek 云端' : '自动'
        return h('span', null, '朗读引擎：' + label + ' · ' + (status.model.ok ? '本地模型就绪' : '本地模型待配置'))
      }

      const panelTitle = props && typeof props.t === 'function' ? props.t('title') : '本地语音设置'

      if (!status) {
        return h('div', { className: 'ltts-root' },
          h('style', null, CSS),
          h('div', { className: 'ltts-card' },
            h('div', { className: 'ltts-sub', role: 'status' }, '正在连接本地语音服务…'),
            errors.engine ? h('div', { className: 'ltts-alert ltts-alert-err', role: 'alert' }, errors.engine) : null,
          ),
        )
      }

      const isLocalSelected = status.activeProvider === status.providerId
      const activeInfo = status.providers.find(p => p.id === status.activeProvider) || null
      const model = status.model
      const worker = status.worker
      const dl = status.download
      const s = status.settings
      const currentSpeed = speedLocal !== null ? speedLocal : s.speed

      // Engine banner (long text stays label-primary for contrast; colored dot carries state).
      let engineBanner = null
      if (!status.ttsReady) {
        engineBanner = statusLine('warn', '朗读注册表服务未运行：请到本页下方「包含的组件」列表确认「语音合成 (text-to-speech)」未被单独关闭（建议保持全部开启），或重新打开本插件顶部总开关。')
      } else if (!activeInfo) {
        engineBanner = statusLine('warn', `当前配置的朗读引擎（${status.activeProvider || '未知'}）未注册到朗读服务中（可能是外部修改了配置，或此前使用的其他插件已停用）。请在上方「朗读引擎」下拉重新选择「本地开源模型」或「DeepSeek 云端」即可恢复。`)
      } else if (activeInfo.phase === 'ready') {
        engineBanner = statusLine('ok',
          `当前朗读引擎已就绪 · 通道：${isLocalSelected ? '本地开源模型（免费离线）' : 'DeepSeek 云端（按字符计费）'} · 当前音色：${voiceLabel(activeInfo.voice || s.localVoice)}`)
      } else if (activeInfo.reason === 'sign-in-required') {
        engineBanner = h('div', { className: 'ltts-alert', role: 'status' },
          h('div', { className: 'ltts-row' },
            h('span', { className: dotClass('warn') }),
            h('span', { style: { flex: '1', minWidth: '180px' } },
              'DeepSeek 云端尚未就绪：需要登录 DeepSeek 账号或配置 DeepSeek API Key（可前往 DSH「设置 → 账号」登录，或配置 API Key）。你也可以随时切回本地模型免费朗读。'),
          ),
          h('div', { className: 'ltts-row' },
            h('button', {
              type: 'button', className: 'ltts-btn ltts-btn-sm ltts-btn-accent',
              onClick: () => {
                const opened = props && typeof props.openSignIn === 'function' ? props.openSignIn() : false
                if (!opened) setErrors(prev => ({ ...prev, engine: '未能直接打开登录窗口，请前往 DSH 左侧「设置 → 账号」登录 DeepSeek，或在「设置 → 模型」中配置 DeepSeek API Key。' }))
              },
            }, '去登录 DeepSeek'),
            h('button', {
              type: 'button', className: 'ltts-btn ltts-btn-sm', disabled: busy !== '',
              onClick: () => { void runAction('engine', () => post('/engine', { mode: 'local' })) },
            }, '切回本地模型'),
          ),
        )
      } else {
        engineBanner = h('div', { className: 'ltts-alert', role: 'alert' },
          h('div', { className: 'ltts-row' },
            h('span', { className: dotClass('warn') }),
            h('span', { style: { flex: '1', minWidth: '180px' } },
              '当前朗读引擎未就绪：' + (activeInfo.message || (isLocalSelected ? model.message : '服务暂不可用')) + (isLocalSelected && !model.ok ? '（可在下方选择模型目录或下载预设模型；未就绪期间官方喇叭按钮会自动隐藏）' : '')),
          ),
        )
      }

      const privacyNote = isLocalSelected
        ? '当前实际使用本地模型：所有文本处理与语音合成都在你的电脑 CPU 上完成，不联网、不上传文本、不按字收费。'
        : status.activeProvider === 'deepseek-tts'
          ? '当前实际使用 DeepSeek 云端：朗读文本会发送到 DeepSeek 语音接口并按字符计费。想免费离线朗读请把上方「朗读引擎」切到「本地开源模型」。'
          : '当前实际朗读通道未就绪，请根据上方状态提示处理。'

      const modeMismatch = s.engine === 'local' ? !isLocalSelected
        : s.engine === 'deepseek' ? status.activeProvider !== 'deepseek-tts'
          : false

      const voiceOptions = model.speakers.length ? model.speakers : (status.activeVoice && isLocalSelected ? [status.activeVoice] : [])
      const selectedLocalVoice = model.speakers.includes(s.localVoice) ? s.localVoice : (voiceOptions[0] || '')

      const workerLabel = worker.phase === 'ready' ? '模型已加载到内存（唤醒即读）'
        : worker.phase === 'busy' ? '正在合成语音…'
          : worker.phase === 'loading' ? '正在加载本地模型…'
            : worker.phase === 'error' ? '本地进程异常'
              : '模型未加载（首次朗读自动唤醒）'
      const workerDot = worker.phase === 'ready' ? 'ok' : (worker.phase === 'busy' || worker.phase === 'loading') ? 'busy' : worker.phase === 'error' ? 'bad' : 'warn'

      const threadOptions = Array.from(new Set([2, 4, 6, 8, 12, 16, 24, s.numThreads].filter(n => n >= 1 && n <= 32))).sort((a, b) => a - b)

      const applyDirInput = () => {
        const trimmed = dirInput.trim()
        const changed = trimmed !== (s.modelDirectory || '')
        void runAction('dir', () => post('/settings', {
          modelDirectory: trimmed,
          ...(changed ? { preferredModelFile: '' } : {}),
        }))
      }

      const bottomUsage = isLocalSelected
        ? '使用方法：回到对话页，等助手回复完成后点击回复下方的「朗读」按钮即可离线朗读。代码块与表格默认跳过；中途停止播放只会取消当前段落的生成。若找不到「朗读」按钮，请查看本页顶部引擎状态是否就绪。'
        : '当前引擎不是本地模型，点击回复下方的「朗读」会走 DeepSeek 云端语音接口（按字符计费）。如需免费离线朗读，请在上方将朗读引擎切到「本地开源模型」。若对话页找不到「朗读」按钮，说明当前引擎未就绪（如云端未登录或本地模型缺失）。'

      return h('div', { className: 'ltts-root' },
        h('style', null, CSS),

        // ---------------- 1. Engine card ----------------
        h('section', { className: 'ltts-card', 'aria-label': '朗读引擎' },
          h('div', { className: 'ltts-head' },
            h('span', { className: 'ltts-title' }, panelTitle),
            h('span', { className: 'ltts-row', style: { gap: '8px' } },
              h('span', { className: dotClass(connected ? 'ok' : 'warn') }),
              h('span', { className: 'ltts-sub' }, connected ? '已连接本机服务' : '服务连接断开，重连中…'),
            ),
          ),
          h('div', { className: 'ltts-field' },
            h('label', { className: 'ltts-label', htmlFor: 'ltts-engine' }, '朗读引擎（切换立即生效并保存）'),
            h('select', {
              id: 'ltts-engine', className: 'ltts-select', value: s.engine || status.engine,
              disabled: busy !== '',
              onChange: (e) => { void runAction('engine', () => post('/engine', { mode: e.target.value })) },
            },
              h('option', { value: 'local' }, '本地开源模型（免费离线，不上传文本）'),
              h('option', { value: 'deepseek' }, 'DeepSeek 云端（需 DeepSeek 登录或 API Key，按字计费）'),
              h('option', { value: 'auto' }, '自动（本地模型就绪用本地，否则用 DeepSeek 云端）'),
            ),
          ),
          engineBanner,
          h('div', { className: 'ltts-muted' },
            privacyNote + (modeMismatch ? '（与下拉所选模式正在同步中，稍候自动一致。）' : '') + (!isLocalSelected && worker.phase === 'ready' ? ' 本地模型当前仍在内存中，可点下方「释放内存」立即腾出。' : '')),
          h('div', { className: 'ltts-note' },
            '本插件已内置官方朗读所需的组件行，请勿同时开启官方「语音朗读 (Read aloud)」插件：两者会共用同一批行、互相覆盖设置（不会弹出报错提示）。若你在官方「语音朗读」页看到总开关关闭但组件显示「运行中」、或仍写「按字符计费」的固定文案，均因共享组件所致，请以本页顶部状态条为准。本页下方「包含的组件」列表请保持全部开启，不要单独关闭其中某一行。若日后要停用本插件并改回官方包，请先在这里把朗读引擎切到 DeepSeek 云端再关闭本包。'),
          errors.engine ? h('div', { className: 'ltts-alert ltts-alert-err', role: 'alert' }, errors.engine) : null,
        ),

        // ---------------- 2. Local model card ----------------
        h('section', { className: 'ltts-card', 'aria-label': '本地模型管理' },
          h('div', { className: 'ltts-head' },
            h('span', { className: 'ltts-title' }, '本地开源模型'),
            h('span', { className: 'ltts-badge ' + (model.ok ? 'ltts-badge-ok' : 'ltts-badge-warn') },
              model.ok ? '模型文件就绪' : '待选择 / 准备模型'),
          ),
          errors.model ? h('div', { className: 'ltts-alert ltts-alert-err', role: 'alert' }, errors.model) : null,

          status.searchResults.length > 0
            ? h('div', { className: 'ltts-field' },
              h('label', { className: 'ltts-label', htmlFor: 'ltts-quick-dir' }, '从本机已扫描到的模型中快速选择'),
              h('select', {
                id: 'ltts-quick-dir', className: 'ltts-select', value: '',
                disabled: busy !== '',
                onChange: (e) => {
                  const val = e.target.value
                  if (!val) return
                  setDirInput(val)
                  void runAction('dir', () => post('/settings', { modelDirectory: val, preferredModelFile: '' }))
                },
              },
                h('option', { value: '' }, '选择模型文件夹以切换…（共 ' + status.searchResults.length + ' 个候选）'),
                status.searchResults.map(item => h('option', { key: item.dir, value: item.dir },
                  (item.ok ? '✓ ' : '△ ') + dirName(item.dir) + '（' + (item.family === 'kokoro' ? 'Kokoro' : 'VITS/Piper') + (item.ok ? ' · ' + item.speakersCount + ' 音色' : ' · 文件不全') + '）— ' + item.dir,
                )),
              ),
            )
            : null,

          h('div', { className: 'ltts-field' },
            h('label', { className: 'ltts-label', htmlFor: 'ltts-model-dir' }, '模型目录（自己下载解压的开源模型文件夹绝对路径）'),
            h('div', { className: 'ltts-row' },
              h('div', { style: { flex: '1', minWidth: '180px' } },
                h('input', {
                  id: 'ltts-model-dir', ref: dirRef, className: 'ltts-input', type: 'text',
                  placeholder: '例如 D:\\models\\kokoro-multi-lang-v1_1 或 D:\\models\\vits-piper-...',
                  value: dirInput,
                  onChange: (e) => setDirInput(e.target.value),
                  onKeyDown: (e) => { if (e.key === 'Enter') applyDirInput() },
                }),
              ),
              h('button', {
                type: 'button', className: 'ltts-btn ltts-btn-accent', disabled: busy !== '',
                onClick: applyDirInput,
              }, busy === 'dir' ? '检测中…' : '检测并应用'),
            ),
            h('div', { className: 'ltts-row' },
              h('span', { className: dotClass(model.ok ? 'ok' : 'warn') }),
              h('span', { className: 'ltts-sub' },
                model.ok
                  ? (model.family === 'kokoro' ? 'Kokoro' : 'VITS/Piper') + ' 模型就绪 · 文件：' + model.modelFile + ' · ' + model.speakersCount + ' 个发音人 · ' + model.sampleRate + ' Hz'
                  : model.message),
            ),
            model.ok && model.family === 'kokoro' && (!model.hasChineseLexicon || !model.hasEspeakData)
              ? h('div', { className: 'ltts-note' },
                '注意：目录中未找到中文注音词表（lexicon-zh.txt）或 espeak-ng-data 目录，中文朗读可能发音不准或失败，建议使用完整的 Kokoro 中文模型包。')
              : null,
            !model.ok && model.onnxCommunityLayout
              ? h('div', { className: 'ltts-note' },
                '检测到这是 onnx-community 原始导出格式（tokenizer.json + 散文件 voices/）。sherpa-onnx 原生推理需要 tokens.txt、合并的 voices.bin 与 lexicon-zh.txt。最简单的做法：直接用下方预设一键下载，或自行下载 k2-fsa/sherpa-onnx 官方打包的模型压缩包解压后填入路径。')
              : null,
          ),

          model.onnxFiles.length > 1
            ? h('div', { className: 'ltts-field' },
              h('label', { className: 'ltts-label', htmlFor: 'ltts-onnx-file' }, '选择目录内使用的 .onnx 权重文件'),
              h('select', {
                id: 'ltts-onnx-file', className: 'ltts-select', value: model.onnxFiles.includes(s.preferredModelFile) ? s.preferredModelFile : '',
                disabled: busy !== '',
                onChange: (e) => { void runAction('onnx', () => post('/settings', { preferredModelFile: e.target.value })) },
              },
                h('option', { value: '' }, '自动选择（当前：' + model.modelFile + '）'),
                model.onnxFiles.map(f => h('option', { key: f, value: f }, f)),
              ),
            )
            : null,

          h('div', { className: 'ltts-divider' }),
          h('div', { className: 'ltts-row-between' },
            h('span', { className: 'ltts-title' }, '内置模型包（一键下载到本地）'),
            h('div', { className: 'ltts-row' },
              h('span', { className: 'ltts-label' }, '下载源'),
              h('select', {
                className: 'ltts-select', style: { width: 'auto', minWidth: '200px' }, value: s.mirror || 'auto',
                disabled: busy !== '' || dl.active,
                'aria-label': '下载源',
                onChange: (e) => { void runAction('mirror', () => post('/settings', { mirror: e.target.value })) },
              },
                h('option', { value: 'auto' }, '自动选择（探测官方/镜像）'),
                h('option', { value: 'official' }, 'GitHub 官方直连'),
                h('option', { value: 'mirror' }, '国内镜像加速（gh-proxy）'),
              ),
            ),
          ),

          !isLocalSelected
            ? h('div', { className: 'ltts-note ltts-row-between' },
              h('span', { style: { flex: '1', minWidth: '200px' } },
                '当前朗读引擎不是本地模型：在这里选择或下载模型只会更新本地模型文件，不会自动切换计费通道。'),
              h('button', {
                type: 'button', className: 'ltts-btn ltts-btn-sm ltts-btn-accent', disabled: busy !== '',
                onClick: () => { void runAction('engine', () => post('/engine', { mode: 'local' })) },
              }, '切为本地模型朗读'),
            )
            : null,

          dl.active || dl.phase === 'done' || dl.phase === 'failed' || dl.phase === 'cancelled'
            ? h('div', { className: 'ltts-note', role: dl.phase === 'failed' ? 'alert' : 'status' },
              h('div', { className: 'ltts-row-between' },
                h('span', { style: { fontWeight: 500, color: dl.phase === 'failed' ? 'var(--dsw-alias-state-error-primary)' : 'var(--dsw-alias-label-primary)' } },
                  (dl.phase === 'downloading' ? '下载中 ' + dl.percent + '%' : dl.phase === 'verifying' ? '校验 SHA-256 中' : dl.phase === 'extracting' ? '解压安装中' : dl.phase === 'probing' ? '探测下载源中' : dl.phase === 'done' ? '已完成' : dl.phase === 'failed' ? '下载失败' : '已取消') + (dl.label ? ' · ' + dl.label : '')),
                dl.active ? h('button', {
                  type: 'button', className: 'ltts-btn ltts-btn-sm', disabled: busy !== '',
                  onClick: () => { void runAction('cancel-dl', () => post('/cancel-download')) },
                }, '取消下载') : null,
              ),
              dl.active ? h('div', { className: 'ltts-progress-track', style: { marginTop: '8px' } },
                h('div', { className: 'ltts-progress-fill', style: { width: (dl.phase === 'downloading' ? dl.percent : 100) + '%' } })) : null,
              h('div', { className: 'ltts-muted', style: { marginTop: '4px' } },
                dl.active
                  ? (dl.phase === 'downloading' ? formatBytes(dl.receivedBytes) + ' / ' + formatBytes(dl.totalBytes) + (dl.speedBps ? ' · ' + formatBytes(dl.speedBps) + '/s' : '') + (dl.sourceLabel ? ' · ' + dl.sourceLabel : '') : dl.message)
                  : dl.phase === 'failed'
                    ? (dl.error || dl.message) + '（可切换上方下载源，或改选「自动选择」后点击模型卡片上的「下载模型」重试）'
                    : (dl.error || dl.message)),
            )
            : null,

          h('div', { className: 'ltts-presets' },
            (status.presets || []).map(p => {
              const installedDir = p.installedDir || ''
              const usingThis = model.ok && installedDir && model.dir.toLowerCase() === installedDir.toLowerCase()
              const isDownloadingThis = dl.active && dl.presetId === p.id
              const btnLabel = isDownloadingThis ? '下载中…' : '下载模型'
              return h('div', { key: p.id, className: 'ltts-preset' + (usingThis ? ' ltts-preset-active' : '') },
                h('div', { className: 'ltts-row-between' },
                  h('div', { className: 'ltts-preset-body' },
                    h('div', { className: 'ltts-row', style: { gap: '8px' } },
                      h('span', { className: 'ltts-preset-name' }, p.shortLabel || p.label),
                      p.recommended ? h('span', { className: 'ltts-badge ltts-badge-brand' }, '推荐') : null,
                      installedDir ? h('span', { className: 'ltts-badge ltts-badge-ok' }, '本机已有') : null,
                      h('span', { className: 'ltts-badge' }, p.license || '见模型仓库'),
                      h('span', { className: 'ltts-muted' }, '下载约 ' + Math.round(p.bytes / 1e6) + ' MB · 解压约 ' + Math.round((p.diskEstimateBytes || p.bytes) / 1e6) + ' MB'),
                    ),
                    h('div', { className: 'ltts-muted' }, p.description),
                  ),
                  h('div', { style: { flexShrink: 0 } },
                    usingThis
                      ? h('span', { className: 'ltts-badge ltts-badge-ok' }, '正在使用')
                      : installedDir
                        ? h('button', {
                          type: 'button', className: 'ltts-btn ltts-btn-sm ltts-btn-accent', disabled: busy !== '',
                          onClick: () => {
                            setDirInput(installedDir)
                            void runAction('use-preset', () => post('/settings', { modelDirectory: installedDir, preferredModelFile: '' }))
                          },
                        }, '设为本地模型')
                        : h('button', {
                          type: 'button', className: 'ltts-btn ltts-btn-sm', disabled: busy !== '' || dl.active,
                          onClick: () => { void runAction('download', () => post('/download', { presetId: p.id })) },
                        }, btnLabel),
                  ),
                ),
              )
            }),
          ),
          h('div', { className: 'ltts-muted' },
            '内置预设只收录 Apache-2.0 / MIT 等宽松许可的模型；下载均核对官方大小与 SHA-256（镜像下载同样校验）。你也可自行下载模型解压到任意目录，把绝对路径粘贴到上方「模型目录」（自行放入的模型请自行核对其许可条款，例如部分 Piper 音色仅限非商业使用）。'),

          h('details', { className: 'ltts-details' },
            h('summary', null, '高级：添加模型搜索父目录（自动列出该目录下所有模型）'),
            h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '8px' } },
              (s.modelSearchDirs || []).map(d => h('div', { key: d, className: 'ltts-row-between' },
                h('span', { className: 'ltts-mono' }, d),
                h('button', {
                  type: 'button', className: 'ltts-btn ltts-btn-sm', disabled: busy !== '',
                  onClick: () => {
                    const next = (s.modelSearchDirs || []).filter(x => x !== d)
                    void runAction('searchdirs', () => post('/settings', { modelSearchDirs: next }))
                  },
                }, '移除'),
              )),
              h('div', { className: 'ltts-row' },
                h('div', { style: { flex: '1', minWidth: '180px' } },
                  h('input', {
                    className: 'ltts-input', type: 'text', value: searchInput, placeholder: '例如 D:\\models 或 E:\\ai\\tts-models',
                    'aria-label': '新增模型搜索目录',
                    onChange: (e) => setSearchInput(e.target.value),
                  })),
                h('button', {
                  type: 'button', className: 'ltts-btn ltts-btn-sm', disabled: busy !== '' || !searchInput.trim(),
                  onClick: () => {
                    const next = [...(s.modelSearchDirs || []), searchInput.trim()]
                    setSearchInput('')
                    void runAction('searchdirs', () => post('/settings', { modelSearchDirs: next }))
                  },
                }, '添加目录'),
              ),
            ),
          ),
        ),

        // ---------------- 3. Voice & parameters card ----------------
        h('section', { className: 'ltts-card', 'aria-label': '音色与朗读参数' },
          h('div', { className: 'ltts-title' }, '音色与朗读参数'),
          errors.params ? h('div', { className: 'ltts-alert ltts-alert-err', role: 'alert' }, errors.params) : null,

          h('div', { className: 'ltts-grid2' },
            h('div', { className: 'ltts-field' },
              h('label', { className: 'ltts-label', htmlFor: 'ltts-local-voice' }, '本地音色（Kokoro 可直接选，Piper 单音色自动）'),
              h('select', {
                id: 'ltts-local-voice', className: 'ltts-select', value: selectedLocalVoice,
                disabled: busy !== '' || !voiceOptions.length,
                onChange: (e) => { void runAction('voice', () => post('/voice', { voice: e.target.value })) },
              }, voiceOptions.map(v => h('option', { key: v, value: v }, voiceLabel(v)))),
            ),
            h('div', { className: 'ltts-field' },
              h('span', { className: 'ltts-label' }, '试听本地音色（不影响当前引擎选择）'),
              h('div', { className: 'ltts-row' },
                h('button', {
                  type: 'button', className: 'ltts-btn',
                  disabled: !model.ok,
                  onClick: () => { void startAudition(selectedLocalVoice) },
                }, audition.phase === 'synth' ? '取消合成' : audition.phase === 'playing' ? '停止试听' : '▶ 试听当前音色'),
                !model.ok ? h('span', { className: 'ltts-muted' }, '请先配置好本地模型') : null,
              ),
            ),
          ),
          audition.error ? h('div', { className: 'ltts-alert ltts-alert-err', role: 'alert' }, audition.error) : null,

          h('div', { className: 'ltts-grid2' },
            h('div', { className: 'ltts-field' },
              h('label', { className: 'ltts-label', htmlFor: 'ltts-speed' }, '朗读语速：' + Number(currentSpeed).toFixed(2) + 'x'),
              h('div', { className: 'ltts-row' },
                h('input', {
                  id: 'ltts-speed', type: 'range', className: 'ltts-range', min: 0.5, max: 2, step: 0.05, value: currentSpeed,
                  onChange: (e) => {
                    const v = Number(e.target.value)
                    setSpeedLocal(v)
                    if (document.activeElement !== speedNumRef.current) setSpeedText(v.toFixed(2))
                    scheduleSpeedSave(v)
                  },
                }),
                h('input', {
                  ref: speedNumRef, type: 'number', className: 'ltts-input ltts-num', min: 0.5, max: 2, step: 0.05,
                  value: speedText || Number(currentSpeed).toFixed(2),
                  'aria-label': '语速数值',
                  onChange: (e) => setSpeedText(e.target.value),
                  onBlur: () => saveSpeed(speedText),
                  onKeyDown: (e) => { if (e.key === 'Enter') e.currentTarget.blur() },
                }),
              ),
            ),
            h('div', { className: 'ltts-field' },
              h('label', { className: 'ltts-label', htmlFor: 'ltts-threads' }, 'CPU 推理线程数（Kokoro FP32 推荐 8）'),
              h('select', {
                id: 'ltts-threads', className: 'ltts-select', value: String(s.numThreads), disabled: busy !== '',
                onChange: (e) => { void runAction('threads', () => post('/settings', { numThreads: Number(e.target.value) })) },
              }, threadOptions.map(n => h('option', { key: n, value: String(n) }, n + ' 线程'))),
            ),
          ),

          h('div', { className: 'ltts-field' },
            h('label', { className: 'ltts-label', htmlFor: 'ltts-idle' }, '空闲自动释放内存（释放后下次点喇叭自动唤醒，约 1~2 秒）'),
            h('select', {
              id: 'ltts-idle', className: 'ltts-select', value: String(s.idleTimeoutMs), disabled: busy !== '',
              onChange: (e) => { void runAction('idle', () => post('/settings', { idleTimeoutMs: Number(e.target.value) })) },
            },
              h('option', { value: '0' }, '常驻内存（不自动卸载，唤醒最快）'),
              h('option', { value: '300000' }, '空闲 5 分钟后释放'),
              h('option', { value: '600000' }, '空闲 10 分钟后释放（默认）'),
              h('option', { value: '1800000' }, '空闲 30 分钟后释放'),
            ),
          ),

          h('div', { className: 'ltts-divider' }),
          h('div', { className: 'ltts-row-between' },
            h('div', { className: 'ltts-row' },
              h('span', { className: dotClass(workerDot) }),
              h('span', { className: 'ltts-sub', style: { color: 'var(--dsw-alias-label-primary)' } }, workerLabel),
              worker.numSpeakers && (worker.phase === 'ready' || worker.phase === 'busy')
                ? h('span', { className: 'ltts-muted' }, '（' + worker.numSpeakers + ' 发音人 · ' + worker.sampleRate + ' Hz）') : null,
            ),
            h('div', { className: 'ltts-row' },
              h('button', {
                type: 'button', className: 'ltts-btn ltts-btn-sm', disabled: busy !== '' || !model.ok,
                onClick: () => { void runAction('preload', () => post('/worker', { action: 'preload' })) },
              }, busy === 'preload' ? '加载中…' : '预加载模型'),
              h('button', {
                type: 'button', className: 'ltts-btn ltts-btn-sm', disabled: busy !== '' || worker.phase === 'off',
                onClick: () => { void runAction('unload', () => post('/worker', { action: 'unload' })) },
              }, '释放内存'),
            ),
          ),
          worker.lastError && worker.phase === 'error'
            ? h('div', { className: 'ltts-alert', role: 'alert' },
              h('div', { style: { color: 'var(--dsw-alias-state-error-primary)' } }, worker.lastError),
              h('div', { className: 'ltts-sub' }, '可点击上方「释放内存」重置进程状态后再试，或检查模型目录文件是否完整。'),
              worker.stderrTail
                ? h('details', { className: 'ltts-details' },
                  h('summary', null, '查看底层进程日志（stderr）'),
                  h('div', { className: 'ltts-mono', style: { marginTop: '8px' } }, worker.stderrTail),
                )
                : null,
            )
            : null,
          h('div', { className: 'ltts-muted' }, bottomUsage),
        ),
      )
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        try { ctx.effect(() => ctx.locale.register(NS, { zh, en })) } catch {}
        ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
          name: 'plugins.bundle.config',
          key: 'dsh-local-tts',
          locale: NS,
          order: 10,
          inject: () => ({
            openSignIn: () => {
              try {
                const svc = ctx.get('accountSignIn')
                if (svc && typeof svc.open === 'function') { svc.open(); return true }
              } catch {}
              return false
            },
          }),
        }, Panel))
      },
    }
  },
})
