import type { CollectionEntry, ListName } from './collections'
import type { SortBy } from './mediaFiles'
import type { PlayerPrefs } from './playerPrefs'
import type { WatchEntry } from './watchState'

export interface SeasonCard {
  newsid: string
  title: string
  series_name: string
  season_number: number
  poster_url: string
  page_url: string
  is_film: boolean
  is_anime: boolean
  /** Id of the content site this card came from; absent means 'fstream'. */
  source?: string
  /** Release year parsed from the search title, 0 when absent. */
  year?: number
  /** Other source pages for this same title (other languages or mirrors), set
   *  by mergeCards. The detail view unions their languages. */
  alt_page_urls?: string[]
  /** The same alternates whole, so the card can list them and open one on its
   *  own when the merge was wrong. `alt_page_urls` is their flattened form. */
  alts?: SeasonCard[]
  /** The show's other seasons, already merged themselves, when seasons are
   *  collapsed into one card. Never mixed into `alts`: those are other pages of
   *  *this* season, which the detail view unions, whereas these are separate
   *  titles that must stay separately openable. */
  seasons?: SeasonCard[]
}

export interface EpisodeDetail {
  number: number
  title: string
  filename: string
  providers: string[]
  embed_urls: Record<string, string>
  /** Every language this episode exists in site-wide, not just the fetched one.
   *  Absent or empty when the site cannot say. No embeds but a non-empty list
   *  means the episode exists only in another language. */
  langs?: string[]
  /** A folder season's file: its path inside `storage` ("/" separated). */
  path?: string
  storage?: string
  /** A web page's video: seconds, or its bytes when the length is unknown. */
  duration?: number
  size?: number
}

export interface SeasonDetail {
  season: number
  is_film: boolean
  available_langs: string[]
  /** Id of the content site that served this page. */
  source?: string
  /** The site's provider preference order, for ranking provider chips. */
  provider_order?: string[]
  episodes: EpisodeDetail[]
}

export type DownloadDestination = 'server' | 'device'

export interface AppSettings {
  output_root: string
  lang: string
  download_destination: DownloadDestination
  /** Whether a TMDB key is set — the key itself is never sent to the client. */
  tmdb_configured: boolean
  /** Use the resolved TMDB id as a title's identity when merging search
   *  results, instead of its name. Needs a key; off by default. */
  tmdb_group: boolean
  /** Show TMDB posters, ratings and years on result cards. Needs a key; on by
   *  default. Off falls back to the source's own posters. */
  tmdb_posters: boolean
  /** Write-only: sent when saving a new key, never returned. */
  tmdb_api_key?: string
  /** Content sites excluded from search. Opt-out, so a new site is on by
   *  default; disabling one never stops its saved titles from playing. */
  disabled_sites?: string[]
  /** Site to favour when several carry the same title: listed first, and it
   *  wins the card when listings from different sites are merged. */
  preferred_site?: string
  /** Start playing as soon as a title is opened. Off means opening a title only
   *  browses it, leaving whatever is already playing alone until you press play. */
  autoplay_on_open?: boolean
  /** Show one card per show in search results instead of one per season, with
   *  the season count on the card. On by default. */
  collapse_seasons?: boolean
  /** Download preference, most-wanted first; empty means the built-in order.
   *  Unranked entries stay available as fallback. */
  preferred_hosts?: string[]
  preferred_sites?: string[]
  /** Send a message when a watcher finds something. Off unless a channel is
   *  configured, so nothing is ever sent by default. */
  notifications_enabled?: boolean
  /** Whether the downloaded browser may delete files from disk. Off by default. */
  /** Video sites and hosts are reached through Cloudflare WARP. */
  sources_through_warp?: boolean
  allow_file_deletion?: boolean
  /** Offer frame rates above the source's, drawn by AI. On by default; off,
   *  the server neither fetches nor offers them. */
  frame_interpolation?: boolean
  /** Drawings held up to this many frames are drawn across as one by AI
   *  (anime); 0, off. */
  ai_max_hold?: number
  /** AI voices (docs/SPEC-ai-voices.md), each off by default: dubs, subtitles,
   *  the voices' balance with the background, new episodes prepared ahead. */
  ai_dubbing?: boolean
  ai_subtitles?: boolean
  ai_balance?: boolean
  ai_prepare_new?: boolean
  /** Its models wait in the server's memory, for a dub to start in seconds. */
  ai_voices_ready?: boolean
  /** What the models are told, by "voice-fr", "into-fr"…: how each dub speaks,
   *  and what is translated into. Sent back with the ones that change. */
  ai_prompts?: Record<string, string>
  /** What each is when nobody changed it, restored by "Reset". Read-only. */
  default_ai_prompts?: Record<string, string>
  /** Server started with SESTUDIO_LAB=1: unfinished pages under #/lab are reachable. */
  lab?: boolean
  /** CallMeBot number, international form without the leading '+'. Not secret. */
  callmebot_phone?: string
  /** Write-only: sent when saving, never returned. */
  callmebot_apikey?: string
  /** Whether a CallMeBot number and key are both stored. Read-only. */
  callmebot_configured?: boolean
  /** Write-only: the `auth-token` cookie of a signed-in Twitch session, for subscriber-only VODs. */
  twitch_auth_token?: string
  /** Whether a Twitch token is stored. Read-only. */
  twitch_configured?: boolean
  /** Path of a cookies.txt from a signed-in YouTube session, for the YouTube Music library. */
  ytmusic_cookies?: string
  /** Detect music genres with the offline Discogs model. */
  music_genre_model?: boolean
  /** How much theory the music views show: mood words, words with a tap for the key card, or key names. */
  music_theory_level?: 'plain' | 'tap' | 'theory'
  music_harmony_rule?: 'same' | 'close' | 'any'
  music_mood_words?: boolean
  music_autopilot_arc?: 'warmup' | 'slow-burn' | 'dubstep' | 'flat-out'
  /** Concurrent downloads a watcher may run, kept below the interactive pool. */
  watcher_max_concurrent?: number
  /** Default watcher check interval in seconds, per source; watchers at interval 0 follow it. */
  watcher_interval_twitch?: number
  watcher_interval_youtube?: number
  watcher_interval_other?: number
  /** Every host a download could use, for the ranking control. Read-only. */
  known_hosts?: string[]
  /** The shipped order, restored by "Reset". Read-only. */
  default_hosts?: string[]
  /** The shipped site order, restored by "Reset". Read-only. */
  default_sites?: string[]
  /** JS runtime yt-dlp uses for YouTube ("deno", "node"), "" for none. Read-only. */
  js_runtime?: string
}

export interface SiteInfo {
  id: string
  display_name: string
  /** The site's front page ("" when unknown). */
  url: string
  is_anime: boolean
  enabled: boolean
}

/** A pasted link to any site but YouTube and Twitch (docs/SPEC-open-links.md). */
export const WEB_SOURCE = 'web'

/** A link that opens a title's page on its own site, in the browser. */
export function siteLink(source: string, pageUrl: string): string {
  // The server only redirects to sites it knows. The page's address comes from
  // the app's own URL, so anything but a web address goes nowhere.
  if (source === WEB_SOURCE) return /^https?:\/\//i.test(pageUrl) ? pageUrl : ''
  return `${BASE}/sites/${encodeURIComponent(source)}/open?url=${encodeURIComponent(pageUrl)}`
}

/** The content sites this server knows about, for the source toggles. */
export async function getSites(): Promise<SiteInfo[]> {
  const res = await fetch(`${BASE}/sites`)
  if (!res.ok) return []
  return res.json()
}

export interface TmdbCast {
  id: number
  name: string
  character: string
  profile_url: string
}

export interface TmdbPersonRef {
  id: number
  name: string
}

export interface TmdbMeta {
  tmdb_id: number
  kind: string
  title: string
  overview: string
  year: number
  rating: number
  vote_count: number
  poster_url: string
  backdrop_url: string
  genres: string[]
  /** Animation in Japanese, Chinese, Korean or Thai. */
  anime: boolean
  cast: TmdbCast[]
  directors: TmdbPersonRef[]
  recommendations: TrendingCard[]
  trailer_key: string
}

export interface TrendingCard {
  tmdb_id: number
  kind: string
  title: string
  year: number
  /** Full release date, ISO `YYYY-MM-DD`; '' when TMDB has none. Only the day
   *  separates what is out from what is merely announced. */
  release_date?: string
  rating: number
  poster_url: string
  /** For the browse list's detail layout. Empty when TMDB has none in `fr-FR`. */
  overview: string
  /** Ids, not names — the client already holds the id→name list for its chips. */
  genre_ids: number[]
}

export type TmdbKind = 'movie' | 'tv'

export interface TmdbGenre {
  id: number
  name: string
}

export interface TmdbCredit extends TrendingCard {
  /** Character(s) played and/or crew job, e.g. "Cameo · Director". */
  role: string
}

export interface TmdbPerson {
  id: number
  name: string
  biography: string
  known_for_department: string
  profile_url: string
  birthday: string
  credits: TmdbCredit[]
}

export async function getGenres(kind: TmdbKind): Promise<TmdbGenre[]> {
  const res = await fetch(`${BASE}/tmdb/genres?kind=${kind}`)
  if (!res.ok) return []
  return res.json()
}

export interface PersonHit {
  id: number
  name: string
  known_for_department: string
  profile_url: string
  /** A few titles they are known for, to tell namesakes apart. */
  known_for: string[]
}

/** People matching a name. Empty when TMDB is disabled or has no match. */
// Answers kept for the session, so switching between Everything and People
// doesn't ask TMDB again. Failures aren't kept, so Retry really retries.
const peopleCache = new Map<string, PersonHit[]>()

/** People named like the query, or null when TMDB didn't answer. */
export async function searchPeople(q: string): Promise<PersonHit[] | null> {
  const cached = peopleCache.get(q)
  if (cached) return cached
  try {
    const res = await fetch(`${BASE}/tmdb/people?q=${encodeURIComponent(q)}`)
    if (!res.ok) return null
    const hits: PersonHit[] = await res.json()
    peopleCache.set(q, hits)
    return hits
  } catch {
    return null
  }
}

/** A person's profile and filmography, or null when unknown / TMDB disabled. */
/** The title a mistyped search most likely meant ("dnue" → Dune), or null.
 *  Asked only once a search has come back empty. */
export async function suggestTitle(q: string): Promise<TrendingCard | null> {
  try {
    const res = await fetch(`${BASE}/tmdb/suggest?q=${encodeURIComponent(q)}`)
    return res.ok ? await res.json() : null
  } catch {
    return null
  }
}

/** Films and series of that name, to say which one some files are. */
export async function searchTitles(q: string): Promise<TitleMeta[]> {
  const res = await fetch(`${BASE}/tmdb/titles?q=${encodeURIComponent(q)}`)
  if (res.ok) return res.json()
  throw new Error(res.status === 503 ? 'TMDB is not set up in Settings.' : 'TMDB did not answer. Try again in a moment.')
}

/** What the user says some files are: one of TMDB's titles, a title of their own,
 *  each its own title, or what their names say. */
export type TitleAnswer =
  | { said: 'tmdb'; kind: 'movie' | 'tv'; id: number; name: string }
  | { said: 'own'; kind: 'movie' | 'tv'; name: string }
  | { said: 'separate' | 'auto'; kind: 'movie' | 'tv' }

export async function sayTitle(items: { storage: string; path: string }[], answer: TitleAnswer): Promise<void> {
  const res = await fetch(`${BASE}/downloaded/title`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items, ...answer }),
  })
  if (!res.ok) {
    const detail = (await res.json().catch(() => null))?.detail
    throw new Error(typeof detail === 'string' ? detail : `It could not be kept (${res.status})`)
  }
}

export async function getPerson(id: number): Promise<TmdbPerson | null> {
  const res = await fetch(`${BASE}/tmdb/person/${id}`)
  if (!res.ok) return null
  return res.json()
}

