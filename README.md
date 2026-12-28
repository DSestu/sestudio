<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/wordmark-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/readme/wordmark-light.svg">
  <img src="https://raw.githubusercontent.com/DSestu/sestudio/main/docs/readme/wordmark-light.svg" alt="sestudio" height="58">
</picture>

**Watch, listen, cast and download from one place, on your own machine.**

<!-- Made by scripts/readme_visuals.py, never by hand: see DESIGN.md, "README visuals". The full
     addresses are for PyPI, which shows this page too. -->
<picture>
  <source media="(max-width: 600px)" srcset="docs/readme/drift-phone.svg">
  <source media="(min-width: 601px)" srcset="docs/readme/drift.svg">
  <img src="https://raw.githubusercontent.com/DSestu/sestudio/main/docs/readme/drift.svg" alt="Screens of sestudio drifting by: Home, a film, Send to TV, the music player" width="830">
</picture>

</div>

```bash
uvx --python 3.13 sestudio
```

Then open `http://localhost:8080`. [uv](https://github.com/astral-sh/uv) is the only thing to
install, on Windows, macOS or Linux.

<p align="center">
  <a href="https://github.com/DSestu/sestudio/blob/main/docs/guide/android-and-colab.md#the-android-app">Android app</a> ·
  <a href="https://github.com/DSestu/sestudio/blob/main/docs/guide/android-and-colab.md#google-colab">Google Colab</a> ·
  <a href="#documentation">Documentation</a>
</p>

* **Watch** any version, from every source that has it
* **Send to TV**: DLNA, Chromecast and AirPlay, and back
* **Listen** with tempo, key and mood for every track
* **Keep** downloads and your own folders in one library
* **With a GPU**: smoother motion, and dubs in the actors' own voices

> [!WARNING]
> There is no login. Anyone on your network can open it, so run it on a network you trust, or
> add `--host 127.0.0.1`.

## Documentation

| Page | What is in it |
| --- | --- |
| [What it does](https://github.com/DSestu/sestudio/blob/main/docs/guide/features.md) | Search, versions, YouTube and Twitch, downloads, sources |
| [Running it](https://github.com/DSestu/sestudio/blob/main/docs/guide/running.md) | Flags, where files go, requirements |
| [Casting](https://github.com/DSestu/sestudio/blob/main/docs/guide/casting.md) | HTTPS, certificates, Chromecast and AirPlay |
| [Remote access](https://github.com/DSestu/sestudio/blob/main/docs/guide/remote-access.md) | Tailscale and Funnel |
| [Watchers](https://github.com/DSestu/sestudio/blob/main/docs/guide/watchers.md) | New episode alerts, WhatsApp |
| [Android and Colab](https://github.com/DSestu/sestudio/blob/main/docs/guide/android-and-colab.md) | The app, Termux, the notebook |
| [Development](https://github.com/DSestu/sestudio/blob/main/docs/guide/development.md) | Build, test, contribute |

<sub>The screens show the [Blender open movies](https://studio.blender.org/films/) (CC BY), public
domain films, and music by [Kevin MacLeod](https://incompetech.com) (CC BY 4.0). Film details come
from TMDB. sestudio is under the [MIT licence](https://github.com/DSestu/sestudio/blob/main/LICENSE).</sub>
