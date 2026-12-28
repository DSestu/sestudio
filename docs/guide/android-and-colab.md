# Android and Google Colab

## The Android app

<a href="https://github.com/DSestu/sestudio/releases/latest/download/sestudio.apk"><img src="../assets/android-app-qr.svg" alt="QR code: download the latest sestudio app" width="160" align="right"></a>

Scan the code with the phone, or open
**[sestudio.apk](https://github.com/DSestu/sestudio/releases/latest/download/sestudio.apk)**
on it — it is always the latest version. Allow your browser to install it,
open **sestudio**, and tap **Set up**. The first launch downloads what it needs
(about 200 MB, a few minutes); after that it opens in seconds. See
[How it works](#how-it-works).

The same code and link are in sestudio itself, under **Settings → Share
sestudio**, to pass it on.

<br clear="right">

### How it works

The app is the whole of sestudio on the phone: it runs its own server, then shows
it full screen, like any app. Install it from the
[QR code or link](#the-android-app); it needs an arm64 phone on Android 8 or
newer.

* **First launch.** **Set up** downloads a small Linux (Debian) and
  [uv](https://github.com/astral-sh/uv), then sestudio itself — about 200 MB,
  once. **Allow background use** keeps it running with the screen off.
* **While it runs**, a notification reads *sestudio is running*; its **Stop**
  button is how you shut the server down. It stays until you do.
* **Updates.** The server half updates itself on every start (it runs the
  latest release). For a new app, open the same link again and install over the
  old one: your library and settings stay.
* **Casting.** The app shows sestudio at the phone's Wi-Fi address over HTTPS,
  so a TV can reach the videos it plays. DLNA works as on a computer; Chromecast
  is not in the app yet.
* **Off**: AI frame rates (the phone's GPU is out of reach from the app's
  Linux).

Downloads to the server land in the app's own Movies folder
(`Android/data/io.github.dsestu.sestudio/files/Movies`).

<details>
<summary><b>How it works</b></summary>

The APK carries a static [proot](https://proot-me.github.io/), the one kind of
program an Android app may run from its own files. On first launch it unpacks
Debian's slim arm64 image into the app's private storage and installs a static
uv there; `uvx sestudio@latest` then runs inside, in a foreground service. The
code is in [`android/`](../../android/), the design in
[`docs/SPEC-android-apk.md`](../SPEC-android-apk.md).

</details>

## Android through Termux

Without the app, sestudio also runs inside [Termux](https://termux.dev):

1. Install **Termux** and **Termux:Widget** from
   [F-Droid](https://f-droid.org/packages/com.termux/) (the Play Store Termux is
   outdated).
2. Open Termux and paste:

   ```bash
   curl -fsSL https://raw.githubusercontent.com/DSestu/sestudio/main/scripts/termux.sh | bash
   ```

   It takes a few minutes the first time (Debian, then sestudio) and asks once
   for access to your files.
3. Add the Termux:Widget widget to your home screen and tap **sestudio**. It
   starts the server and opens it — in the sestudio app if installed, else the
   browser.

Downloads land in `Movies/sestudio`. AI frame rates are off.

* Android stops apps in the background: in the phone's settings, turn off
  battery optimisation for Termux, or sestudio dies a few minutes after the
  screen locks.
* sestudio runs inside Debian (`proot-distro`), not in Termux itself, where
  several of its dependencies have no build.

## Google Colab

[![Open in Colab](https://colab.research.google.com/assets/colab-badge.svg)](https://colab.research.google.com/github/DSestu/sestudio/blob/main/colab/sestudio.ipynb)

One cell, a public link to open from any device, everything kept in your Google
Drive, and a GPU for AI frames.

[![Open in Colab](https://colab.research.google.com/assets/colab-badge.svg)](https://colab.research.google.com/github/DSestu/sestudio/blob/main/colab/sestudio.ipynb)

No machine of your own needed: Colab provides the GPU for AI frames. Pick
**Runtime → Change runtime type → T4 GPU**, press ▶ and allow Google Drive. The
cell prints a public link — open it on any device, no sign-in.

* Settings, library and downloaded videos live in `MyDrive/sestudio/`, so the
  next session carries on. The library is copied there every 5 minutes and on ■.
* The link is a [Cloudflare quick tunnel](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/):
  real HTTPS, so Chromecast works with no certificate to trust, but it changes
  every session.
* Traffic to the video sites goes through Cloudflare WARP, as hosts can refuse
  Google's addresses; untick `use_warp` in the cell to go direct.
* DLNA does not work — Colab has no local network to discover a TV on.
* Use a paid Colab plan. The free tier forbids serving a web UI and ends such
  sessions without warning.

> [!WARNING]
> Anyone with the link controls sestudio and writes to your Drive folder.
