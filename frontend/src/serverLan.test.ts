import { describe, expect, it } from 'vitest'
import { isTailnet } from './serverLan'

describe('isTailnet', () => {
  it('matches 100.64.0.0/10 only', () => {
    for (const ip of ['100.64.0.1', '100.108.95.2', '100.127.255.255']) expect(isTailnet(ip)).toBe(true)
    for (const ip of ['100.63.0.1', '100.128.0.1', '192.168.1.20', '10.0.0.2', 'host.ts.net']) expect(isTailnet(ip)).toBe(false)
  })
})
