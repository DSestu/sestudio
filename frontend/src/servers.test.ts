import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ServerRow } from './api'

const row = (over: Partial<ServerRow>): ServerRow => ({
  id: 'a', name: 'PC', url: 'https://pc.test:8443', in_use: true, reachable: true, version: '1', rtt_ms: 1,
  last_seen: 1, fingerprint: 'ab', trusted: true, self: false, error: '', bridge: null, ...over,
})
const checkServer = vi.fn<() => Promise<ServerRow>>()
vi.mock('./api', () => ({
  checkServer: () => checkServer(),
  getServers: async () => ({ active: 'a', servers: [row({ reachable: null, trusted: false })] }),
  setActiveServer: vi.fn(),
}))

const reload = vi.fn()
beforeEach(() => { vi.resetModules(); reload.mockClear(); vi.stubGlobal('window', { location: { reload } }) })
afterEach(() => vi.unstubAllGlobals())

async function checked(answer: ServerRow) {
  checkServer.mockResolvedValue(answer)
  const servers = await import('./servers')
  await servers.refreshActiveServer()
  expect(servers.activeServer()).toMatchObject({ down: false, blocked: false }) // not checked yet
  await servers.recheckActiveServer()
  return servers.activeServer()
}

it('is blocked when it answers with a certificate that is not the trusted one', async () => {
  expect(await checked(row({ trusted: false }))).toMatchObject({ down: false, blocked: true })
  expect(reload).not.toHaveBeenCalled()
})

it('is neither down nor blocked when it answers as trusted', async () => {
  expect(await checked(row({}))).toMatchObject({ down: false, blocked: false })
})

it('starts over when the server found it was using itself and switched back', async () => {
  await checked(row({ in_use: false, self: true }))
  expect(reload).toHaveBeenCalledOnce()
})
