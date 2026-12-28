# Development

```bash
uv run pytest                      # backend tests (--slow adds the ones that play in real time)
uv run sestudio --no_https         # backend for the dev proxy, HTTP on 8080

cd frontend
npm install
npm run dev                        # dev server, proxies /api to localhost:8080
npm run lint && npm test           # frontend checks
npm run build                      # commit the result — frontend/dist ships in the wheel
```

The Android app is a Kotlin project in `android/`; Node 18+ is only needed for
the frontend, and JDK 17 with the Android SDK for the app:

```bash
cd android
./gradlew assembleDebug lint       # app/build/outputs/apk/debug/app-debug.apk
```

Every release attaches a signed `sestudio.apk` to its GitHub Release
(`.github/workflows/android_release.yml`).

**Adding a site** means implementing `ContentSite` in `src/sestudio/sites/` and
registering it in `build_sites()`. Everything downstream — search, merging,
language detection, playback, downloads — works off that interface.
