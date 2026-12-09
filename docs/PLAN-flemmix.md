# Plan: Flemmix site (implements docs/SPEC-flemmix.md)

## Primary goal

A user can find Flemmix titles in search and Discover, open a film or a season, and play or download it, and this keeps working when Flemmix moves domains.

## Phase 0: Documentation discovery (done 2026-12-09)

**How this serves the primary goal:** every later phase copies these real APIs instead of guessing.

Allowed APIs (all read in source):

- `ContentSite` (`src/sestudio/sites/base.py:66`): `search`, `fetch_page -> PageResult(season, episodes, is_film, available_langs)`, `owns_url`, `refresh` (called every 900 s by `web/app.py:_refresh_sites`; a raise is logged and the old value kept), `provider_order`, `stream_candidates`, `resolve_candidate(candidate, host_resolvers)`. Raise `SiteError` for scrape failures.
- `Catalog` (`src/sestudio/catalogs.py:51`): `available`, `schema`, `shelves`, `discover -> {cards, page, has_more, note}`. `build_catalogs` (`catalogs.py:345`) registers any site that `isinstance(site, Catalog)`, so there is no route change.
- `catalogs.card(key, title, poster, payload, year=, overview=)`, `catalogs.parallel`, `catalogs.TtlCache(ttl).get(key, compute)`.
- `SeasonCard` (`models.py:18`): `newsid, title, series_name, season_number, poster_url, page_url, is_film, is_anime, year, source`. `Episode` (`models.py:35`): `number, title, season, embed_urls, langs`.
- `new_client(*, impersonate=False, **kwargs)` (`http_client.py:72`). `scraper.HEADERS`.
- Host resolver keys (`web/app.py:70`): `uqload, vidzy, premium, netu, luluvid, filmoon, voe`.
- DLE catalog code to move: `fstream.py`: `_SORTS`, `Kind`, `Listings`, `schema()`, `_resolve_origin()`, `discover()`, `shelves()`, `_fetch_shelves()`. `FstreamSite.__init__` sets `self._origin = TtlCache(3600)` and `self._shelves = TtlCache(600)`.
- Tests: `pytest_httpx` `httpx_mock.add_response(url=, method=, text=)`, `tests/conftest.py:load_fixture`, fixtures in `tests/fixtures/`, and the `tests/sites/contract.py:SiteContractMixin` (needs `site` and `searchable_query` fixtures).

Anti-patterns:
- Playwright or headless scraping (it gets decoys).
- Hitting `ajax_player.php` during `fetch_page`.
- Sending the bot-XOR signature.
- Changing fstream behaviour during the move.
- New dependencies.

## Phase 1: Move the DLE Discover code into `sites/dle_catalog.py`

**How this serves the primary goal:** Flemmix's Discover entry reuses fstream's proven list, sort and paging code instead of a copy.

- Create `src/sestudio/sites/dle_catalog.py` holding `_SORTS`, `Kind`, `Listings` and a `DleCatalog(Catalog)` mixin. Copy `schema`, `_kind`, `_resolve_origin`, `discover`, `shelves` and `_fetch_shelves` verbatim from `fstream.py`.
- The mixin's only new hook is `parse_listing(self, html, origin) -> list[tuple[SeasonCard, str]]`. `discover()` calls it in place of `scraper.parse_listing(...)`. `FstreamSite.parse_listing` returns `scraper.parse_listing(html, origin, is_anime=self.is_anime, series_only=...)`.
  - `series_only` comes from the current `Kind`, so `discover` passes `kind` as well: `parse_listing(html, origin, kind)`.
- `fstream.py` re-exports `Kind` and `Listings`, so existing imports keep working.

Verify:
- `uv run pytest tests/sites/test_fstream_site.py tests -k "catalog or fstream" -q` is green, with no fstream test edited.
- `rg "def discover" src/sestudio/sites/fstream.py` returns nothing.

Anti-pattern guards: no renamed filter keys, no changed sort list, no behaviour change.

## Phase 2: Flemmix domain lookup and player keys (pure helpers)

**How this serves the primary goal:** these two pieces keep Flemmix reachable after a domain move and make its links real instead of decoys.

In `src/sestudio/sites/flemmix.py`:
- `FLEMMIX_SEED = "https://flemmix.bio"`, `ALERT_URL = "https://soutenir-fx.com/alerte/"`, `REDIRECT_URL = "https://flemmix.studio"`.
- `is_flemmix_home(html, origin) -> bool`: true when the HTML contains `/templates/flemmixnew/` and its canonical link points at `origin`'s host.
- `domain_from_alert(html) -> str | None`: the `<strong>` after "Adresse officielle active", falling back to the `Entrer sur` button's `href`.
- `domain_from_redirect(html) -> str | None`: decode `_d = [..]` with `_k = N` by XOR.
- `resolve_flemmix_domain(current) -> str`: try current, then the alert page, then the redirect page. Return the first one that validates; otherwise return `current` and log a warning.
- `PlayerKeys` dataclass with `parse_keys(html)` (regex `var _a=\[([\d,]+)\],_m=(\d+),_in=(\d+),_mu=(\d+)` plus `postId = parseInt("(\d+)"`; raise `SiteError("Flemmix player script changed")`), `sign(v, keys)` and `request_embed(client, origin, page_url, v, keys) -> str` (POST `v, k, b=1, pid, s, t=1` with `Referer`, `Origin` and `X-Requested-With`).
- Save fixtures, trimmed to what the parsers need, under `tests/fixtures/flemmix/`: home, alerte, neufneuf, film page (Clayface) and series page (Dune Prophecy).

