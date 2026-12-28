# Remote access

## From a phone over Tailscale

Casting needs the TV to reach the sestudio server. If you are away from home and
reach the server over Tailscale, forward a port on the phone to the server's
Tailscale address and browse to the phone's LAN address: the TV connects to the
phone, and the phone forwards to the server.

1. Be connected to Tailscale.
2. Forward port `8443` from the phone's LAN IP to the server's Tailscale address.
3. Open `https://<phone-lan-ip>:8443` on the phone.

On Android, the phone's IP is behind a long press on the wifi widget, then the
"advanced info" icon next to the network name.

> [!TIP]
> [Funnel](#from-outside-your-network-funnel) avoids all of this — no port
> forwarding, no Tailscale on the phone or TV, and no self-signed cert.

## From outside your network (Funnel)

[Tailscale Funnel](https://tailscale.com/kb/1223/funnel) publishes a port to the
public internet with a real, publicly-trusted certificate. Exposing the HTTPS
port is enough; the HTTP port need not be public.

```bash
# On the server, once: enable the funnel node attribute in the tailnet ACL
#   "nodeAttrs": [{ "target": ["autogroup:member"], "attr": ["funnel"] }]

tailscale funnel --bg --https=8443 https+insecure://localhost:8443
tailscale funnel status          # prints the public URL
```

Then open `https://<host>.<tailnet>.ts.net:8443` on the phone and cast as usual.

`https+insecure://` is required because sestudio's own certificate is
self-signed — it tells Funnel not to validate the upstream. Funnel presents its
own valid certificate outward, so clients see a clean HTTPS site.

> [!WARNING]
> Anyone with the URL can reach the server. There is no auth in front of it.

<details>
<summary><b>Things worth knowing before you fight it</b></summary>

* **Funnel only accepts public ports 443, 8443 and 10000.** Nothing else.
* `tailscale funnel 8443` means *public 443 → local 8443*, not 8443 → 8443. Pass
  `--https=8443` to preserve the port.
* `listener already exists for port 443` means that port has a `serve`
  (tailnet-only) entry. Inspect with `tailscale serve status`, clear it with
  `tailscale serve --https=443 off`. A port left as `serve` accepts the TCP
  connection from outside and then drops the TLS handshake — it looks like a
  broken certificate, but it is a missing funnel.
* Without `--bg` the proxy is foreground-only and dies with the command.

</details>

<details>
<summary><b>The public name does not resolve</b></summary>

Check it against more than one resolver before assuming the setup is wrong:

```bash
nslookup <host>.<tailnet>.ts.net 8.8.8.8
nslookup <host>.<tailnet>.ts.net 1.1.1.1
```

A resolver queried before the funnel existed can cache the `NXDOMAIN` for its
negative TTL while others answer correctly — `1.1.1.1` has been observed doing
this for well over an hour. Purge it at <https://1.1.1.1/purge-cache/> (A and
AAAA records), or use another resolver meanwhile.

</details>