/** Metadata for a title, or null when TMDB has no match / is disabled. */
export async function enrichTitle(
  title: string,
  year: number,
  isFilm: boolean,
): Promise<TmdbMeta | null> {
  const params = new URLSearchParams({
    title,
    year: String(year || 0),
    is_film: String(isFilm),
  })
  const res = await fetch(`${BASE}/tmdb/enrich?${params}`)
  if (!res.ok) return null  // 503 = no key configured; enrichment is optional
  return res.json()
}

/** The picture TMDB has of a season's episodes, by episode number. */
export async function fetchSeasonStills(tvId: number, season: number): Promise<Record<number, string>> {
  const res = await fetch(`${BASE}/tmdb/tv/${tvId}/season/${season}/stills`)
  if (!res.ok) throw new Error(`No episode pictures (${res.status})`)
  return res.json()
}

/** A browsable catalogue (a site's own, or TMDB's). */
export interface CatalogInfo {
  id: string
  label: string
  description: string
  /** The catalogue's own website ("" when it has none). */
  url: string
}

/** One filter a catalogue offers. Values travel as strings: a multi is
 *  comma-joined, a range is "lo,hi"; a range bound at its extreme is open. */
export interface FilterField {
  key: string
  label: string
  type: 'select' | 'multi' | 'range' | 'preset'
  /** A range's are its named values; `hint` is read beside the label. */
  options: { value: string; label: string; hint?: string }[]
  default: string
  min: number
  max: number
  step: number
  /** Other fields' options depend on this one: refetch the schema on change. */
  reload: boolean
  /** How many a multi can combine (0 = unlimited). */
  max_selected: number
  /** Shown as one-click chips where there is room (genres). */
  quick: boolean
  /** Always first, never counted as set: every option side by side, or in a menu. */
  lead: '' | 'switch' | 'menu'
  /** The options to show before the rest ([] = all). */
  common: string[]
  /** The multi this select says how to combine, "any" or "all": drawn with it. */
  modifies: string
  /** Each of its values has shelves of its own: setting it leaves them in view. */
  shelves: boolean
  /** One line under the choices. */
  hint: string
  /** preset: the values one tap sets, or removes, by field key. */
  sets: CatalogValues
}

/** Non-default filter values, by field key. */
export type CatalogValues = Record<string, string>

export interface CatalogCard {
  key: string
  title: string
  year: number
  poster_url: string
  rating: number
  overview: string
  /** A date to show over the poster (an announced release, a next airing). */
  badge: string
  genres: string[]
  /** A site's own title opens directly; a TMDB title is searched for. */
  open: { card?: SeasonCard; search?: { term: string; year: number; film: boolean } }
}

export interface Shelf {
  id: string
  title: string
  cards: CatalogCard[]
  /** The filters listing this shelf in full ("See all"). */
  values: CatalogValues
}

export interface CatalogPage {
  cards: CatalogCard[]
  page: number
  has_more: boolean
  /** What the catalogue left out of the request, or could not do. */
  note: string
  /** How many titles match and how that reads ("561 films"), where it can tell. */
  total?: number
  total_label?: string
}

/** The server's `detail` for a failed request, or its status. */
async function errorDetail(res: Response): Promise<string> {
  const body = await res.json().catch(() => null)
  return body?.detail ?? `HTTP ${res.status}`
}

export async function getCatalogs(): Promise<CatalogInfo[]> {
  const res = await fetch(`${BASE}/catalogs`)
  if (!res.ok) return []
  return res.json()
}

export async function getCatalogSchema(id: string, values: CatalogValues): Promise<FilterField[]> {
  const res = await fetch(`${BASE}/catalogs/${id}/schema?${new URLSearchParams(values)}`)
  if (!res.ok) throw new Error(await errorDetail(res))
  return res.json()
}

/** A catalogue's shelves. *landing* asks for all the ones its Discover page
 *  opens on, under these values; without it, for a row to show elsewhere. */
export async function getShelves(id: string, landing?: CatalogValues): Promise<Shelf[]> {
  const params = landing ? `?${new URLSearchParams({ ...landing, landing: '1' })}` : ''
  const res = await fetch(`${BASE}/catalogs/${id}/shelves${params}`)
  if (!res.ok) throw new Error(await errorDetail(res))
  return res.json()
}

export async function discoverCatalog(id: string, values: CatalogValues, page: number): Promise<CatalogPage> {
  const params = new URLSearchParams({ ...values, page: String(page) })
  const res = await fetch(`${BASE}/catalogs/${id}/discover?${params}`)
  if (!res.ok) throw new Error(await errorDetail(res))
  return res.json()
}

/** Which sources list a title, out of how many asked. */
export interface SourceCheck {
  found: { id: string; name: string }[]
  /** Didn't answer: they may have it. */
  silent: { id: string; name: string }[]
  /** Only take so many questions a minute: ask again in a while. Older servers
   *  don't say. */
  waiting?: { id: string; name: string }[]
  checked: number
}

export async function checkSources(title: string, year: number, film: boolean): Promise<SourceCheck> {
  const res = await fetch(`${BASE}/sources/check?${new URLSearchParams({ title, year: String(year), film: String(film) })}`)
  if (!res.ok) throw new Error(await errorDetail(res))
  return res.json()
}

/** What AI can make of a video ahead: a dub, subtitles, or its voices apart from the rest. */
export type PreparePart = 'fr' | 'en' | 'subs_fr' | 'subs_en' | 'apart'

export interface DownloadItem {
  embed_url: string
  provider: string
  episode_name: string
  series_name: string
  season: number
  lang: string
  all_providers: Record<string, string>
  /** Download to a temp dir for the browser to collect, not into the library. */
  to_device?: boolean
  /** Id of the content site that produced the embeds; absent means 'fstream'. */
  source?: string
  /** Recorded next to the finished file so the local library can show a poster
   *  and offer a way back to the title. Neither survives in the path. */
  poster_url?: string
  page_url?: string
  /** Keep only the sound, as a music track (YouTube). */
  audio_only?: boolean
  /** A private storage to save into; only sent while private mode is open. */
  storage?: string
  /** Make a new file of it: AI frames up to `fps`, scaled down to `height`, 0 for its own; slowed to `speed`. */
  improve?: { fps: number; height: number; speed?: number }
  /** Make its AI voices and subtitles ahead, once it is on the server. */
  prepare?: PreparePart[]
  /** The copy on disk to improve, as `DownloadedFile.path`. */
  original?: string
}

export interface DownloadJob {
  id: string
  episode_name: string
  status: 'queued' | 'downloading' | 'done' | 'failed' | 'skipped' | 'cancelled'
  progress: number
  speed: string
  eta: string
  error: string | null
  /** What the job is doing beyond the percentage. */
  phase?: string        // downloading | processing | retrying | waiting | improving | preparing | paused
  detail?: string       // human-readable note for the current phase
  total_size?: string   // e.g. "412.53MiB"
  fragment?: string     // HLS fragment counter, e.g. "42/318"
  provider?: string     // host currently being downloaded from
  /** What AI makes of it ahead, when that is what it is for. */
  prepare?: PreparePart[]
  /** Staged on the server for this browser to collect once done. */
  to_device?: boolean
  /** When it finished or failed, epoch seconds; null while it runs. */
  finished_at?: number | null
  /** What it is of, for showing it with its title and poster. */
  series?: string
  season?: number
  poster_url?: string
  lang?: string
  /** Its key in the downloaded listing, once it is there; null for one made for a device. */
  file?: string | null
}

/** URL serving a finished device-bound job's file as an attachment. */
export function jobFileUrl(jobId: string): string {
  return `${BASE}/downloads/${jobId}/file`
}

const BASE = '/api'

/** A sidecar subtitle track served alongside a stream, proxied like the media. */
export interface StreamSubtitle {
  proxy_url: string
  /** Language code as the host wrote it ("fre", "fr", "en") — not normalised. */
  lang: string
  label: string
  /** The host marked this track as the one to enable on load. */
  default: boolean
}

/** A video to play, by the URL that serves it untouched: the server says how to
 *  play it on a given screen (see `mediaPlan`). */
export interface StreamSource {
  url: string
  kind: 'hls' | 'mp4'
  provider: string
  /** Empty for hardsubbed releases, which is most of them. */
  subtitles?: StreamSubtitle[]
  /** Where to ask for them, when their host is too slow for the video to wait
   *  (see `subtitlesOf`). */
  subtitles_url?: string
  /** Already known to load (a stored file the server has just read), so it
   *  is played without the check every other source gets first. */
  ready?: boolean
  /** The languages its sound comes in, where known (a stored file's tracks). */
  audioLangs?: string[]
  /** A GIF: played over and over. */
  loop?: boolean
  /** A slowed copy: its position is not the video's (docs/SPEC-slow-motion.md). */
  slowed?: boolean
}

/** *url* with the cast token a private file's URLs carry (a Chromecast has no cookie); unchanged without one. */
export function withPt(url: string, pt: string): string {
  return pt ? `${url}${url.includes('?') ? '&' : '?'}pt=${encodeURIComponent(pt)}` : url
}

/** One way to play a video. */
export interface Playable {
  url: string
  kind: 'hls' | 'mp4' | 'ts' | 'audio'
  mime: string
}

/** How a video is played: as it is, re-encoded by the server, or re-encoded
 *  with frames drawn by AI. */
export type PlayMode = 'untouched' | 'reencoded' | 'ai'

/** What to play for what was asked. A re-encoded URL says neither quality nor
 *  rate: both go to `castLive` under the `live=` id the player adds. */
export interface MediaPlan extends Playable {
  mode: PlayMode
  /** Its length; null for a live stream. */
  duration?: number | null
  /** The rate it is re-encoded at, 0 for the source's own. */
  fps: number
  /** The rate of the AI frames saved in the file itself, 0 for none. */
  saved_fps?: number
  /** The token a private file's URLs carry on a receiver, else ''. */
  pt: string
  /** The same video as it is, to fall back on when the re-encoding fails;
   *  null when this screen cannot play it, or it is what is played. */
  untouched: Playable | null
}

const OLD_SERVER = 'The server in use is too old for this version of the app: update it.'

/** Ask the server how to play *url* on *screen*: the only place that decides
 *  (docs/SPEC-stream-fixes.md F10). *url* may be any the server gave for it. */
export async function mediaPlan(
  ask: {
    url: string
    screen: 'browser' | 'chromecast'
    /** A height; 0 for the source's own. */
    quality: number
    /** A browser choosing the quality by itself. */
    auto?: boolean
    /** Frames a second on screen, whatever the speed. */
    fps: number
    /** How fast the browser plays it. */
    speed?: number
    /** A stored file's audio track; the URL's own when left out. */
    audio?: number
    /** The AI voices, as `writeAsk` writes them; '' for none. */
    ai?: string
  },
  signal?: AbortSignal,
): Promise<MediaPlan> {
  const res = await fetch(`${BASE}/media/plan`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(ask),
    signal,
  })
  if (!res.ok) {
    const detail = (await res.json().catch(() => null))?.detail
    // The route itself is missing, rather than the video.
    if (res.status === 405 || (res.status === 404 && detail === 'Not Found')) throw new Error(OLD_SERVER)
    throw new Error(typeof detail === 'string' ? detail : `Could not play this video: ${res.status}`)
  }
  return res.json()
}

/**
 * Resolve an episode's providers to a playable proxy URL, falling back across
 * providers server-side. `preferKind` keeps looking for a provider of that kind
 * (e.g. 'mp4' for device downloads) before settling for another.
 */
export async function resolveStream(
  embedUrls: Record<string, string>,
  signal?: AbortSignal,
  preferKind?: StreamSource['kind'],
  source?: string,
): Promise<StreamSource> {
  const res = await fetch(`${BASE}/stream/resolve`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      embed_urls: embedUrls,
      prefer_kind: preferKind,
      source: source ?? 'fstream',
    }),
    signal,
  })
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    throw new Error(body?.detail ?? `Stream resolve failed: ${res.status}`)
  }
  const found: StreamSource = await res.json()
  if (!found.url) throw new Error(OLD_SERVER)
  return found
}

/** News of one stream in a race: it loads, what it turned out to be, or neither. */
export type RaceNews = { id: string } & (
  | { stream: StreamSource }
  | { lines: number; duration: number; safe: boolean }
  | { error: string }
)

