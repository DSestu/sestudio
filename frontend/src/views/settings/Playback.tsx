import { useState } from 'react'
import AiSetupProgress from '../../components/AiSetupProgress'
import { getVoicesSetup, runAiSetup, runVoicesSetup } from '../../api'
import { setBrowserQuality } from '../../browserFps'
import { loadPlayerPrefs, qualityPref, qualityValue } from '../../playerPrefs'
import { isSettingUp, useAiSetup, useVoicesSetup } from '../../useAiSetup'
import { forgetMediaOptions } from '../../useMediaOptions'
import { Choice, RowSelect, SettingRow, SettingsGroup, ToggleRow } from './rows'
import type { SettingsProps } from './SettingsView'

const LANGS = [
  { value: 'vf', label: 'VF' },
  { value: 'vostfr', label: 'VOSTFR' },
  { value: 'vo', label: 'VO' },
]
const HOLDS = [
  { value: 0, label: 'Off' },
  { value: 4, label: '4' },
  { value: 8, label: '8' },
]

/** Settings › Playback: language, quality, play on open, and AI frame rates. */
export default function Playback({ settings, onUpdate }: SettingsProps) {
  return (
    <>
      <SettingsGroup>
        <SettingRow label="Language" keywords="french english audio version" help="A title without it opens in what it has">
          <Choice label="Language" value={settings.lang} options={LANGS} onChange={lang => onUpdate({ lang })} />
        </SettingRow>
        <VideoQualitySetting />
        <ToggleRow
          label="Play on open"
          keywords="autoplay start"
          help="Off: opening a title only shows it, and what's playing keeps going"
          checked={settings.autoplay_on_open !== false}
          onChange={on => onUpdate({ autoplay_on_open: on })}
        />
      </SettingsGroup>

      <AiSection settings={settings} onUpdate={onUpdate} />
      <VoicesSection settings={settings} onUpdate={onUpdate} />
    </>
  )
}

/** Heights offered in the settings, before any video says which it has. */
const QUALITY_STEPS = [2160, 1440, 1080, 720, 480, 360, 240, 144]

/** The quality the player starts each video at: the same remembered choice
 *  as the dropdown beside the player, so changing either changes both. */
function VideoQualitySetting() {
  const [value, setValue] = useState(() => qualityValue(loadPlayerPrefs().quality))
  return (
    <SettingRow
      label="Quality"
      keywords="resolution 4k 1080p"
      htmlFor="set-quality"
      help="Where each video starts, or the closest below; the player's menu changes it too"
    >
      <RowSelect
        id="set-quality"
        value={value}
        onChange={e => {
          setValue(e.target.value)
          setBrowserQuality(qualityPref(e.target.value))
        }}
      >
        <option value="source">Source</option>
        <option value="auto">Auto</option>
        {QUALITY_STEPS.map(h => <option key={h} value={h}>{h}p</option>)}
      </RowSelect>
    </SettingRow>
  )
}

/** An execution provider as the user knows it: "TensorRT", "DirectML". */
function engineName(provider: string): string {
  const name = provider.replace(/ExecutionProvider$/, '')
  return ({ Tensorrt: 'TensorRT', Dml: 'DirectML', ROCM: 'ROCm' } as Record<string, string>)[name] ?? name
}

/**
 * AI frame rates: on or off, and the local setup they need — its progress,
 * what it found, and a way to run it (again).
 */
