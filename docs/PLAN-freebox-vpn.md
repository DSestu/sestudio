# Plan: Freebox away from home (docs/SPEC-freebox-vpn.md)

One branch, four commits, in this order. Each leaves the app working.

| # | Part | Files | Checked by |
|---|---|---|---|
| 1 | Shared `wireproxy` runner, moved out of WARP | `wireproxy.py`, `warp.py`, `cli.py`, `routes/settings.py` | `test_warp.py` |
| 2 | Tunnels, storage and routes | `boxvpn.py`, `remotefs.py`, `storage.py`, `routes/storages.py` | `test_boxvpn.py`; two local tunnels to two local SMB servers on one address |
| 3 | Add form, cards, Change connection | `AddStorage.tsx`, `FreeboxAway.tsx`, `Storage.tsx`, `storageChoice.ts`, `api.ts` | frontend tests; both sizes in a browser |
| 4 | File chooser in the Android app | `MainActivity.kt` | the APK build on GitHub; a phone, by the user |

Then: the hand-tested Freebox again, through the app; land; update the live server; add that Freebox there.