/** Have the server try every one of *entrants* at once, telling each as it
 *  answers. Aborting ends whatever is still being tried. */
export async function raceStreams(
  entrants: { id: string; source: string; provider: string; embed_url: string }[],
  onNews: (news: RaceNews) => void,
  signal: AbortSignal,
): Promise<void> {
  const res = await fetch(`${BASE}/stream/race`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ entrants }),
    signal,
  })
  if (res.status === 404 || res.status === 405) throw new Error(OLD_SERVER)
  if (!res.ok || !res.body) throw new Error(`Could not try the sources: ${res.status}`)
  const reader = res.body.getReader()
  const text = new TextDecoder()
  let rest = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return
    const lines = (rest + text.decode(value, { stream: true })).split('\n')
    rest = lines.pop() ?? ''
    for (const line of lines) onNews(JSON.parse(line))
  }
}

export interface Renderer {
  name: string
  udn: string
}

/**
 * The direct HTTP port cast devices should fetch media on (bypasses any HTTPS front).
 *
 * null when the server runs HTTPS-only (`serve --no-http`) and there is no such
 * port — callers must then keep the media on the page's own origin.
 */
/** The plain-HTTP port cast media is fetched on (null: none), and this
 *  machine's LAN address now (null: unknown, or the server is bound to one). */
export async function getCastHttpPort(): Promise<{ port: number | null; lanHost: string | null }> {
  const res = await fetch(`${BASE}/cast/http-port`)
  if (!res.ok) throw new Error(`http-port fetch failed: ${res.status}`)
  const body = await res.json()
  return { port: body.http_port ?? null, lanHost: body.lan_host ?? null }
}

export interface ServerLan {
  /** What other devices reach the server by, and what is in the way; null
   *  until the server knows, or when it is bound to one address. */
  lan: {
    ip: string | null
    url: string | null
    problem: 'firewall' | 'unreachable' | 'offline' | null
    /** The network category the firewall blocks on: Private, Public or Domain. */
    network?: string | null
    http_port: number | null
    program: string
  } | null
  /** Whether this browser runs on the server's machine. */
  here: boolean
}

/** Where phones and TVs reach the server now (checked anew with *recheck*);
 *  null when it doesn't answer. */
export async function getServerLan(recheck = false): Promise<ServerLan | null> {
  try {
    const res = await fetch(`${BASE}/server/lan${recheck ? '?recheck=1' : ''}`, { cache: 'no-store' })
    return res.ok ? await res.json() : null
  } catch {
    return null
  }
}

/** Discover DLNA MediaRenderers on the LAN (a ~4s SSDP scan). */
export async function listRenderers(): Promise<Renderer[]> {
  const res = await fetch(`${BASE}/cast/dlna/renderers`)
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.detail ?? 'The server could not look for them.')
  return res.json()
}

/** Change the quality and frame rate of a cast in progress without restarting
 *  it. *id* is "dlna" for the TV, else a Chromecast load's `live=` id. True when
 *  the TV was restarted anyway (it was playing the file itself): seek it back. */
export async function castLive(id: string, quality: number, fps: number, ai?: string): Promise<boolean> {
  const res = await fetch(`${BASE}/cast/live`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, quality, fps, ai }),
  })
  if (!res.ok) throw new Error(`Could not change the cast: ${res.status}`)
  return Boolean((await res.json()).restarted)
}

/** Where the AI voices asked for a video are. All but the first three are
 *  absent when nothing is asked of them, or they cannot run. */
export interface VoicesState {
  /** Whether each may be asked for: switched on, on a server that can. */
  dub: boolean
  subtitles: boolean
  balance: boolean
  /** Their installation, while it is not done. */
  setup: VoicesSetup | null
  /** What a cast is being sent with, where that was the question. */
  asked?: string
  /** Seconds until they start; null while that is not known. */
  starts?: number | null
  /** The second of the video they are ready up to. */
  until?: number | null
  done?: boolean
  /** Fetch again what is buffered: it was sent without them. */
  swap?: boolean
  /** Paused, the piece it stopped in is ready too, and was sent without. */
  remade?: boolean
  /** Seconds of video made in a second. */
  speed?: number | null
  /** The language spoken. */
  language?: string | null
  error?: string | null
  /** Other programs hold the graphics card's memory, which slows them. */
  crowded?: boolean
  /** The models load, which takes a minute: nothing is made meanwhile. */
  loading?: boolean
  /** The graphics card cannot make them and AI frames at once. */
  clash?: boolean
  /** A live stream: played half a minute behind, for them to be made. */
  live?: boolean
  /** The player gave up on the stream that carries them (said by the player). */
  plain?: boolean
  /** The AI subtitles, when they changed since those *have* names. */
  lines_at?: string
  lines?: { a: number; b: number; text: string }[]
  /** To a page made of its lines: from when to when it was listened to. */
  read?: Span[]
  /** When people speak, from just before the position to half a minute after:
   *  whether the sound and the subtitle asked for are made, and whether the
   *  player was sent it without, with its *text* then, when only the voices were
   *  asked for. Missing from an older server. */
  speech?: Phrase[]
}

export interface Phrase { a: number; b: number; dub: boolean; sub: boolean; late: boolean; text?: string }

/** From when to when, in seconds. */
export type Span = [number, number]

/** What is said in an audio file: who speaks, and in what languages it is written. */
export interface Said { a: number; b: number; who: number; src?: string; fr?: string; en?: string }

/** What was heard so far in an audio file (docs/SPEC-media-listen.md §8). */
export interface Heard { duration: number; language: string | null; read: Span[]; lines: Said[] }

/** The same, reduced to its ribbon: a string of digits per voice, the first heard first. */
export interface RibbonFile { path: string; duration: number; language: string | null; read: Span[]; voices: string[] }

async function listenGet<T>(what: string, storage: string, path: string): Promise<T> {
  const res = await fetch(`${BASE}/voices/${what}?${new URLSearchParams({ storage, path })}`)
  if (!res.ok) throw new Error(`Could not read what is said (${res.status})`)
  return res.json()
}
export const heardIn = (storage: string, path: string) => listenGet<Heard>('lines', storage, path)
/** The audio files of a folder, with their ribbons. */
export const ribbonsOf = async (storage: string, path: string) =>
  (await listenGet<{ files: RibbonFile[] }>('ribbons', storage, path)).files
/** A line something was found in; *voice* is its place among those of its file, by who is heard first. */
export interface SaidHit extends Said { path: string; voice: number }
export interface FoundSaid { files: number; read: number; places: number; hits: SaidHit[] }
/** Where *q* is said in the audio files of a folder and of those below it. */
export async function findSaid(storage: string, path: string, q: string): Promise<FoundSaid> {
  const res = await fetch(`${BASE}/voices/search?${new URLSearchParams({ storage, path, q })}`)
  if (!res.ok) throw new Error(`Could not search what is said (${res.status})`)
  return res.json()
}
/** How loud a file is all along, 0 to 9; '' when it cannot be read. */
export const shapeOf = async (storage: string, path: string) =>
  (await listenGet<{ shape: string }>('shape', storage, path)).shape

/** The sound alone of the file known as *path*, with the voices *ask* wants: its own
 *  where they are not made yet, and all along with none asked. */
export const voicedUrl = (path: string, ask: string): string =>
  `${BASE}/downloaded/voiced.wav?${new URLSearchParams({ path, ask })}`

/** Say where a video plays and which AI voices it is to have; null when the
 *  server does not answer. */
export async function voicesState(ask: {
  url: string
  position: number
  ask: string
  playing: boolean
  have?: string
  /** The page is made of its lines: each with its voice and all its languages. */
  reading: true
}): Promise<(Omit<VoicesState, 'lines'> & { lines?: Said[] }) | null>
export async function voicesState(ask: {
  url: string
  position: number
  /** null for what a cast is being sent with. */
  ask: string | null
  /** That cast: 'dlna', or the id its URL carries. */
  live?: string
  playing: boolean
  captions?: { url: string; lang: string; label: string }[]
  have?: string
}): Promise<VoicesState | null>
export async function voicesState(ask: object): Promise<unknown> {
  try {
    const res = await fetch(`${BASE}/voices/state`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(ask),
    })
    return res.ok ? await res.json() : null
  } catch {
    return null
  }
}

/** A video that asks this is open: what makes it loads before it plays. */
export function wakeVoices(ask: string): void {
  void fetch(`${BASE}/voices/wake`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ask }),
  }).catch(() => {})
}

/** What a video can be played at. */
export interface MediaOptions {
  /** Heights, the source's own first; empty when unknown. */
  heights: number[]
  /** Those the source holds itself, sent as they are. Absent from older servers. */
  own_heights?: number[]
  /** Bits a second each of those needs at the source's rate. */
  bandwidths: number[]
  /** The source's own frame rate, 0 when unknown. */
  fps: number
  /** Frame rates on offer; those above `fps` are drawn by AI. */
  frame_rates: number[]
  /** The server is still fetching the AI runtime: ask again for its rates. */
  preparing?: boolean
  /** The server is measuring the video's length: ask again for the rest. */
  measuring?: boolean
  /** Per rate in `frame_rates`, per height: how many times faster than
   *  playback the GPU draws it; null at rates not drawn. */
  ai_speeds?: (number | null)[][]
  /** Whether AI frames can be drawn here, and if not why. */
  ai?: 'ready' | 'no_gpu' | 'disabled' | 'preparing'
  /** The rates AI could draw above the source's, offered or not. */
  drawable_rates?: number[]
  /** Per rate in `drawable_rates`, per height: times real time making a file goes
   *  at; null at a rate not drawn. Empty without a GPU. */
  file_speeds?: (number | null)[][]
  /** Seconds it plays, 0 when not known. */
  length?: number
  /** The rate of the AI frames saved in the file, 0 for none. */
  saved_fps?: number
}

const NO_OPTIONS: MediaOptions = { heights: [], bandwidths: [], fps: 0, frame_rates: [] }

/** The options for *url*; without it, for what was last sent to a DLNA TV.
 *  The rates are those this machine keeps up with at *quality*, 0 the source's,
 *  and, slowed to *speed*, those on screen. */
export async function mediaOptions(url: string | undefined, quality: number, speed = 1): Promise<MediaOptions> {
  const query = `?quality=${quality}${speed === 1 ? '' : `&speed=${speed}`}${url ? `&url=${encodeURIComponent(url)}` : ''}`
  try {
    const res = await fetch(`${BASE}/media/options${query}`)
    return res.ok ? await res.json() : NO_OPTIONS
  } catch {
    return NO_OPTIONS
  }
}

/** What the server's machine is doing, and how far ahead it has a video ready. */
/** A piece of the video drawn by AI: where it lies in seconds, whether the
 *  player was sent it, and for how long it has been drawing, null once done. */
export interface AiPiece { start: number; end: number; sent: boolean; drawing: number | null }

export interface MediaMetrics {
  /** CPU load, percent; null where the system will not say (Android). */
  cpu: number | null
  /** Memory in use and installed, bytes. */
  memory: { used: number; total: number }
  /** Load (percent) and memory (bytes) of an NVIDIA GPU; null for any other. */
  gpu: { load: number; used: number; total: number } | null
  /** Seconds ready past the position given, at the source's rate; null when
   *  it cannot be told. For a DLNA TV, what it has been sent past it. */
  ahead: number | null
  /** Of those, sent to the player: what a Chromecast holds, which it does not
   *  say itself. Null for a live stream or a DLNA TV; missing from an older
   *  server in front of this one. */
  sent?: number | null
  /** The same as `ahead`, drawn by AI. */
  ai_ahead: number | null
  /** Seconds of the player's buffer that were sent drawn by AI. */
  client_ai: number | null
  /** The pieces of the video drawn by AI or being drawn, from the one before
   *  the position on. Null for a live stream or a DLNA TV; missing from an
   *  older server in front of this one. */
  ai_pieces?: AiPiece[] | null
  /** How many times faster than playback its AI frames were last drawn; null
   *  when none were lately. */
  ai_speed: number | null
  /** Whether the server is making any of it now; null for a DLNA TV. */
  working: boolean | null
}

