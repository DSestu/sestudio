import { useEffect, useState } from 'react'
import { openHarmonyBasics } from '../../components/music/harmony/store'
import { librariesApi, useLibraries, type AnalysisStatus, type ShareToken } from '../../musicLibraries'
import { Choice, RowSelect, SettingRow, SettingsGroup, ToggleRow } from './rows'
import { useSettingsSearch } from './settingsSearch'
import type { SettingsProps } from './SettingsView'

const FIELD = 'input input-sm h-9 flex-1 min-w-0 bg-base-100 border-0'

const fail = (e: Error) => window.alert(e.message)

/** The tonic-and-mode pass while it runs, polled while `on`; undefined when it is idle or done. */
function useModesProgress(on: boolean): AnalysisStatus['modes'] | undefined {
  const [modes, setModes] = useState<AnalysisStatus['modes']>()
  useEffect(() => {
    if (!on) return
    let alive = true
    const poll = () => librariesApi.analysisStatus().then(s => { if (alive) setModes(s.modes) }, () => {})
    void poll()
    const id = window.setInterval(poll, 3000)
    return () => { alive = false; window.clearInterval(id) }
  }, [on])
  return modes && modes.total > 0 && modes.done < modes.total ? modes : undefined
}

/** Settings › Music: the libraries, the genre model, the YouTube Music cookies file, and the tokens other sestudio servers read this one with. */
export default function Music({ settings, onUpdate }: SettingsProps) {
  const libraries = useLibraries()
  const searching = useSettingsSearch() !== null
  const [cookies, setCookies] = useState(settings.ytmusic_cookies ?? '')
  const [tokens, setTokens] = useState<ShareToken[]>([])
  const [label, setLabel] = useState('')
  const [fresh, setFresh] = useState<{ label: string; token: string }>()

  useEffect(() => { librariesApi.tokens().then(setTokens, () => {}) }, [])
  const modes = useModesProgress(!searching)

  const create = () =>
    librariesApi.createToken(label).then(t => {
      setFresh({ label: t.label, token: t.token })
      setLabel('')
      return librariesApi.tokens().then(setTokens)
    }, fail)
  const revoke = (t: ShareToken) => {
    if (!window.confirm(`Revoke “${t.label}”? Servers using it lose access at once.`)) return
    librariesApi.revokeToken(t.id).then(() => { setFresh(undefined); return librariesApi.tokens().then(setTokens) }, fail)
  }
  const reanalyse = (id?: string, name?: string) => {
    const what = name ? `every file in “${name}”` : 'every file in every library'
    if (window.confirm(`Analyse ${what} again? Key, mode, tempo, genre and structure are redone in the background; it can take a while.`)) {
      librariesApi.reanalyse(id).catch(fail)
    }
  }
  const analysed = libraries.filter(l => l.kind === 'local' || l.kind === 'local_folder')
  const tracks = libraries.reduce((n, l) => n + l.count, 0)
  const indexed = analysed.reduce((n, l) => n + (l.indexed ?? 0), 0)
  const indexing = analysed.some(l => l.indexing)
  const away = libraries.filter(l => l.state !== 'online')

  return (
    <>
      <SettingsGroup title="Libraries">
        {/* Where music lives is a storage with the music role, managed with the
            others in Settings › Storage (SPEC-storage §8.2). */}
        <SettingRow
          label={`${libraries.length} ${libraries.length === 1 ? 'library' : 'libraries'} · ${tracks} tracks`}
          keywords="folder add"
          help={
            indexing
              ? `Analysing: ${indexed} of ${analysed.reduce((n, l) => n + l.count, 0)} tracks`
              : away.length
                ? `${away.map(l => l.label).join(', ')} ${away.length === 1 ? 'is' : 'are'} away`
                : 'Added, renamed and removed in Storage'
          }
        >
          <a href="#/settings?s=storage&as=music" className="btn btn-ghost btn-sm">Storage ›</a>
        </SettingRow>
        {modes && (
          <SettingRow label="Reading tonic and mode" help={`${modes.done} of ${modes.total} tracks`}>
            <progress className="progress progress-primary w-24" value={modes.done} max={modes.total} aria-label="Tonic and mode progress" />
          </SettingRow>
        )}
        {!searching && analysed.length > 1 && (
          <button onClick={() => reanalyse()} className="mx-3 min-h-14 w-[calc(100%-1.5rem)] text-left text-[15px] font-medium text-primary border-base-300 border-t">
            Reanalyse all libraries
          </button>
        )}
      </SettingsGroup>

      <SettingsGroup title="Learn">
        <SettingRow label="Harmony basics" keywords="learn theory lesson" help="Eight short steps on scales, modes and mixing, no theory needed">
          <button onClick={openHarmonyBasics} className="btn btn-ghost btn-sm">Open</button>
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup
        title="Genres"
        footnote="The model is Essentia's Discogs-EffNet, licensed CC BY-NC-SA 4.0 (non-commercial use)."
      >
        <ToggleRow
          label="Detect genres with an AI model"
          keywords="style"
          help="About 18 MB, downloaded once. Off: file tags, then a guess from tempo and sound"
          checked={settings.music_genre_model !== false}
          onChange={on => void onUpdate({ music_genre_model: on })}
        />
      </SettingsGroup>

      <SettingsGroup title="Harmony">
        <SettingRow
          label="How keys are shown"
          keywords="harmony theory notation"
          help="Plain shows mood words. Theory shows key names. Plain, theory on tap shows words, and a tap opens the key card"
          stacked
        >
          <Choice
            label="How keys are shown"
            value={settings.music_theory_level ?? 'plain'}
            options={[{ value: 'plain', label: 'Plain' }, { value: 'tap', label: 'Plain, theory on tap' }, { value: 'theory', label: 'Theory' }]}
            onChange={v => void onUpdate({ music_theory_level: v })}
          />
        </SettingRow>
        <SettingRow label="Default harmony rule" keywords="key mixing" help="Used by Fits next, the builder and Autopilot" stacked>
          <Choice
            label="Default harmony rule"
            value={settings.music_harmony_rule ?? 'same'}
            options={[{ value: 'same', label: 'Same notes' }, { value: 'close', label: 'Close' }, { value: 'any', label: 'Any' }]}
            onChange={v => void onUpdate({ music_harmony_rule: v })}
          />
        </SettingRow>
        <ToggleRow
          label="Mood words"
          keywords="harmony mode"
          help="Floating, Bright, Warm... from the brightest mode to the darkest"
          checked={settings.music_mood_words !== false}
          onChange={on => void onUpdate({ music_mood_words: on })}
        />
        <SettingRow label="Autopilot follows" keywords="energy queue" htmlFor="set-autopilot-arc" help="The arc Autopilot uses when the queue runs out">
          <RowSelect
            id="set-autopilot-arc"
            value={settings.music_autopilot_arc ?? 'warmup'}
            onChange={e => void onUpdate({ music_autopilot_arc: e.target.value as NonNullable<SettingsProps['settings']['music_autopilot_arc']> })}
          >
            <option value="warmup">Warm-up, peak, cool-down</option>
            <option value="slow-burn">Slow burn</option>
            <option value="dubstep">Dubstep interlude</option>
            <option value="flat-out">Flat out</option>
          </RowSelect>
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup title="YouTube Music">
        <SettingRow
          label="Cookies file"
          keywords="youtube music login account"
          htmlFor="set-yt-cookies"
          help="A cookies.txt from a signed-in YouTube session, to list your liked songs"
          stacked
        >
          <div className="flex gap-2">
            <input
              id="set-yt-cookies"
              className={`${FIELD} font-mono`}
              placeholder="C:\path\to\cookies.txt"
              value={cookies}
              onChange={e => setCookies(e.target.value)}
            />
            <button onClick={() => void onUpdate({ ytmusic_cookies: cookies })} disabled={cookies === (settings.ytmusic_cookies ?? '')} className="btn btn-sm h-9 btn-primary">Save</button>
          </div>
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup
        title="Share music with another sestudio"
        footnote="A token lets another server list and play this one's music folders, read only. Give each server its own, and revoke it to cut it off."
      >
        <SettingRow label="New token" keywords="share server access" stacked>
          <div className="flex gap-2">
            <input
              aria-label="Name of the server this token is for"
              className={FIELD}
              placeholder="Who is it for? (e.g. Laptop)"
              value={label}
              onChange={e => setLabel(e.target.value)}
            />
            <button onClick={() => void create()} className="btn btn-sm h-9 btn-primary">Create token</button>
          </div>
          {fresh && (
            <div role="status" className="rounded-lg bg-base-100 p-3 text-sm">
              <p className="text-xs text-base-content/60">Token for {fresh.label}. Copy it now: it is not shown again.</p>
              <code className="block break-all font-mono select-all">{fresh.token}</code>
            </div>
          )}
        </SettingRow>
        {tokens.map(t => (
          <SettingRow key={t.id} label={t.label} help={`Made ${new Date(t.created * 1000).toLocaleDateString()}`}>
            <button onClick={() => revoke(t)} className="btn btn-ghost btn-sm">Revoke</button>
          </SettingRow>
        ))}
      </SettingsGroup>
    </>
  )
}