function AiSection({ settings, onUpdate }: SettingsProps) {
  const [setup, setSetup] = useAiSetup()
  const [error, setError] = useState('')
  const enabled = settings.frame_interpolation !== false
  const busy = isSettingUp(setup)
  const engine = setup?.providers[0]
  const [status, tone] = !setup ? ['…', 'text-base-content/50']
    : busy ? ['Setting up', 'text-info']
      : setup.step === 'ready' ? ['Ready', 'text-success']
        : setup.step === 'failed' ? ['Failed', 'text-error']
          : ['Not set up', 'text-warning']
  // What the setup found, as one line: "NVIDIA GeForce RTX 4090 · TensorRT · onnxruntime 1.31.1 · 160 frames drawn a second at 1080p".
  const found = setup && [
    setup.nvidia_gpu ?? 'No NVIDIA GPU',
    engine && engineName(engine),
    setup.runtime,
    setup.speed && `${Math.round(setup.speed)} frames drawn a second at 1080p`,
  ].filter(Boolean).join(' · ')

  function run() {
    if (setup?.step !== 'idle' && !window.confirm(
      'Download the model again and rebuild the GPU engine? AI frame rates are off until it is done.',
    )) return
    setError('')
    runAiSetup().then(setSetup, (e: Error) => setError(e.message))
  }

  return (
    <SettingsGroup
      title="AI frame rates"
      footnote={enabled && setup && (
        <div className="flex flex-col gap-1.5">
          {engine === 'CPUExecutionProvider' && (
            <p className="text-warning">
              No GPU reachable: the CPU is far too slow to keep up, so no AI frame rate is offered.
            </p>
          )}
          {(setup.error || error) && !busy && <p className="text-error break-words">{error || setup.error}</p>}
          <AiSetupProgress setup={setup} />
          <p>
            {setup.step === 'idle'
              ? 'Sets itself up the first time a video opens.'
              : 'Reinstall fetches the model and rebuilds the GPU engine; the runtime is kept while in use.'}
          </p>
        </div>
      )}
    >
      <ToggleRow
        label="Offer AI frame rates"
        keywords="fps 60 smooth interpolation gpu graphics card"
        help="Smoother motion, frames drawn on the server's GPU. Off downloads nothing"
        checked={enabled}
        onChange={on => {
          // Pickers ask again, so the AI rates come or go at once.
          forgetMediaOptions()
          void onUpdate({ frame_interpolation: on })
        }}
      />
      {enabled && (
        <SettingRow
          label="Smooth repeated frames"
          keywords="fps interpolation anime held drawings duplicate skip"
          help="For anime, and any video that shows a picture several times in a row, up to this many. Longer pauses stay still"
        >
          <Choice
            label="Smooth repeated frames"
            value={settings.ai_max_hold ?? 0}
            options={HOLDS}
            onChange={hold => void onUpdate({ ai_max_hold: hold })}
          />
        </SettingRow>
      )}
      {enabled && setup && (
        <SettingRow label="Engine" keywords="gpu graphics card fps frames install" help={found}>
          <span className={`text-xs font-medium whitespace-nowrap ${tone}`}>{status}</span>
          <button onClick={run} disabled={busy} className="btn btn-sm">
            {setup.step === 'idle' ? 'Set up now' : 'Reinstall'}
          </button>
        </SettingRow>
      )}
    </SettingsGroup>
  )
}

/**
 * AI voices (docs/SPEC-ai-voices.md): one switch each for dubs, subtitles and
 * the balance, over the one engine they share.
 */
function VoicesSection({ settings, onUpdate }: SettingsProps) {
  const [setup, setSetup] = useVoicesSetup()
  const [error, setError] = useState('')
  const on = Boolean(settings.ai_dubbing || settings.ai_subtitles || settings.ai_balance)
  const busy = isSettingUp(setup)
  const refused = setup?.refused
  const locked = !setup || Boolean(refused)
  const [status, tone] = refused ? ['Not available', 'text-warning']
    : busy ? ['Setting up', 'text-info']
      : setup?.step === 'ready' ? ['Ready', 'text-success']
        : setup?.step === 'failed' ? ['Failed', 'text-error']
          : ['Not set up', 'text-base-content/50']

  function flip(change: Partial<typeof settings>) {
    // The server starts the setup with the first of them: asked how it goes.
    void Promise.resolve(onUpdate(change)).then(() => getVoicesSetup()).then(setSetup, () => {})
  }

  function run() {
    setError('')
    runVoicesSetup().then(setSetup, (e: Error) => setError(e.message))
  }

  return (
    <>
    <SettingsGroup
      title="AI voices and subtitles"
      footnote={setup && !refused && (on || busy) && (
        <div className="flex flex-col gap-1.5">
          {(setup.error || error) && !busy && <p className="text-error break-words">{error || setup.error}</p>}
          <AiSetupProgress setup={setup} />
          {setup.crowded && (
            <p className="text-warning">
              Other programs hold memory on the graphics card, so dubs are made more slowly. Closing them helps.
            </p>
          )}
          <p>Everything is made on the server: no sound or text leaves it.</p>
        </div>
      )}
    >
      <ToggleRow
        label="AI dubbing"
        keywords="voices translate gpu"
        help="French or English, in the speakers' own voices. Off downloads nothing"
        checked={settings.ai_dubbing === true}
        disabled={locked && !settings.ai_dubbing}
        onChange={ai_dubbing => flip({ ai_dubbing })}
      />
      <ToggleRow
        label="AI subtitles"
        keywords="captions translate transcribe gpu"
        help="What is said, or its translation, where a video has none"
        checked={settings.ai_subtitles === true}
        disabled={locked && !settings.ai_subtitles}
        onChange={ai_subtitles => flip({ ai_subtitles })}
      />
      <ToggleRow
        label="Voices and background"
        keywords="volume music karaoke vocals"
        help="Turn either down: clearer speech, or a song without its singer"
        checked={settings.ai_balance === true}
        disabled={locked && !settings.ai_balance}
        onChange={ai_balance => flip({ ai_balance })}
      />
      <ToggleRow
        label="Prepare new episodes"
        keywords="automatic"
        help="Of the series you follow and watch with an AI dub: downloaded, then dubbed while nobody is watching"
        checked={settings.ai_prepare_new === true}
        disabled={!settings.ai_dubbing && !settings.ai_prepare_new}
        onChange={ai_prepare_new => flip({ ai_prepare_new })}
      />
      <ToggleRow
        label="Keep AI voices ready"
        keywords="ram vram preload gpu"
        help="A dub starts in seconds, for about 12 GB of the server's memory all the time. Off, they load when you open a video, which takes about a minute"
        checked={settings.ai_voices_ready === true}
        disabled={!on && !settings.ai_voices_ready}
        onChange={ai_voices_ready => flip({ ai_voices_ready })}
      />
      {setup && (
        <SettingRow
          label="Engine"
          keywords="gpu graphics card install"
          help={refused ?? [setup.gpu, setup.step === 'ready' ? `${setup.size_gb} GB on the server's disk` : `Downloads ${setup.size_gb} GB once`].filter(Boolean).join(' · ')}
        >
          <span className={`text-xs font-medium whitespace-nowrap ${tone}`}>{status}</span>
          {!refused && on && (
            <button onClick={run} disabled={busy} className="btn btn-sm">
              {setup.step === 'idle' ? 'Set up now' : 'Reinstall'}
            </button>
          )}
        </SettingRow>
      )}
    </SettingsGroup>
    {on && (settings.ai_dubbing || settings.ai_subtitles) && <PromptsSection settings={settings} onUpdate={onUpdate} />}
    </>
  )
}