/** The metrics while *url* plays at *position*, the player holding *buffered*
 *  seconds past it; without *url*, the DLNA TV's. */
export async function mediaMetrics(
  url: string | undefined, position: number, buffered = 0,
): Promise<MediaMetrics | null> {
  const query = new URLSearchParams({ position: String(position), buffered: String(buffered) })
  if (url) query.set('url', url)
  try {
    const res = await fetch(`${BASE}/media/metrics?${query}`)
    return res.ok ? await res.json() : null
  } catch {
    return null
  }
}

/** Frame *n* (0 to 9) of the online video at *url*; 'wait' while it is being
 *  made or must wait, null when there is none. */
export async function mediaFrame(
  url: string, n: number, position: number, signal: AbortSignal,
): Promise<Blob | 'wait' | null> {
  const query = new URLSearchParams({ n: String(n), position: String(position), url })
  const res = await fetch(`${BASE}/media/frame?${query}`, { signal })
  if (res.status === 202) return 'wait'
  return res.status === 200 ? res.blob() : null
}

/** Whether the frames at *position* of *url* were sent drawn by AI: what a
 *  Chromecast shows, which it does not say itself. */
export async function mediaAiShown(url: string, position: number): Promise<boolean> {
  const query = new URLSearchParams({ url, position: String(position) })
  try {
    const res = await fetch(`${BASE}/media/ai-shown?${query}`)
    return res.ok ? Boolean((await res.json()).shown) : false
  } catch {
    return false
  }
}

/** Tell the server where *url* plays, so it draws AI frames from just past
 *  there. `swap` when the next ones are ready: fetch them again to show them;
 *  `ready`, seconds drawn past the segment playing, one after another;
 *  `shown`, the segment playing was sent drawn — AI frames on screen;
 *  `remade`, *paused* there or played slowed, that segment is ready too, and was
 *  sent without. */
export async function mediaPlayhead(
  url: string, position: number, paused: boolean, speed = 1,
): Promise<{ swap: boolean; ready: number; shown: boolean; remade?: boolean }> {
  const none = { swap: false, ready: 0, shown: false }
  try {
    const res = await fetch(`${BASE}/media/playhead`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, position, paused, speed }),
    })
    return res.ok ? await res.json() : none
  } catch {
    return none
  }
}

/** The audio and caption tracks of the stored file being cast, and those
 *  playing. */
export interface CastTracks {
  audio: { index: number; label: string }[]
  subtitles: { lang: string; label: string }[]
  audio_now: number
  /** The language of the captions burnt into a TV's picture; null for none. */
  lang_now: string | null
}

/** The tracks of what a Chromecast plays (*url*, its playlist) or, without
 *  it, of what was sent to the DLNA TV. Empty for a provider's stream. */
export async function castTracks(url?: string): Promise<CastTracks> {
  const query = url ? `?url=${encodeURIComponent(url)}` : ''
  const none = { audio: [], subtitles: [], audio_now: 0, lang_now: null }
  try {
    const res = await fetch(`${BASE}/cast/tracks${query}`)
    return res.ok ? await res.json() : none
  } catch {
    return none
  }
}

/** Change a cast's audio track, or the captions burnt into a TV's picture
 *  ("" for none), in place. True when the TV was restarted for it, to be put
 *  back where it was. */
export async function castSetTracks(
  id: string, change: { audio?: number; lang?: string },
): Promise<boolean> {
  const res = await fetch(`${BASE}/cast/tracks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, ...change }),
  })
  if (!res.ok) throw new Error(`Could not change the cast: ${res.status}`)
  return Boolean((await res.json()).restarted)
}

/** How a restart starts the server again: the uv command it was launched
 *  with, run again; uvx on the latest release; or the same Python. */
export type RestartWay = 'launcher' | 'uvx' | 'python'

/** How the server would restart, and the command it would run; null while it
 *  does not answer. */
export interface LogLine {
  seq: number
  level: string
  text: string
}

/** What the server logged since line `after`, and when it started (Unix
 *  seconds); null when it cannot be reached. */
export async function getServerLog(after: number): Promise<{ lines: LogLine[]; started: number } | null> {
  try {
    const res = await fetch(`${BASE}/server/log?after=${after}`, { cache: 'no-store' })
    return res.ok ? await res.json() : null
  } catch {
    return null
  }
}

export async function serverRestartWay(): Promise<{ restart: RestartWay; command: string } | null> {
  try {
    const res = await fetch(`${BASE}/server`, { cache: 'no-store' })
    return res.ok ? await res.json() : null
  } catch {
    return null
  }
}

/** Restart the server on newer code. It is gone for a few seconds after. */
/** Bytes the server's video cache holds (stream segments, audio-track copies). */
export async function getVideoCache(): Promise<number | null> {
  try {
    const res = await fetch(`${BASE}/server/cache`, { cache: 'no-store' })
    return res.ok ? (await res.json()).bytes : null
  } catch {
    return null
  }
}

export async function clearVideoCache(): Promise<void> {
  const res = await fetch(`${BASE}/server/cache`, { method: 'DELETE' })
  if (!res.ok) throw new Error(`Could not clear the cache: ${res.status}`)
}

export async function restartServer(): Promise<void> {
  const res = await fetch(`${BASE}/server/restart`, { method: 'POST' })
  if (!res.ok) throw new Error(`Could not restart: ${res.status}`)
}

/** Push a resolved proxy URL to a DLNA renderer and start playback. */
export async function dlnaPlay(
  rendererUdn: string,
  proxyUrl: string,
  title: string,
  kind: string,
  /** Burnt into the picture when this is a stored file with a track in it. */
  subtitleLang?: string | null,
  /** A lighter height for a stored file, re-encoded down to it; 0 for the best. */
  quality = 0,
  /** A frame rate, 0 for the source's own. */
  fps = 0,
  /** The AI voices, as `writeAsk` writes them; '' for none. */
  ai = '',
): Promise<void> {
  const res = await fetch(`${BASE}/cast/dlna/play`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      renderer_udn: rendererUdn, proxy_url: proxyUrl, title, kind, subtitle_lang: subtitleLang ?? null,
      quality,
      fps,
      ai,
    }),
  })
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    throw new Error(body?.detail ?? 'The server could not send it.')
  }
}

/**
 * URL that streams an already-resolved source to the browser as a file
 * download. The proxy URL carries the signed token; the server relays the
 * bytes with a Content-Disposition attachment header (MP4 only for now).
 */
export function deviceDownloadUrl(proxyUrl: string, filename: string): string {
  const token = new URLSearchParams(proxyUrl.split('?')[1] ?? '').get('token') ?? ''
  return `${BASE}/downloads/stream?${new URLSearchParams({ token, filename })}`
}

/** How one site fared for a search: a slow site is cut off as `timeout`, and
 *  one still being asked is `pending`. */
export interface SourceReport {
  id: string
  name: string
  status: 'pending' | 'ok' | 'empty' | 'failed' | 'timeout'
  count: number
  ms: number
}

export interface SearchResponse {
  cards: SeasonCard[]
  sources: SourceReport[]
}

async function searchAll(q: string, sites: string[] = []): Promise<SearchResponse> {
  const only = sites.length ? `&sites=${encodeURIComponent(sites.join(','))}` : ''
  const res = await fetch(`${BASE}/search?q=${encodeURIComponent(q)}${only}`)
  if (!res.ok) throw new Error(`Search failed: ${res.status}`)
  return res.json()
}

export async function searchSeasons(q: string): Promise<SeasonCard[]> {
  return (await searchAll(q)).cards
}

// Session-scoped, so returning to a search (browser back from a title) restores
// instantly, and the search bar and the source picker never scrape twice.
const searchCache = new Map<string, SearchResponse>()

/** A search already answered this session, if any. */
export function cachedSearch(q: string): SeasonCard[] | undefined {
  return searchCache.get(q)?.cards
}

/** Search every source, calling `onAnswer` with all there is so far each time
 *  one answers. Cards stay in the sources' order, whichever was quickest. */
async function streamSearch(q: string, onAnswer: (soFar: SearchResponse) => void): Promise<SearchResponse> {
  const res = await fetch(`${BASE}/search/stream?q=${encodeURIComponent(q)}`)
  if (!res.ok || !res.body) throw new Error(`Search failed: ${res.status}`)
  let sources: SourceReport[] = []
  const found = new Map<string, SeasonCard[]>()
  const soFar = () => ({ cards: sources.flatMap(s => found.get(s.id) ?? []), sources })

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
  let rest = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      const lines = (rest + value).split('\n')
      rest = lines.pop() ?? ''
      if (!lines.length) continue
      for (const line of lines) {
        const msg = JSON.parse(line) as { sources: { id: string; name: string }[] } | { cards: SeasonCard[]; source: SourceReport }
        if ('sources' in msg) {
          sources = msg.sources.map(s => ({ ...s, status: 'pending', count: 0, ms: 0 }))
        } else {
          found.set(msg.source.id, msg.cards)
          sources = sources.map(s => (s.id === msg.source.id ? msg.source : s))
        }
      }
      if (sources.length) onAnswer(soFar())
    }
  } catch (e) {
    // Cut off part-way: what already arrived is still worth showing.
    if (!found.size) throw e
  }
  sources = sources.map(s => (s.status === 'pending' ? { ...s, status: 'failed' } : s))
  if (sources.length && sources.every(s => s.status === 'failed' || s.status === 'timeout')) {
    throw new Error('Search failed: no source answered')
  }
  return soFar()
}

interface RunningSearch {
  soFar: SearchResponse
  listeners: Set<(cards: SeasonCard[]) => void>
  done: Promise<SearchResponse>
}

// Searches still being answered, shared by everything on screen that asks.
const running = new Map<string, RunningSearch>()

/** `onPartial` gets the cards so far each time a source answers. */
export async function searchSeasonsCached(q: string, onPartial?: (cards: SeasonCard[]) => void): Promise<SeasonCard[]> {
  const hit = searchCache.get(q)
  if (hit) return hit.cards
  let search = running.get(q)
  if (!search) {
    const listeners: RunningSearch['listeners'] = new Set()
    const done = streamSearch(q, soFar => {
      const s = running.get(q)
      if (s) s.soFar = soFar
      listeners.forEach(l => l(soFar.cards))
    })
      .then(answer => { searchCache.set(q, answer); return answer })
      .finally(() => running.delete(q))
    search = { soFar: { cards: [], sources: [] }, listeners, done }
    running.set(q, search)
  }
  if (onPartial) {
    search.listeners.add(onPartial)
    if (search.soFar.sources.length) onPartial(search.soFar.cards)
  }
  return (await search.done).cards
}

/** How each source fared for a search answered, or being answered, this session. */
export function cachedSearchSources(q: string): SourceReport[] {
  return (searchCache.get(q) ?? running.get(q)?.soFar)?.sources ?? []
}

/** Search `sites` again for `q` and fold their fresh answer into the cached
 *  one, replacing what they returned before. Sites that fail again stay failed. */
export async function retrySearchSources(q: string, sites: string[]): Promise<SearchResponse> {
  const before = searchCache.get(q) ?? { cards: [], sources: [] }
  let fresh: SearchResponse
  try {
    fresh = await searchAll(q, sites)
  } catch {
    return before
  }
  const redone = new Set(fresh.sources.map(s => s.id))
  const merged: SearchResponse = {
    cards: [...before.cards.filter(c => !c.source || !redone.has(c.source)), ...fresh.cards],
    sources: before.sources.map(s => fresh.sources.find(f => f.id === s.id) ?? s),
  }
  searchCache.set(q, merged)
  return merged
}

/** Site id for a title that lives only on disk — not a real content site. */
export const DOWNLOADED_SOURCE = 'downloaded'

/** URL that stands in for a title held only on disk, with no site page. */
export function downloadedPageUrl(series: string, season: number): string {
  return `downloaded:${series}|${season}`
}

/** Site id for a folder played as one season (docs/SPEC-browse-only.md). */
export const FOLDER_SOURCE = 'folder'

/** The order a folder plays in. Not by last watched: playing a video would move it. */
export interface FolderOrder { by: Exclude<SortBy, 'watched'>; flip: boolean }

/** URL that stands in for a folder of videos: `folder:<storage>|<path>`, or
 *  `folder:<storage>,-added|<path>` in an order picked in Media, `-` when flipped. */
export function folderPageUrl(storage: string, path: string, order?: FolderOrder): string {
  return `folder:${storage}${order ? `,${order.flip ? '-' : ''}${order.by}` : ''}|${path}`
}

/** Back to the storage id, the folder path and the order; the path may itself hold a `|`. */
export function parseFolderUrl(url: string): { storage: string; path: string; order?: FolderOrder } {
  const rest = url.replace(/^folder:/, '')
  const at = rest.indexOf('|')
  const [storage, sort] = (at < 0 ? rest : rest.slice(0, at)).split(',')
  const [, flip, by] = /^(-?)(name|added|size|length)$/.exec(sort ?? '') ?? []
  return {
    storage, path: at < 0 ? '' : rest.slice(at + 1),
    ...(by && { order: { by: by as FolderOrder['by'], flip: !!flip } }),
  }
}

/** The order something was played in, when it was played in its folder. */
export const orderPlayed = (e: { source?: string; page_url: string }): FolderOrder | undefined =>
  e.source === FOLDER_SOURCE ? parseFolderUrl(e.page_url).order : undefined

export async function getSeason(url: string, lang: string, source?: string): Promise<SeasonDetail> {
  // A folder is listed when it is played, never cached: files come and go.
  if (source === FOLDER_SOURCE) {
    const { storage, path } = parseFolderUrl(url)
    const res = await fetch(`${BASE}/downloaded/folder-season?${new URLSearchParams({ storage, path })}`)
    if (res.status === 404) throw new Error('There is no video in this folder.')
    if (res.status === 409) throw new Error('That storage is offline.')
    if (!res.ok) throw new Error('Could not open this folder.')
    // The payload says "downloaded" (same shape as a disk season); the watch view
    // must still know it is a folder, or it looks for a scanned title.
    return { ...(await res.json()), source: FOLDER_SOURCE }
  }
  // A title that exists only on disk has no page to fetch, so its season is
  // built from the files instead. Same payload shape, so every caller — the
  // watch view, the playlist, the language switcher — is unaware of it.
  if (source === DOWNLOADED_SOURCE) {
    const [series, season] = url.replace(/^downloaded:/, '').split('|')
    const local = new URLSearchParams({ series, season: season ?? '0' })
    const res = await fetch(`${BASE}/downloaded/season?${local}`)
    if (!res.ok) throw new Error('That title is no longer on disk.')
    return res.json()
  }
  const params = new URLSearchParams({ url, lang })
  if (source) params.set('source', source)
  const res = await fetch(`${BASE}/season?${params}`)
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    const detail = body?.detail ?? `HTTP ${res.status}`
    throw new Error(detail)
  }
  return res.json()
}

export async function getSettings(): Promise<AppSettings> {
  const res = await fetch(`${BASE}/settings`)
  if (!res.ok) throw new Error('Settings fetch failed')
  return res.json()
}

export async function putSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  const res = await fetch(`${BASE}/settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  })
  if (!res.ok) throw new Error('Settings save failed')
  return res.json()
}

