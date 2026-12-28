---
name: readme-visuals
description: Rebuild the moving wall of screens at the top of the GitHub README from the current app. Use when the user says "update the README visuals", "refresh the README screenshots", "get the latest app visuals", or wants a feature added to or removed from the README picture.
---

# README visuals

Rules: `DESIGN.md`, "README visuals". The repo is public: nothing personal may show.

1. Commit or finish the UI change first, with `frontend/dist` rebuilt: the script photographs this
   checkout.
2. To show a new feature, add one line to `TILES` in `scripts/readme_visuals.py`, with a scene
   function if no existing one gets there. Keep to about twelve tiles.
3. Run it from the repo root, about a minute (the first run also downloads 350 MB of free films
   and music to `~/.cache/sestudio-readme`):

   ```bash
   scripts/heavy.sh uv run --script scripts/readme_visuals.py
   ```

   It starts its own demo app on a free port and stops it. It never touches the live server.
4. If it says "Nothing written", the app moved: open the screenshot it names, then fix that tile's
   line or scene.
5. Open the contact sheet it prints and look at every tile: nothing personal, no empty picture, no
   warning on screen, no half-loaded state.
6. Show the user the result before committing `docs/readme/`. A test for whether the picture plays:
   open the README on the branch on GitHub.
