import { describe, expect, it } from 'vitest'
import type { DownloadedTitle, StorageInfo } from './api'
import { ALL_STORAGES, awayBecause, canChangeFolder, canHold, effectiveChoice, onStorage, placeOf, storageIcon, titleCounts, whereOf } from './storageChoice'

const st = (id: string, extra: Partial<StorageInfo> = {}): StorageInfo => ({
  id, kind: 'folder', label: id, path: `/${id}`, roles: ['video'], download: false, state: 'online', ...extra,
})

const file = (storage: string, lang = 'vf', size = 10) => ({
  path: storage === 'local' ? 'a.mkv' : `${storage}:a.mkv`, rel: 'a.mkv', storage,
  number: 1, title: 'A', lang, size, mtime: size,
})

const title = (files: ReturnType<typeof file>[]): DownloadedTitle => ({
  key: 'A|S1', folder: 'A', series: 'A', season: 1, is_film: false, poster_url: '', page_url: '',
  source: '', langs: ['vf', 'vo'], storages: [...new Set(files.map(f => f.storage))], files,
  size: files.reduce((n, f) => n + f.size, 0), mtime: 99,
})

describe('effectiveChoice', () => {
  const list = [st('local'), st('nas', { download: true }), st('music', { roles: ['music'] })]
  it('starts on the download target', () => expect(effectiveChoice(list, null)).toBe('nas'))
  it('keeps a valid pick and all', () => {
    expect(effectiveChoice(list, 'local')).toBe('local')
    expect(effectiveChoice(list, ALL_STORAGES)).toBe(ALL_STORAGES)
  })
  it('holds the pick, or this machine, until the list is read', () => {
    expect(effectiveChoice([], null)).toBe('local')
    expect(effectiveChoice([], 'nas')).toBe('nas')
  })
  it('drops a pick that is gone or holds no video', () => {
    expect(effectiveChoice(list, 'removed')).toBe('nas')
    expect(effectiveChoice(list, 'music')).toBe('nas')
  })
})

describe('onStorage', () => {
  const both = title([file('local', 'vf', 10), file('nas', 'vo', 30)])
  it('keeps only that storage’s files, with sums to match', () => {
    const [t] = onStorage([both], 'nas')
    expect(t.files.map(f => f.storage)).toEqual(['nas'])
    expect([t.size, t.mtime, t.langs, t.storages]).toEqual([30, 30, ['vo'], ['nas']])
  })
  it('drops titles with nothing there, and all keeps everything', () => {
    expect(onStorage([title([file('local')])], 'nas')).toEqual([])
    expect(onStorage([both], ALL_STORAGES)).toEqual([both])
  })
  it('counts titles per storage', () => {
    expect(Object.fromEntries(titleCounts([both, title([file('local')])]))).toEqual({ local: 2, nas: 1 })
  })
})

it('tells a share by its path', () => {
  expect(storageIcon({ id: 'local', path: 'R:\\x' })).toBe('pc')
  expect(storageIcon({ id: 'f1', path: '\\\\nas\\films' })).toBe('share')
  expect(storageIcon({ id: 'f2', path: 'M:\\' })).toBe('folder')
})

it('puts each storage at the top of the folders when every one is shown', async () => {
  const { buildFolders, folderAt } = await import('./downloadedFolders')
  const t = title([
    { ...file('local'), rel: 'Show/a.mkv', path: 'Show/a.mkv' },
    { ...file('nas'), rel: 'Show/a.mkv', path: 'nas:Show/a.mkv' },
  ])
  const flat = buildFolders([t])
  expect([...flat.folders.keys()]).toEqual(['Show'])
  expect(flat.folders.get('Show')!.files).toHaveLength(2)
  const rooted = buildFolders([t], '', id => (id === 'nas' ? 'NAS films' : 'This PC'))
  expect([...rooted.folders.values()].map(n => [n.storage, n.name, n.count])).toEqual([
    ['local', 'This PC', 1], ['nas', 'NAS films', 1],
  ])
  expect(folderAt(rooted, ['nas', 'Show'])!.files[0].file.path).toBe('nas:Show/a.mkv')
})