/** Where the AI frame interpolation setup is, and what it found. */
export interface AiSetup {
  enabled: boolean
  /** "idle" before it ever ran; "starting", "runtime", "model" or "measure"
   *  while it runs; then "ready" or "failed". */
  step: string
  /** 0..1 where the step can tell (the model download), else null. */
  progress: number | null
  error: string | null
  /** The NVIDIA GPU's name; null without one (another GPU may still serve). */
  nvidia_gpu: string | null
  /** The ONNX Runtime loaded, e.g. "onnxruntime 1.22.0"; null before. */
  runtime: string | null
  /** Execution providers of the session, the one in use first. */
  providers: string[]
  /** Frames drawn a second at 1080p; null until measured. */
  speed: number | null
}

export async function getAiSetup(): Promise<AiSetup> {
  const res = await fetch(`${BASE}/settings/ai`)
  if (!res.ok) throw new Error('AI status fetch failed')
  return res.json()
}

/** Run the AI setup again, from scratch. */
export async function runAiSetup(): Promise<AiSetup> {
  const res = await fetch(`${BASE}/settings/ai/setup`, { method: 'POST' })
  if (!res.ok) throw new Error('AI setup failed to start')
  return res.json()
}

/** Where the AI voices' setup is, and whether the server can run them. */
export interface VoicesSetup {
  enabled: boolean
  /** "idle" before it ever ran; "runtime", "models" or "test" while it runs;
   *  then "ready" or "failed". */
  step: string
  /** 0..1 while the models download, else null. */
  progress: number | null
  error: string | null
  /** Why this server cannot run them, in words; null when it can. */
  refused: string | null
  gpu: string | null
  /** What it takes on the server's disk. */
  size_gb: number
  /** The graphics card has no room for all of it, so it is slower. */
  crowded: boolean
  /** What can be prepared ahead: switched on, and ready. */
  parts: PreparePart[]
}

export async function getVoicesSetup(): Promise<VoicesSetup> {
  const res = await fetch(`${BASE}/settings/voices`)
  if (!res.ok) throw new Error('AI voices status fetch failed')
  return res.json()
}

/** Install the AI voices again; the models already there are kept. */
export async function runVoicesSetup(): Promise<VoicesSetup> {
  const res = await fetch(`${BASE}/settings/voices/setup`, { method: 'POST' })
  if (!res.ok) throw new Error('AI voices setup failed to start')
  return res.json()
}

// --- Library (server-side watch state / collections / preferences, #24) ----- #

export interface LibrarySnapshot {
  watch: Record<string, WatchEntry>
  collections: { watchlist: Record<string, CollectionEntry>; favourites: Record<string, CollectionEntry> }
  player: PlayerPrefs | null
  playlist_collapsed: boolean
  /** Per-tab library layout, or null before anything was ever set (#26). */
  library_layout: unknown
  /** Whether Discover marks which sources have each title. */
  check_sources?: boolean
}

/** The whole library, for hydrating the client stores on load. */
export async function getLibrary(): Promise<LibrarySnapshot> {
  const res = await fetch(`${BASE}/library`)
  if (!res.ok) throw new Error('Library fetch failed')
  return res.json()
}

// Mutators are fire-and-forget from the store's perspective (callers .catch()).
// Keys can contain "|" and "/", so they're percent-encoded into the path.

export async function putWatchEntry(key: string, entry: WatchEntry): Promise<void> {
  await fetch(`${BASE}/library/watch/${encodeURIComponent(key)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(entry),
  })
}

/** Progress for a file on a private storage: the private store, never the shared history. */
export async function putPrivateWatch(key: string, entry: WatchEntry): Promise<void> {
  await fetch(`${BASE}/private/watch/${encodeURIComponent(key)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(entry),
  })
}

export async function deletePrivateWatch(key: string): Promise<void> {
  await fetch(`${BASE}/private/watch/${encodeURIComponent(key)}`, { method: 'DELETE' })
}

export async function putCollectionEntry(list: ListName, key: string, entry: CollectionEntry): Promise<void> {
  await fetch(`${BASE}/library/collections/${list}/${encodeURIComponent(key)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(entry),
  })
}

export async function deleteCollectionEntry(list: ListName, key: string): Promise<void> {
  await fetch(`${BASE}/library/collections/${list}/${encodeURIComponent(key)}`, { method: 'DELETE' })
}

/** Deletes and puts applied server-side in one transaction. Keys travel in the
 *  body, so unlike the single-entry mutators they need no percent-encoding. */
export interface LibraryBatch {
  watch_delete?: string[]
  watch_put?: { key: string; entry: WatchEntry }[]
  collections_delete?: { list: ListName; key: string }[]
  collections_put?: { list: ListName; key: string; entry: CollectionEntry }[]
}

/**
 * Apply many library mutations at once. Unlike the single-entry mutators this
 * reports failure, because callers apply optimistically and need to roll back.
 */
export async function batchLibrary(batch: LibraryBatch): Promise<void> {
  const res = await fetch(`${BASE}/library/batch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(batch),
  })
  if (!res.ok) throw new Error('Library batch failed')
}

export type PreferenceKey = 'player' | 'playlist_collapsed' | 'library_layout' | 'check_sources' | 'creators_topics' | 'creators_hidden'
  | `ai_voices:${string}` | `listen:${string}`

/** One preference, null when it was never set. */
export async function getPreference(key: PreferenceKey): Promise<unknown> {
  const res = await fetch(`${BASE}/library/preferences/${encodeURIComponent(key)}`)
  if (!res.ok) throw new Error('Preference fetch failed')
  return (await res.json()).value
}

export async function putPreference(key: PreferenceKey, value: unknown): Promise<void> {
  await fetch(`${BASE}/library/preferences/${encodeURIComponent(key)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ value }),
  })
}

export async function importLibrary(snapshot: LibrarySnapshot): Promise<{ imported: boolean }> {
  const res = await fetch(`${BASE}/library/import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(snapshot),
  })
  if (!res.ok) return { imported: false }
  return res.json()
}

export async function checkDownloads(items: DownloadItem[]): Promise<string[]> {
  const res = await fetch(`${BASE}/downloads/check`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(items),
  })
  if (!res.ok) throw new Error('Check request failed')
  return res.json()
}

// --- Local library (what has been downloaded) ------------------------------- #

export interface DownloadedFile {
  /** The id for playing, casting and deleting: the path inside the download
   *  folder, or `storage:path` for a file on another storage. */
  path: string
  /** Where it sits inside its storage (SPEC-storage), for the folder views. */
  rel?: string
  /** The storage it is on; `local` is the download folder. */
  storage?: string
  /** 0 for a film, or a file whose name carries no SxxEyy prefix. */
  number: number
  title: string
  /** '' for a file stored without a language folder. */
  lang: string
  size: number
  mtime: number
  /** For a version sestudio made: the rate its AI frames bring it to, and the
   *  height it was scaled down to. 0 for what it did not change. */
  ai_fps?: number
  height?: number
  /** The speed it was slowed to; absent or 1 for its own. */
  speed?: number
  /** The watch key it had before its folder was read as a show's (`watchState`). */
  was?: string
  /** For a show kept in parts, its folder: "Saga 05 - Thriller Bark". */
  part?: string
  /** When it was recorded from the TV, as "2025-12-08T16:37". */
  recorded?: string
  /** Which disc of a film cut in several. */
  disc?: number
  /** Seconds. A video's is absent until it has been read; 0 when it does not say. */
  duration?: number
  /** Set on a file with sound only (docs/SPEC-media-listen.md). */
  kind?: 'audio'
  /** Audio files only: its tags, and the stable track id of one Music lists. */
  id?: string
  artist?: string
  album?: string
  library?: string
  library_label?: string
  /** Set by tempo analysis when it has run. */
  bpm?: number
}

/** What a title on disk is, on TMDB (docs/SPEC-media.md §4). */
export interface TitleMeta {
  id: number
  kind: 'movie' | 'tv'
  title: string
  original: string
  year: number
  poster: string
  rating: number
  genres: string[]
}

export interface DownloadedTitle {
  key: string
  /** 'audio' for a folder of music; for videos 'show', 'film' or 'other'. */
  kind?: string
  /** Its name without what the release added to it. */
  name?: string
  /** What the titles of one show, or the copies of one film, share. */
  show?: string
  /** The year in its files' names; 0 for none. */
  year?: number
  /** What TMDB says it is; null when not identified, and always for a private one. */
  meta?: TitleMeta | null
  /** The user said what it is (see `sayTitle`). */
  fixed?: boolean
  /** Directory that named this title, relative to the download root, with the
   *  season and language folders stripped. '' for a file loose in the root. */
  folder: string
  /** The real name when the download was recorded, else the (lossy) folder name. */
  series: string
  season: number
  is_film: boolean
  poster_url: string
  /** The page this came from, when known — lets the title open its full listing. */
  page_url: string
  source: string
  langs: string[]
  /** The storages its files are on, `local` first. */
  storages?: string[]
  /** Every file of it is on a private storage (see `privateTitles.ts`). */
  private?: boolean
  files: DownloadedFile[]
  size: number
  mtime: number
}

