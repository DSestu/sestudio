# Casting

Start the server so other devices can reach it (this is the default):

```bash
uvx --python 3.13 sestudio --host 0.0.0.0
```

| Target | Needs | Notes |
| --- | --- | --- |
| **DLNA** | Plain HTTP | The ⧉ button runs a ~4 s SSDP scan, then pushes the stream to the renderer you pick. Works with no extra flags, and from the Android app. |
| **Chromecast / AirPlay** | HTTPS | The Cast Web Sender SDK refuses to run outside a secure context. Trust the certificate once, below. |

## HTTPS and the certificate

sestudio terminates HTTPS itself, with a self-signed certificate covering your
LAN IP — no reverse proxy needed.

```bash
uvx --python 3.13 sestudio                # both: http://…:8080 and https://…:8443
uvx --python 3.13 sestudio --no_https     # HTTP only
uvx --python 3.13 sestudio --no_http      # HTTPS only
```

Trust `~/.config/sestudio/cert.pem` on whichever device uses the HTTPS site:

* **Desktop browser** — open the URL and accept the warning, or import the cert
  into the system trust store.
* **Android phone driving the cast** — install it as a user CA (Settings →
  Security → Encryption & credentials → Install a certificate → CA certificate).
  Until you do, the Cast button lists no devices.

The Android app needs neither: it trusts its own server's certificate by itself.
