# Flemmix through Cloudflare WARP

## Problem

Flemmix answers `ajax_player.php` with decoy embeds (a fresh random id each
call, 404 at the host) for ordinary French home connections, and with the real
embed for VPN exits. Checked 2026-12-16 on two home networks, in a plain Chrome
profile and from the server: decoys. Through NordVPN, or through a free
Cloudflare WARP tunnel: real embeds that our resolvers play.

Users on Android without a VPN subscription must get real embeds, with no setup
outside the app.

## What the IP decides

Only the `ajax_player.php` request needs the other IP. With the page loaded
through WARP and the player request sent directly, embeds were decoys; with the
player request through WARP, they were real. The page load, search and the
video itself stay on the user's own connection.

## Design

`sestudio/warp.py` owns a free, anonymous WARP tunnel exposed as a local SOCKS5
proxy, started on first use:

1. **Account.** One `POST https://api.cloudflareclient.com/v0a5641/reg` with a
   fresh X25519 public key (what `wgcf register` does). The private key, the
   peer key and the interface addresses are kept in
   `config_dir()/warp/account.json`. Registered once, reused after.
2. **Tunnel.** `wireproxy` v1.1.3 (userspace WireGuard → SOCKS5; no root, no
   Android VPN permission), downloaded from its GitHub release on first use,
   checked against a pinned SHA-256, for Windows amd64, Linux amd64 and Linux
   arm64 (the Android app's Debian). It listens on a free 127.0.0.1 port; one
   process per server, restarted if it died, stopped at exit.
3. **API.** `warp.proxy_url() -> str | None`: the SOCKS5 URL, or None when the
   platform has no build or anything fails (logged once per failure).

`FlemmixSite` sends `ajax_player.php` through `proxy_url()` when it is set, and
directly otherwise (today's behaviour).

## Out of scope

- A setting to turn WARP off or to use another proxy.
- WARP for any other site, or for streams and downloads.
- 32-bit ARM phones: no wireproxy build used here; Flemmix behaves as today.

## Tests

- Registration builds the profile from a recorded API answer.
- `wireproxy` config text from an account.
- The download is refused when the checksum does not match.
- Flemmix posts the player form through the proxy when `proxy_url()` is set.
- Live check: season 1 VF of a series resolves to playing streams through the
  server's own tunnel.