/** A place files live (SPEC-storage): a folder on this machine, a share, a mount,
 *  or a music-only source. */
export interface StorageInfo {
  id: string
  kind: 'folder' | 'remote_sestudio' | 'ytmusic_account' | string
  label: string
  path?: string
  url?: string
  /** An FTP, SFTP or SMB server's address (SPEC-storage §9). */
  host?: string
  port?: number
  share?: string
  username?: string
  roles: ('video' | 'music')[]
  /** The one storage new downloads go to. */
  download: boolean
  /** `closed`: a share opened through a bridge, disconnected (its login kept). */
  state: 'online' | 'offline' | 'closed'
  /** When it went away (epoch seconds); null while it answers. */
  since?: number | null
  /** Room on its disk, bytes; null when it is not a folder or is away. */
  usage?: { total: number; free: number } | null
  /** Another sestudio that opens shares on its own network (SPEC-storage §10). */
  bridge?: boolean
  /** What a bridge said about the network it is on; null while it is away. */
  network?: BridgeNetwork | null
  /** A share opened through a bridge (SPEC-storage §10): which one, and how. */
  via?: string
  via_label?: string
  /** A Freebox in another home, through its own VPN (docs/SPEC-freebox-vpn.md). */
  vpn?: { model: string }
  /** While it is away: what is wrong (`VPN_TROUBLE`), or `starting` while that is being found out. */
  why?: string
  proto?: 'smb' | 'ftp' | 'sftp' | 'upnp'
  connected?: boolean
  /** Opens by itself when its bridge is back on `wifi` (B8). */
  auto?: boolean
  wifi?: string | null
  /** Kept in the encrypted store; only listed while private mode is open. */
  private?: boolean
  /** Never scanned or matched on TMDB; opened one folder at a time (docs/SPEC-browse-only.md). */
  browse_only?: boolean
}

export interface BridgeNetwork {
  name: string
  /** The Wi-Fi it is on; null when not on one, or when it may not say. */
  wifi: string | null
  /** The phone has not allowed reading the Wi-Fi name yet. */
  wifi_blocked?: boolean
  /** Its own network shares, by name: their films are listed under the bridge. Absent from older ones. */
  shares?: string[]
}

export async function getStorages(): Promise<StorageInfo[]> {
  const res = await fetch(`${BASE}/storages`)
  if (!res.ok) throw new Error(`Storages failed (${res.status})`)
  return res.json()
}

async function storageCall<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}/storages${path}`, {
    ...init,
    headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.detail ?? `Storage request failed (${res.status})`)
  return body as T
}

/** One place that holds files, found by looking around (SPEC-storage §10, B3–B5). */
export interface NearbyRow {
  name: string
  kind: 'smb' | 'ftp' | 'sftp' | 'media'
  host: string
  port: number | null
  /** A media server's description address (SPEC-storage §11, M5). */
  location?: string
  /** Set when a share was picked from what the check found, with the login that got in. */
  share?: string
  username?: string
  password?: string
}

/** What a found place lets in (SPEC-storage §10): tried with no login first. */
export interface NearbyAccess {
  /** `none`: anonymous or guest got in; `given`: the login typed; `needed`: neither. */
  login?: 'none' | 'given' | 'needed'
  user?: string
  /** `write` null: not asked (FTP, SFTP); nothing is written on a share to find out. */
  /** `login`: turned away as a guest (named users only, or it encrypts); `encrypted`: SMB3 encryption is on. */
  shares?: { name: string; read: boolean; write: boolean | null; login?: boolean; encrypted?: boolean }[]
  error?: string
}

export interface FreeboxDisk {
  name: string
  kind: string
  model: string
  total: number
  free: number
  ready: boolean
}

export interface FreeboxSharing {
  smb: boolean
  logon: boolean
  user: string
}

export interface NearbyScan {
  found: NearbyRow[]
  seconds: number
}

export interface NewStorage {
  kind: 'folder' | 'remote_sestudio' | 'ytmusic_account' | 'ftp' | 'sftp' | 'smb' | 'bridged' | 'upnp'
  /** A share opened through a bridge: the bridge, the share's protocol, opening by itself. */
  via?: string
  proto?: 'smb' | 'ftp' | 'sftp' | 'upnp'
  auto?: boolean
  roles: ('video' | 'music')[]
  label?: string
  path?: string
  url?: string
  token?: string
  download?: boolean
  bridge?: boolean
  /** An FTP, SFTP or SMB server (SPEC-storage §9); the password stays on the server. */
  host?: string
  port?: number | null
  share?: string
  username?: string
  domain?: string
  tls?: boolean
  password?: string
  /** The WireGuard file of a Freebox in another home. */
  vpn_conf?: string
  /** Opened folder by folder, never scanned. A private storage defaults to true when left out. */
  browse_only?: boolean
}

/** What a login gets on a Freebox in another home: its shares, or why there are none. */
export interface VpnFound {
  state: 'shares' | 'login' | 'silent' | 'sharing' | 'program'
  model: string
  address: string
  shares: { name: string; read: boolean; write: boolean }[]
}

/** What the add form says about a folder before it is added. */
export interface FolderCheck { path: string; name: string; folders: number; total: number; free: number }

export const storagesApi = {
  add: (body: NewStorage) => storageCall<StorageInfo>('', { method: 'POST', body: JSON.stringify(body) }),
  /** A video storage kept in the private store (docs/SPEC-private-mode.md). */
  addPrivate: (body: NewStorage) => fetch(`${BASE}/private/storages`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }).then(async r => {
    const out = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(out.detail ?? `Storage request failed (${r.status})`)
    return out as StorageInfo
  }),
  makePrivate: (id: string) => storageCall<StorageInfo>(`/${encodeURIComponent(id)}/private`, { method: 'POST' }),
  makePublic: (id: string) => storageCall<StorageInfo>(`/${encodeURIComponent(id)}/public`, { method: 'POST' }),
  edit: (id: string, patch: { label?: string; path?: string; roles?: StorageInfo['roles']; download?: true; bridge?: boolean; connected?: boolean; auto?: boolean; browse_only?: boolean; vpn_conf?: string; username?: string; password?: string }) =>
    storageCall<StorageInfo>(`/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  remove: (id: string) => storageCall<{ ok: boolean }>(`/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  check: (path: string) => storageCall<FolderCheck>(`/check?path=${encodeURIComponent(path)}`),
  /** What holds files on this server's network, or on a bridge's (SPEC-storage §10). */
  nearby: (from?: string): Promise<NearbyScan> => from
    ? storageCall<NearbyScan>(`/${encodeURIComponent(from)}/nearby`)
    : fetch(`${BASE}/nearby`).then(r => {
      if (!r.ok) throw new Error(`Looking around failed (${r.status})`)
      return r.json()
    }),
  /** A Freebox through Freebox OS (SPEC-storage §11, M4): pair, read its disks and sharing, turn sharing on. */
  freebox: <T,>(body: { via: string; op: string; host: string; track_id?: number; user?: string; password?: string }) =>
    storageCall<T>('/../nearby/freebox', { method: 'POST', body: JSON.stringify(body) }),
  /** Who gets into a found place, and what each of its shares allows. */
  probe: (from: string, body: { kind: string; host: string; port: number | null; username?: string; password?: string }) =>
    storageCall<NearbyAccess>(from ? `/${encodeURIComponent(from)}/nearby/probe` : '/../nearby/probe', { method: 'POST', body: JSON.stringify(body) }),
  /** Whether this server can open a Freebox in another home. */
  vpnAvailable: () => storageCall<{ available: boolean }>('/vpn'),
  /** Open the tunnel to a Freebox in another home and see what a login gets there. Saves nothing. */
  vpnLook: (body: { conf: string; address?: string; username?: string; password?: string }) =>
    storageCall<VpnFound>('/vpn/look', { method: 'POST', body: JSON.stringify(body) }),
  /** Connect to a server and list its folder, without adding it. */
  test: (body: NewStorage) => storageCall<{ folders: number }>('/test', { method: 'POST', body: JSON.stringify(body) }),
}

/** The storage answered 409: it is away, and a browse-only one has no kept listing to fall back on. */
export class BrowseOfflineError extends Error {
  constructor() { super('offline') }
}

/** One folder of a browse-only storage: its folders and its video files, in natural order. */
export async function browseFolder(
  id: string,
  path: string,
): Promise<{ folders: string[]; files: { name: string; size: number; mtime: number; path: string }[] }> {
  const res = await fetch(`${BASE}/storages/${encodeURIComponent(id)}/browse?path=${encodeURIComponent(path)}`)
  if (res.status === 409) throw new BrowseOfflineError()
  if (!res.ok) throw new Error(`Could not open the folder (${res.status})`)
  return res.json()
}

let lastListing: { text: string; titles: DownloadedTitle[] } = { text: '', titles: [] }

/** Everything on disk, grouped by title, newest first: as last listed, while
 *  `checking` says the disk is being read again. The same list as last time is
 *  the same array, so asking again re-renders nothing. */
export async function getDownloadedLibrary(): Promise<{ titles: DownloadedTitle[]; checking: boolean }> {
  const res = await fetch(`${BASE}/downloaded`)
  if (!res.ok) throw new Error(`Could not list the files (${res.status})`)
  const text = await res.text()
  if (text !== lastListing.text) lastListing = { text, titles: JSON.parse(text) }
  return { titles: lastListing.titles, checking: res.headers.get('X-Listing') === 'checking' }
}

/** Playable URL for a downloaded file. Serves inline, with range support.
 *
 * `audioIndex` asks for the copy the server builds around one audio track. No
 * browser can choose a track itself, so a track other than the first always
 * needs one; the first needs one only when its codec would not play (AC-3 in a
 * rip). Left out, the original file is served as it is. A copy that has to be
 * re-encoded takes minutes, and the file route waits for it.
 */
export function downloadedFileUrl(path: string, audioIndex?: number): string {
  const base = `${BASE}/downloaded/file?path=${encodeURIComponent(path)}`
  return audioIndex !== undefined ? `${base}&audio=${audioIndex}` : base
}

/** One audio or subtitle track inside a downloaded file. */
export interface DownloadedTrack {
  index: number
  codec: string
  lang: string
  label: string
  default: boolean
  /** False for a picture-based subtitle (PGS/VOBSUB), which cannot be shown as text. */
  text: boolean
  /** Subtitles only: where to load the WebVTT from. */
  url?: string
  /** Subtitles only: inside the container, rather than a `.vtt` beside it. */
  embedded?: boolean
}

export interface DownloadedTracks {
  audio: DownloadedTrack[]
  subtitles: DownloadedTrack[]
  /** A browser plays the file as it is, its first voice included. */
  playable?: boolean
  /** Its HLS playlist can be built. Absent from servers that predate it. */
  hls?: boolean
}

/** What is inside a downloaded file.
 *
 * Costs an ffmpeg probe on the server the first time, so it is asked for when an
 * episode is opened rather than while drawing a shelf. Failure is not worth
 * surfacing — it only means no track menus — so this resolves to empty lists.
 */
export async function downloadedTracks(path: string): Promise<DownloadedTracks> {
  const empty = { audio: [], subtitles: [] }
  try {
    const res = await fetch(`${BASE}/downloaded/tracks?path=${encodeURIComponent(path)}`)
    return res.ok ? await res.json() : empty
  } catch {
    return empty
  }
}

/** A still extracted from the file itself, for a title TMDB has no poster for.
 *  404s when ffmpeg is unavailable, so callers treat it as a best effort. */
/** How long the videos under a folder run, by path inside the storage. Those nobody
 *  read yet are being read: ask again until *total* are in. */
export async function folderLengths(storage: string, path: string): Promise<{ total: number; lengths: Record<string, number> }> {
  const res = await fetch(`${BASE}/downloaded/lengths?${new URLSearchParams({ storage, path })}`)
  if (!res.ok) throw new Error(`Lengths failed (${res.status})`)
  return res.json()
}

export function downloadedThumbUrl(path: string): string {
  // v: which frame it is, so a browser does not keep one made by an older rule.
  return `${BASE}/downloaded/thumb?v=2&path=${encodeURIComponent(path)}`
}

/** Ten 16:9 frames of a file, side by side in one picture; null when there are none.
 *  They are made when first asked for, so it asks again until they are there. */
export async function downloadedFrames(path: string, signal: AbortSignal): Promise<Blob | null> {
  // Up to four minutes: a screen of cards asks at once, and they are made two by two.
  for (let i = 0; i < 125 && !signal.aborted; i++) {
    const res = await fetch(`${BASE}/downloaded/frames?path=${encodeURIComponent(path)}`, { signal })
    if (res.status !== 202) return res.status === 200 ? res.blob() : null
    await new Promise(again => setTimeout(again, Math.min(2000, 400 + 200 * i)))
  }
  return null
}

/** Delete several files; one answer each, *error* null once it is gone. */
export async function deleteDownloadedFiles(items: { storage: string; path: string }[]): Promise<{ error: string | null }[]> {
  const res = await fetch(`${BASE}/downloaded/delete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items }),
  })
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.detail ?? `Delete failed (${res.status})`)
  return res.json()
}

