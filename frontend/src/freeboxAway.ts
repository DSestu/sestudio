import { useEffect, useRef, useState } from 'react'
import { storagesApi, type VpnFound } from './api'

/** A WireGuard file is a few lines; anything bigger is another file. */
const MAX_FILE = 64 * 1024

/** The text of the file Freebox OS makes, or an error in plain words. */
export async function readConf(file: File): Promise<{ name: string; conf: string }> {
  if (file.size > MAX_FILE) throw new Error("This isn't a WireGuard file")
  return { name: file.name, conf: await file.text() }
}

/**
 * Opening a Freebox in another home (docs/SPEC-freebox-vpn.md §3): its file, then
 * a login if guests are refused, then one of its shares. `step` says which.
 */
export function useFreeboxAway(onModel: (model: string) => void) {
  const [file, setFile] = useState<{ name: string; conf: string }>()
  const [found, setFound] = useState<VpnFound>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [address, setAddress] = useState('')
  const [share, setShare] = useState('')
  // An answer to a file since changed, or to a form since closed, is dropped.
  const turn = useRef(0)
  useEffect(() => () => { turn.current++ }, [])

  const step = !file ? 'file'
    : busy && !found ? 'connecting'
    : found?.state === 'shares' ? 'shares'
    : found?.state === 'login' ? 'login'
    : 'trouble'

  async function look(conf: string, login: { address?: string; username?: string; password?: string } = {}) {
    const mine = ++turn.current
    setBusy(true)
    setError('')
    try {
      const got = await storagesApi.vpnLook({ conf, ...login })
      if (mine !== turn.current) return
      setFound(got)
      setAddress(got.address)
      if (got.state === 'shares') {
        setShare(got.shares[0]?.name ?? '')
        onModel(got.model)
      } else if (got.state === 'login' && login.username) {
        setError('This login was refused')
      }
    } catch (e) {
      if (mine !== turn.current) return
      setFile(undefined)
      setError((e as Error).message)
    } finally {
      if (mine === turn.current) setBusy(false)
    }
  }

  return {
    step, busy, error, file, found, username, password, address, share,
    setUsername, setPassword, setAddress, setShare,
    async take(picked: File | undefined) {
      if (!picked) return
      try {
        const next = await readConf(picked)
        setFile(next)
        setFound(undefined)
        void look(next.conf)
      } catch (e) {
        setError((e as Error).message)
      }
    },
    /** Log in, or try again: whatever the step's button says. */
    next() {
      if (!file || busy) return
      if (step === 'trouble') setFound(undefined)
      void look(file.conf, { address, username: username.trim(), password })
    },
  }
}