it('says when a storage went away, with the day once it is not today', async () => {
  const { sinceLabel } = await import('./storageChoice')
  const now = new Date(2026, 10, 21, 22, 0)
  expect(sinceLabel(null, now)).toBe('')
  expect(sinceLabel(new Date(2026, 10, 21, 21, 4).getTime() / 1000, now)).toMatch(/(21|09).04/)
  expect(sinceLabel(new Date(2026, 10, 12, 21, 4).getTime() / 1000, now)).toMatch(/12.*(21|09).04/)
})

it('treats servers as video storages and shows where they are', async () => {
  const { videoStorages, whereOf, storageIcon } = await import('./storageChoice')
  const ftp = st('n1', { kind: 'sftp', path: '/films' })
  expect(videoStorages([ftp]).map(s => s.id)).toEqual(['n1'])
  expect(whereOf({ ...ftp, host: 'nas.local' })).toBe('sftp://nas.local/films')
  expect(whereOf({ kind: 'smb', host: 'nas', share: 'films', path: '/' })).toBe('smb://nas/films')
  expect(storageIcon(ftp)).toBe('share')
})

it('a typed address becomes something to open', async () => {
  const { parseAddress } = await import('./storageChoice')
  expect(parseAddress('smb://192.168.1.254/Disque dur')).toMatchObject({ kind: 'smb', host: '192.168.1.254', port: null })
  expect(parseAddress('ftp://seedbox:2121')).toMatchObject({ kind: 'ftp', host: 'seedbox', port: 2121 })
  expect(parseAddress('\\\\nas\\films')).toMatchObject({ kind: 'smb', host: 'nas' })
  expect(parseAddress('192.168.1.31')).toMatchObject({ kind: 'smb', host: '192.168.1.31' })
  expect(parseAddress('  ')).toBeNull()
  expect(parseAddress('not an address!')).toBeNull()
})

describe('storage sides and places', () => {
  it('keeps a media server off the music side and an account off the video side', () => {
    expect(canHold(st('f'), 'video')).toBe(true)
    expect(canHold(st('f'), 'music')).toBe(true)
    expect(canHold(st('u', { kind: 'upnp' }), 'music')).toBe(false)
    expect(canHold(st('y', { kind: 'ytmusic_account' }), 'video')).toBe(false)
  })
  it('sorts storages by where they live', () => {
    expect(placeOf(st('f'))).toBe('here')
    expect(placeOf(st('n', { kind: 'smb' }))).toBe('network')
    expect(placeOf(st('u', { kind: 'upnp' }))).toBe('network')
    expect(placeOf(st('r', { kind: 'remote_sestudio' }))).toBe('devices')
    expect(placeOf(st('y', { kind: 'ytmusic_account' }))).toBe('accounts')
  })
})

describe('network shares', () => {
  it('names the shares a bridge has of its own', () => {
    const phone = { ...st('p', { kind: 'remote_sestudio', path: undefined, network: { name: 'Pixel', wifi: null, shares: ['Freebox', 'NAS'] } }), url: 'http://p' }
    expect(whereOf(phone)).toBe('with Freebox, NAS')
    expect(whereOf({ ...phone, network: { name: 'Pixel', wifi: null } })).toBe('http://p')
  })
  it('offers another folder of a share, not of a media server or a disk', () => {
    expect(canChangeFolder({ kind: 'smb' })).toBe(true)
    expect(canChangeFolder({ kind: 'bridged', proto: 'smb' })).toBe(true)
    expect(canChangeFolder({ kind: 'bridged', proto: 'upnp' })).toBe(false)
    expect(canChangeFolder({ kind: 'folder' })).toBe(false)
  })
})

describe('a Freebox in another home', () => {
  const mum = st('n1', { kind: 'smb', host: '192.168.1.254', share: 'Disque 1', path: '/', vpn: { model: 'Freebox Ultra' } })

  it('has its own section, and no address: every home has the same one', () => {
    expect(placeOf(mum)).toBe('homes')
    expect(placeOf({ ...mum, vpn: undefined })).toBe('network')
    expect(whereOf(mum)).toBe('Freebox Ultra · Disque 1 · by VPN')
    expect(whereOf({ ...mum, path: '/Films' })).toBe('Freebox Ultra · Disque 1/Films · by VPN')
  })

  it('says what is wrong for each reason the server gives', () => {
    const said = ['silent', 'program', 'sharing', 'login', 'share'].map(why => awayBecause({ ...mum, why }))
    expect(new Set(said).size).toBe(5)
    expect(said.every(Boolean)).toBe(true)
    expect(said[4]).toContain('Disque 1')
  })
})