export async function postDownloads(items: DownloadItem[]): Promise<DownloadJob[]> {
  const res = await fetch(`${BASE}/downloads`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(items),
  })
  if (!res.ok) throw new Error('Download request failed')
  return res.json()
}

export async function cancelJob(id: string): Promise<void> {
  const res = await fetch(`${BASE}/downloads/${id}`, { method: 'DELETE' })
  if (!res.ok) throw new Error(`Cancel failed: ${res.status}`)
}

/** Ask again for a job that failed or was cancelled; it takes the old one's place. */
export async function retryJob(id: string): Promise<void> {
  const res = await fetch(`${BASE}/downloads/${id}/retry`, { method: 'POST' })
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.detail ?? `Retry failed: ${res.status}`)
}

export async function clearHistory(): Promise<void> {
  const res = await fetch(`${BASE}/downloads`, { method: 'DELETE' })
  if (!res.ok) throw new Error(`Clear failed: ${res.status}`)
}

export async function getJobs(): Promise<DownloadJob[]> {
  const res = await fetch(`${BASE}/downloads`)
  if (!res.ok) throw new Error('Jobs fetch failed')
  return res.json()
}

// --- watchers & notifications ---------------------------------------------- //

export type WatcherKind =
  | 'series_episodes'
  | 'title_lang'
  | 'film_available'
  | 'saved_search'
  | 'tmdb_criteria'
  | 'channel'

export interface Watcher {
  id: number
  kind: WatcherKind
  label: string
  /** Kind-specific and stored verbatim; the server validates its shape. */
  config: Record<string, unknown>
  enabled: boolean
  auto_download: boolean
  interval_seconds: number
  created_at: number
  next_poll_at: number
  last_polled_at: number | null
  last_ok_at: number | null
  last_error: string | null
  consecutive_failures: number
  /** Null until the first successful check, which records a baseline silently. */
  baselined_at: number | null
}

export interface WatcherEvent {
  id: number
  /** Null once the watcher that produced it was deleted; the row still stands. */
  watcher_id: number | null
  watcher_kind: string
  event_type: 'new_item' | 'watcher_error' | 'watcher_disabled'
  item_key: string
  title: string
  subtitle: string
  poster_url: string
  /** Enough to open or download the item without another lookup. */
  data: {
    page_url?: string
    source?: string
    lang?: string
    season?: number
    number?: number
    is_film?: boolean
    series_name?: string
    episode_name?: string
    kind?: string
    error?: string
    /** A followed channel's finding: whose it is. */
    channel?: string
    channel_url?: string
  }
  created_at: number
  read_at: number | null
  job_id: string | null
  download_state: '' | 'queued' | 'skipped' | 'error'
}

export interface NotificationPage {
  events: WatcherEvent[]
  unread: number
}

/** One thing in the Activity feed: a stream's notices and recordings are one
 *  item, anything else is an item of its own (docs/SPEC-activity.md §1). */
export interface ActivityItem {
  /** Its newest event, which is where it sorts and what the next page starts before. */
  id: number
  /** Its oldest event: stays the same while the item grows. */
  key: number
  /** Newest first. */
  events: WatcherEvent[]
}

/** Everything, one category, or one watcher's items by its id. */
export type ActivityShow = 'all' | 'titles' | 'channels' | `${number}`

/** Unread items, over the whole timeline. */
export interface ActivityCounts {
  all: number
  titles: number
  channels: number
  watchers: Record<string, number>
}

export interface ActivityPage {
  items: ActivityItem[]
  counts: ActivityCounts
  more: boolean
}

export type ReadTarget = { ids: number[] } | { show: ActivityShow } | { all: true }

export interface WatcherPollResult {
  events: WatcherEvent[]
  error: string | null
  failures: number
  disabled: boolean
}

export async function getWatchers(): Promise<Watcher[]> {
  const res = await fetch(`${BASE}/watchers`)
  if (!res.ok) throw new Error(`Could not load watchers: ${res.status}`)
  return res.json()
}

export async function createWatcher(body: {
  kind: WatcherKind
  config: Record<string, unknown>
  label?: string
  auto_download?: boolean
  interval_seconds?: number
}): Promise<Watcher> {
  const res = await fetch(`${BASE}/watchers`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error(`Could not create watcher: ${res.status}`)
  return res.json()
}

export async function patchWatcher(
  id: number,
  patch: Partial<Pick<Watcher, 'label' | 'enabled' | 'auto_download' | 'interval_seconds'>> & {
    config?: Record<string, unknown>
  },
): Promise<Watcher> {
  const res = await fetch(`${BASE}/watchers/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  })
  if (!res.ok) throw new Error(`Could not update watcher: ${res.status}`)
  return res.json()
}

export async function deleteWatcher(id: number): Promise<void> {
  // keepalive: a removal still waiting on its Undo is sent as the page closes.
  const res = await fetch(`${BASE}/watchers/${id}`, { method: 'DELETE', keepalive: true })
  if (!res.ok) throw new Error(`Could not delete watcher: ${res.status}`)
}

/** Check one watcher now. A watcher's first check reports nothing by design. */
export async function pollWatcher(id: number): Promise<WatcherPollResult> {
  const res = await fetch(`${BASE}/watchers/${id}/poll`, { method: 'POST' })
  if (!res.ok) throw new Error(`Check failed: ${res.status}`)
  return res.json()
}

export async function getNotifications(
  limit: number,
): Promise<NotificationPage> {
  const res = await fetch(`${BASE}/notifications?limit=${limit}`)
  if (!res.ok) throw new Error(`Could not load notifications: ${res.status}`)
  return res.json()
}

/** One page of the Activity feed; *before* is the last item held. */
export async function getActivity(
  opts: { show: ActivityShow; unreadOnly: boolean; before?: number },
): Promise<ActivityPage> {
  const q = new URLSearchParams({ show: opts.show })
  if (opts.unreadOnly) q.set('unread_only', 'true')
  if (opts.before !== undefined) q.set('before', String(opts.before))
  const res = await fetch(`${BASE}/notifications/feed?${q}`)
  if (!res.ok) throw new Error(`Could not load activity: ${res.status}`)
  return res.json()
}

export async function markNotificationsRead(
  target: ReadTarget,
): Promise<{ marked: number; ids: number[]; unread: number; counts: ActivityCounts }> {
  const res = await fetch(`${BASE}/notifications/read`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(target),
  })
  if (!res.ok) throw new Error(`Could not mark read: ${res.status}`)
  return res.json()
}

/** Undo a mark-read: these events become unread again. */
export async function markNotificationsUnread(ids: number[]): Promise<{ unread: number; counts: ActivityCounts }> {
  const res = await fetch(`${BASE}/notifications/unread`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids }),
  })
  if (!res.ok) throw new Error(`Could not mark unread: ${res.status}`)
  return res.json()
}

/** A YouTube or Twitch video or live stream, as `/api/link` describes it. */
export interface VideoInfo {
  source: string
  page_url: string
  title: string
  channel: string
  channel_url: string
  thumbnail: string
  /** Seconds; 0 for a live stream or when unknown. */
  duration: number
  is_live: boolean
  /** Unix seconds of the upload or the stream start; 0 when unknown. */
  timestamp: number
  view_count: number
  /** A Twitch VOD a play found to be for subscribers only (/creators/latest). */
  restricted?: boolean
  /** The channel's avatar, when the list carries it (related videos). */
  channel_avatar?: string
  /** A page of several videos: how many are read, how many it lists, and
   *  whether they are sorted by length rather than in the site's order. */
  count?: number
  listed?: number
  longest_first?: boolean
}

export async function fetchLink(url: string): Promise<VideoInfo> {
  const res = await fetch(`${BASE}/link?url=${encodeURIComponent(url)}`)
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    throw new Error(body?.detail ?? 'Could not read that link')
  }
  return res.json()
}

/** The card that opens a video in the watch view. Named after the video, not
 *  its channel: watch state is keyed by title, season and episode, and every
 *  video of a channel is its own one-item title. A page of several videos is
 *  one season. */
export function videoSeasonCard(v: VideoInfo): SeasonCard {
  return {
    newsid: '',
    title: v.title,
    series_name: v.title,
    season_number: v.count ? 1 : 0,
    poster_url: v.thumbnail,
    page_url: v.page_url,
    is_film: !v.count,
    is_anime: false,
    source: v.source,
  }
}

/** Queue a video for download; yt-dlp picks and merges the best formats. */
export function downloadVideo(v: VideoInfo): Promise<DownloadJob[]> {
  return postDownloads([{
    embed_url: v.page_url,
    provider: v.source,
    // The server makes it path-safe, as it does every episode name.
    episode_name: `${v.title}.mp4`,
    series_name: v.channel || v.title,
    season: 0,
    lang: 'vo',
    all_providers: { [v.source]: v.page_url },
    source: v.source,
    poster_url: v.thumbnail,
    page_url: v.page_url,
  }])
}

/** Queue every video of a page of several. */
export async function downloadPage(v: VideoInfo): Promise<DownloadJob[]> {
  const { season, episodes } = await getSeason(v.page_url, 'vo', v.source)
  return postDownloads(episodes.map(e => ({
    embed_url: e.embed_urls[v.source],
    provider: v.source,
    episode_name: e.filename,
    series_name: v.title,
    season,
    lang: 'vo',
    all_providers: e.embed_urls,
    source: v.source,
    poster_url: v.thumbnail,
    page_url: v.page_url,
  })))
}

/** A YouTube or Twitch channel and its latest videos, as `/api/channel` lists them. */
export interface ChannelInfo {
  source: string
  name: string
  /** Its canonical address, the same whichever link it was opened from. */
  url: string
  avatar: string
  /** Its stream, when it is live now (Twitch). */
  live: VideoInfo | null
  videos: VideoInfo[]
  /** Its most viewed videos of all time (YouTube, on the Videos tab). */
  popular?: VideoInfo[]
  /** The tab these videos are from, and every tab the channel page offers. */
  tab: string
  tabs: { id: string; label: string }[]
}

export async function fetchChannel(url: string, tab = ''): Promise<ChannelInfo> {
  const res = await fetch(`${BASE}/channel?url=${encodeURIComponent(url)}&tab=${encodeURIComponent(tab)}`)
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    throw new Error(body?.detail ?? 'Could not load that channel')
  }
  return res.json()
}

/** A followed channel live now, for Home's strip. */
export interface LiveStream extends VideoInfo {
  avatar: string
  /** What it is streaming (Twitch's category), '' when unknown. */
  game: string
}

/** The followed channels live now; null when the check fails. */
export async function fetchLive(): Promise<LiveStream[] | null> {
  const res = await fetch(`${BASE}/live`).catch(() => null)
  return res?.ok ? res.json() : null
}

/** A followed series' next episode, airing within the week. */
export interface UpcomingEpisode {
  series: string
  tmdb_id: number
  season: number | null
  episode: number | null
  name: string | null
  /** YYYY-MM-DD. */
  air_date: string
  poster_url: string | null
  /** Median days its VF has lagged the original, null when too few to tell. */
  vf_delay_days: number | null
  /** The site page it was followed from, null when only TMDB knows it. */
  page_url: string | null
  source: string | null
  lang: string | null
}

/** [] when the check fails: what is upcoming is optional on Home. */
export async function getUpcoming(): Promise<UpcomingEpisode[]> {
  const res = await fetch(`${BASE}/home/upcoming`).catch(() => null)
  // A server older than the endpoint answers with the app's HTML.
  return res?.ok ? res.json().then(b => b.episodes ?? [], () => []) : []
}

/** A title like one recently watched, from TMDB; opened as a search. */
export interface ForYouItem {
  title: string
  year: number | null
  tmdb_id: number
  kind: 'tv' | 'movie'
  poster_url: string | null
  rating: number | null
}

export interface ForYouGroup {
  because: { title: string; tmdb_id: number; kind: 'tv' | 'movie' }
  items: ForYouItem[]
}

/** [] when the check fails: recommendations are optional on Home. */
export async function getForYou(): Promise<ForYouGroup[]> {
  const res = await fetch(`${BASE}/home/foryou`).catch(() => null)
  // A server older than the endpoint answers with the app's HTML.
  return res?.ok ? res.json().then(b => b.groups ?? [], () => []) : []
}

/** One thing wrong, worst first in `Health.issues`. */
export interface HealthIssue {
  kind: 'disk' | 'site' | 'watcher'
  /** The site or watcher id; null for the disk. */
  id: string | null
  message: string
  retry: 'site' | 'watcher' | null
}

export interface Health {
  ok: boolean
  checked_at: string
  sites: { id: string; label: string; up: boolean; checked_at: string; error: string | null }[]
  watchers: {
    count: number
    last_run_at: string | null
    failing: { id: number; label: string; error: string; since: string | null }[]
  }
  disk: { path: string; free_bytes: number | null; total_bytes: number | null; low: boolean; error?: string }
  issues: HealthIssue[]
}

/** null when the check fails. */
export async function getHealth(): Promise<Health | null> {
  const res = await fetch(`${BASE}/health`).catch(() => null)
  return res?.ok ? res.json().catch(() => null) : null
}

/** Probe one site again, past the cache. */
export async function retryHealthSite(id: string): Promise<void> {
  const res = await fetch(`${BASE}/health/sites/${encodeURIComponent(id)}/retry`, { method: 'POST' })
  if (!res.ok) throw new Error(`Retry failed: ${res.status}`)
}

export interface ImportResult {
  added: number
  /** Already followed. */
  skipped: number
  /** Twitch names no channel answers to. */
  unknown: string[]
}

/** Follow every channel of a Takeout subscriptions.csv and/or Twitch names. */
export async function importFollows(body: { youtube_csv?: string; twitch?: string }): Promise<ImportResult> {
  const res = await fetch(`${BASE}/follows/import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    const detail = await res.json().catch(() => null)
    throw new Error(detail?.detail ?? 'Import failed')
  }
  return res.json()
}

/** YouTube videos for a query, for search's Videos kind. */
export async function searchVideos(q: string): Promise<VideoInfo[]> {
  const res = await fetch(`${BASE}/videos/search?q=${encodeURIComponent(q)}`)
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    throw new Error(body?.detail ?? 'YouTube search failed')
  }
  return res.json()
}