Verify (`tests/sites/test_flemmix_site.py`):
- `parse_keys` returns the known k, salt and pid.
- `sign` matches a value worked out by hand from the page's JS formula.
- The XOR decode gives `https://flemmix.bio`.
- The alert parse gives `flemmix.bio`.
- `is_flemmix_home` rejects a parked page and the `flemmix.fr` clone.
- The domain fallback order works with `httpx_mock`.
- `request_embed` sends `b=1` and `pid`.

## Phase 3: `FlemmixSite` search, pages and playback

**How this serves the primary goal:** this is the part users touch. Results show up, a page lists its episodes, and play gives a real stream.

- `FlemmixSite(ContentSite)` with `id="flemmix"`, `display_name="Flemmix"`, `base_url` (seed), and `refresh()` calling `resolve_flemmix_domain`.
- `_live(url)` rewrites any Flemmix host to the current `base_url`. `owns_url` accepts any host listed in `FLEMMIX_HOSTS` (the old domains from the operator's list, plus the current one).
- `search(q)`: GET the home page for `user_hash` (`dle_login_hash` in the inline JS), then POST `/index.php?controller=ajax&mod=search` with `query, skin=flemmixnew, user_hash, aff_genres=, aff_actors=`. Parse the result links into `SeasonCard`s and drop `/films-prochainement/` cards.
  - Films are pages under the `film-` paths; series are pages ending `-saison-N.html` (`season_number=N`).
- `fetch_page(url, lang)`:
  - A film gives one `Episode(1, title, 0, embed_urls)` built from `.linkstab` (VF tabs or `.vostfr-links`).
  - A series gives one `Episode` per `div.ep{N}vf` or `div.ep{N}vs` block, depending on the language.
  - `embed_urls[provider] = f"{page_url}#fx={hoster}:{episode}:{lang}"`.
  - Map hoster names to providers: Vidara→filmoon, Voe→voe, LuLuTV→luluvid, uqload→uqload. VOSTFR tabs have no name in the page; they get their provider from the host of the URL `request_embed` returns, at resolve time.
  - Hosters we have no resolver for are skipped.
  - `available_langs` lists the languages that have any tabs.
- `resolve_candidate`:
  1. Parse the `#fx=` fragment and GET the page (fresh keys).
  2. Find the matching tab and call `request_embed`.
  3. Pass the embed to `host_resolvers[provider]`.
  4. If the resolver error looks like a 404, deleted or expired file, retry once with a fresh page. If that fails too, raise `SiteError("Flemmix returned a decoy link — anti-bot scheme may have changed")`.
- `provider_order() = ("voe", "filmoon", "luluvid", "uqload")`.
- Register it in `build_sites()`.

Verify:
- `SiteContractMixin` passes.
- The film fixture gives one episode with 4 VF providers.
- The series fixture gives the right number of episodes.
- `resolve_candidate` retries once and then raises the decoy error (mocked).
- The `owns_url` and `_live` rewrite works for an old-domain URL.

Anti-pattern guards: no POST to `ajax_player.php` inside `fetch_page`, and no new resolver classes.

## Phase 4: Flemmix in Discover

**How this serves the primary goal:** users can browse Flemmix by genre, list and sort, not only search it.

- `FlemmixSite` also inherits `DleCatalog`, with `listings=FLEMMIX_LISTINGS` as written in the spec (24 film genres, Films anciens, series lists, 3 shelves).
- `parse_listing(html, origin, kind)` reads `div.mov` cards (link, `.mov-t` title, `img` poster made absolute) and drops `films-prochainement` cards. Search reuses it if the search fragment uses the same markup; otherwise search keeps its own link parse.
- `_resolve_origin` returns the live `base_url`.

Verify:
- A saved listing fixture gives cards with title, poster and URL.
- `discover({"kind": "films", "genre": "/film-en-streaming/action/"}, 2)` requests `/film-en-streaming/action/page/2/` (mocked).
- A non-date sort sends the DLE sort POST.
- `build_catalogs(build_sites())` contains `flemmix`.

## Phase 5: Verify

**How this serves the primary goal:** proves the outcome on the real site, not just in mocks.

- `./tests.sh` and `./precommit.sh` pass. `cd frontend && npm run build` is not needed, because there is no frontend change.
- Run a live script (not committed) against flemmix.bio:
  - Search "dune": Dune 2021, Dune Part Two and Dune Prophecy, and no upcoming titles.
  - Clayface plays an `m3u8` through Voe, and through one VOSTFR tab.
  - Dune Prophecy S1 lists 6 episodes, and E1 resolves.
  - `discover` Films → Action → page 2 returns cards.
  - With the seed swapped for a dead domain, `refresh()` finds flemmix.bio.
- Grep for anti-patterns:
  - `rg "playwright" src/sestudio/sites/flemmix.py` finds nothing.
  - `rg "ajax_player" src/sestudio/sites/flemmix.py` appears only in `request_embed`.

## Delivery

Ship one PR per phase (1–4) on `feat/flemmix-*` branches, in order. Phase 5 runs before the last merge.