const PROMPTS = [
  { key: 'voice-fr', label: 'French voice', help: 'Accent and tone, in a few words' },
  { key: 'voice-en', label: 'English voice', help: 'Accent and tone, in a few words' },
  { key: 'into-fr', label: 'French translation', help: 'Ends the sentence “Translate into …”' },
  { key: 'into-en', label: 'English translation', help: 'Ends the sentence “Translate into …”' },
]

/** What the models are told, each to change and to put back. */
function PromptsSection({ settings, onUpdate }: SettingsProps) {
  return (
    <SettingsGroup
      title="AI instructions"
      footnote="A change applies to what plays next, and to the rest of what is playing. Videos prepared ahead, and songs already made, keep what they have. Keep the voices' short: long ones can garble a line."
    >
      {PROMPTS.filter(p => settings.ai_dubbing || p.key.startsWith('into-')).map(p => (
        <PromptRow
          key={p.key}
          id={`set-${p.key}`}
          label={p.label}
          help={p.help}
          value={settings.ai_prompts?.[p.key] ?? ''}
          standard={settings.default_ai_prompts?.[p.key] ?? ''}
          onSave={text => onUpdate({ ai_prompts: { [p.key]: text } })}
        />
      ))}
    </SettingsGroup>
  )
}

function PromptRow({ id, label, help, value, standard, onSave }: {
  id: string
  label: string
  help: string
  value: string
  standard: string
  onSave: (text: string) => void
}) {
  // null while it shows what is stored.
  const [draft, setDraft] = useState<string | null>(null)
  const text = draft ?? value
  function save(next: string) {
    if (next !== value) onSave(next)
    setDraft(null)
  }
  return (
    <SettingRow label={label} help={help} keywords="ai prompt instructions" htmlFor={id} stacked>
      <form className="flex flex-wrap items-center gap-2" onSubmit={e => { e.preventDefault(); save(text) }}>
        <input
          id={id}
          className="input input-sm h-9 flex-1 basis-52 bg-base-100 border-0 text-sm"
          value={text}
          maxLength={200}
          placeholder="Nothing: as the voice comes"
          onChange={e => setDraft(e.target.value)}
        />
        <button type="submit" disabled={text === value} className="btn btn-sm h-9 btn-primary">Save</button>
        <button
          type="button"
          disabled={text === standard && value === standard}
          onClick={() => save(standard)}
          className="btn btn-sm h-9 btn-ghost"
        >
          Reset to default
        </button>
      </form>
    </SettingRow>
  )
}