/** The newest videos across every followed channel, newest first. */
export async function fetchCreatorsLatest(): Promise<VideoInfo[]> {
  const res = await fetch(`${BASE}/creators/latest`)
  if (!res.ok) throw new Error('Could not load the latest videos')
  return res.json()
}

/** YouTube's own related videos for one of its videos; [] for Twitch. */
export async function fetchRelated(url: string): Promise<VideoInfo[]> {
  const res = await fetch(`${BASE}/videos/related?url=${encodeURIComponent(url)}`)
  if (!res.ok) throw new Error('Could not load related videos')
  return res.json()
}

/** Videos related to the given recently watched ones, from channels not followed yet. */
export async function fetchForYou(urls: string[]): Promise<VideoInfo[]> {
  if (!urls.length) return []
  const res = await fetch(`${BASE}/creators/for-you?${urls.map(u => `u=${encodeURIComponent(u)}`).join('&')}`)
  if (!res.ok) throw new Error('Could not load recommendations')
  return res.json()
}

// The rows of Discover, a channel and a video (docs/SPEC-youtube-explore.md).

/** A channel's videos about one game. Each names its own, which may be narrower
 *  ("Minecraft Hardcore" under "Minecraft"). Newest first. */
export interface GameGroup {
  name: string
  videos: (VideoInfo & { game: string })[]
}

export interface ChannelPlaylist {
  title: string
  url: string
  thumbnail: string
  count: number
}

/** A subject to follow, as a tile. */
export interface Topic {
  name: string
  thumbnail: string
}

async function exploreList<T>(path: string, params: Record<string, string | string[]> = {}): Promise<T[]> {
  const q = new URLSearchParams(Object.entries(params).flatMap(([k, v]) => [v].flat().map(one => [k, one])))
  const res = await fetch(`${BASE}${path}?${q}`)
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    throw new Error(body?.detail ?? 'Could not load these videos')
  }
  return res.json()
}

export const fetchGames = (url: string) => exploreList<GameGroup>('/channel/games', { url })
export const fetchPlaylists = (url: string) => exploreList<ChannelPlaylist>('/channel/playlists', { url })
/** A playlist's videos, in its order. */
export const fetchPlaylist = (url: string) => exploreList<VideoInfo>('/playlist', { url })
/** Videos from the channels like this one, without those already followed. */
export const fetchSimilar = (url: string) => exploreList<VideoInfo>('/channel/similar', { url })
/** Videos from the channels at least two followed ones lead to. */
export const fetchLikeYours = () => exploreList<VideoInfo>('/creators/similar')
/** The followed channels' most viewed videos, taking turns. */
export const fetchClassics = () => exploreList<VideoInfo>('/creators/classics')
/** A subject's videos, from everyone or from the followed channels only. */
export const fetchTopic = (q: string, whose: 'all' | 'mine') => exploreList<VideoInfo>('/topics/videos', { q, whose })
/** Subjects suggested by what was watched lately. */
export const fetchTopicIdeas = (watched: { page_url: string; title: string }[]) =>
  exploreList<Topic>('/topics/ideas', { u: watched.map(w => w.page_url), t: watched.map(w => w.title) })

const warmed = new Set<string>()

/** Have the server look a video up before it is opened, so opening it starts
 *  at once. Once per video; callers wait for the pointer to rest on its tile,
 *  as each lookup counts toward YouTube's per-IP rate limit. */
export function warmVideo(url: string): void {
  if (warmed.has(url)) return
  warmed.add(url)
  fetch(`${BASE}/link?url=${encodeURIComponent(url)}`).catch(() => warmed.delete(url))
}

/** A Twitch channel found by name, for search's Videos kind. */
export interface ChannelHit {
  source: string
  name: string
  url: string
  avatar: string
  followers: number
  live: boolean
  /** What it streams now, '' when off air. */
  game: string
}

/** Channels matching a query on one site; throws with the server's reason
 *  (YouTube's rate limit among them) when the search fails. */
export async function searchChannels(q: string, source: 'twitch' | 'youtube' = 'twitch'): Promise<ChannelHit[]> {
  const res = await fetch(`${BASE}/channels/search?q=${encodeURIComponent(q)}&source=${source}`)
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    throw new Error(body?.detail ?? `${source === 'youtube' ? 'YouTube' : 'Twitch'} search failed`)
  }
  return res.json()
}

// --- other sestudio servers (docs/SPEC-remote-servers.md) --------------------

export interface ServerRow {
  id: string
  name: string
  url: string
  in_use: boolean
  /** null before its first check. */
  reachable: boolean | null
  version: string
  rtt_ms: number | null
  /** Unix seconds, kept across restarts. */
  last_seen: number | null
  /** SHA-256 hex of the certificate it presented, '' over http. */
  fingerprint: string
  /** Pinned and matching (always true over http). */
  trusted: boolean
  /** The address turned out to be this machine's own: it cannot be used. */
  self: boolean
  error: string
  /** The storage id this machine has there as its bridge, once allowed (SPEC-storage §10, B1″). */
  bridge: string | null
}

export interface ServersList {
  active: string | null
  servers: ServerRow[]
  /** What another sestudio needs to add this one. */
  self: { addresses: string[]; fingerprint: string; version: string }
}

export async function getServers(check = false): Promise<ServersList> {
  const res = await fetch(`${BASE}/servers${check ? '?check=true' : ''}`, { cache: 'no-store' })
  if (!res.ok) throw new Error(await errorDetail(res))
  return res.json()
}

export async function addServer(name: string, url: string): Promise<ServerRow> {
  const res = await fetch(`${BASE}/servers`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, url }),
  })
  if (!res.ok) throw new Error(await errorDetail(res))
  return res.json()
}

export async function removeServer(id: string): Promise<void> {
  const res = await fetch(`${BASE}/servers/${id}`, { method: 'DELETE' })
  if (!res.ok) throw new Error(await errorDetail(res))
}

export async function checkServer(id: string): Promise<ServerRow> {
  const res = await fetch(`${BASE}/servers/${id}/check`, { method: 'POST' })
  if (!res.ok) throw new Error(await errorDetail(res))
  return res.json()
}

export async function trustServer(id: string): Promise<ServerRow> {
  const res = await fetch(`${BASE}/servers/${id}/trust`, { method: 'POST' })
  if (!res.ok) throw new Error(await errorDetail(res))
  return res.json()
}

/** Let a server reach this machine as its bridge, or stop it (SPEC-storage §10, B1″, B2′). */
export async function setServerBridge(id: string, on: boolean): Promise<ServerRow> {
  const res = await fetch(`${BASE}/servers/${id}/bridge`, { method: on ? 'POST' : 'DELETE' })
  if (!res.ok) throw new Error(await errorDetail(res))
  return res.json()
}

/** Switch to a server, or back to this machine with null. */
export async function setActiveServer(id: string | null): Promise<void> {
  const res = await fetch(`${BASE}/servers/active`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id }),
  })
  if (!res.ok) throw new Error(await errorDetail(res))
}

/** A copy or move between storages, run by the server (SPEC-storage §9, X2). */
export interface TransferItem {
  /** The listing's key for the file it came from. */
  source: string
  /** Where it lands inside the destination. */
  dest: string
  size: number
  status: 'waiting' | 'done' | 'skipped' | 'failed'
  error: string
}

export interface TransferJob {
  id: string
  mode: 'copy' | 'move'
  to: string
  to_label: string
  label: string
  on_conflict: OnConflict
  items: TransferItem[]
  total_bytes: number
  done_bytes: number
  status: 'queued' | 'running' | 'paused' | 'done' | 'failed' | 'cancelled'
  started: number
  finished: number
  created: number
  counts: { done: number; skipped: number; failed: number }
  bytes_per_second: number
  /** Paused by itself: what it waits for (a bridge back on its Wi-Fi, SPEC-storage §10). */
  waiting?: string
}

export type OnConflict = 'skip' | 'replace' | 'keep_both'

export interface NewTransfer {
  files: string[]
  to: string
  mode: 'copy' | 'move'
  on_conflict: OnConflict
  /** Where each file lands, in the order of `files`; left out, each keeps its path. */
  dests?: string[]
  label?: string
}

async function transferCall<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${url}`, {
    ...init,
    headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
  })
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    throw new Error(body?.detail ?? `Failed (${res.status})`)
  }
  return res.json()
}

export const transfersApi = {
  list: () => transferCall<TransferJob[]>('/transfers'),
  start: (body: NewTransfer) => transferCall<TransferJob>('/transfers', { method: 'POST', body: JSON.stringify(body) }),
  control: (id: string, action: 'pause' | 'resume' | 'cancel' | 'clear') =>
    transferCall<TransferJob>(`/transfers/${encodeURIComponent(id)}/${action}`, { method: 'POST' }),
  /** The folders inside `path` on a storage, for choosing where files go. */
  folders: (storage: string, path: string) =>
    transferCall<{ folders: string[] }>(`/storages/${encodeURIComponent(storage)}/folders?path=${encodeURIComponent(path)}`),
}
