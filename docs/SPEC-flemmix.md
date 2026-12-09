# Spec: Flemmix site — V1

Status: proposed

## Objective

Add Flemmix (formerly Wiflix, French films and series, VF and VOSTFR) as a content site next to fstream. Users search it, open a film or a season, and play or download through the hosters we already resolve.

Two things make it harder than fstream:

1. **The domain rotates**, usually after ISP blocks. It is `flemmix.bio` as of 2026-12-09; the operator's own list shows seven earlier domains already blocked.
2. **Player links sit behind an anti-bot step.** A page holds opaque tokens, and `POST /ajax_player.php` turns a token into an embed URL. If the request doesn't pass as a human, the server returns a **decoy** embed that 404s, and returns it with a normal `200`.

### User stories

- When I search "dune", Flemmix results appear alongside the other sites, marked as Flemmix.
- When I open a Flemmix film, I can play it in VF, or in VOSTFR when the page has it.
- When I open a Flemmix season, I see its episodes and can play or download any of them.
- When Flemmix moves to a new domain, the app follows within 15 minutes without a restart, and links I saved earlier still open.
- When Flemmix changes its anti-bot scheme, I get a clear error ("Flemmix returned a decoy link") instead of a player that silently 404s.
- When I open Discover, Flemmix is a source next to FStream and French-Manga. I can browse its films and series by genre or list, sort them, and page through them. Its shelves also show on the Discover source page.

## Findings this spec relies on (checked 2026-12-09)

### Live domain: sources in priority order

| # | Source | What it gives | How to read it |
|---|---|---|---|
| 1 | Last good domain (in memory, seeded with `https://flemmix.bio`) | Usually still right | Validate it (see below) |
| 2 | `https://soutenir-fx.com/alerte/` (the operator's official "Alerte Nouvelle Adresse" page, linked from `flemmix.bio/actu.php`) | `Adresse officielle active : <strong>flemmix.bio</strong>` and a `🚀 Entrer sur flemmix.bio` button | Regex on the `<strong>` after "Adresse officielle active", falling back to the button's `href` |
| 3 | `https://flemmix.studio` → `www.neufneuf.space` | A redirect page that hides the target as `_d = [...]`, XOR-ed with `_k` | Decode `chr(d ^ k)`; it gives `https://flemmix.bio` today |
| 4 | Matrix room `#flemmix-annonces:matrix.org` (room `!1hef583jQ8VUqn9thHemirYw3wH4j8S27go_ze0fwpQ`) | Announcements of new addresses | Deferred: reading it needs a Matrix access token |

**Validation.** A candidate counts only if `GET /` returns 200, its HTML contains `/templates/flemmixnew/`, and its `<link rel="canonical">` points at the candidate's own host. That rejects the parked and fake domains we saw: `flemmix.com` is parked, `flemmix.net` and `.org` redirect to ad networks, `flemmix.art`, `.casa` and `.info` lead to a dead short link, and `flemmix.fr` and `wiflix.org` are clones that the operator itself lists as fake.

**Why not fstream's approach:** fstream follows a single entry-point redirect. Flemmix has no stable entry point under its own name: all of its own domains rotate or get parked. Sources 2 and 3 are operator-run sites on unrelated names, so they last longer.

### Site layout (DLE engine)

- **Search:** `POST /index.php?controller=ajax&mod=search` with `query`, `skin=flemmixnew`, `user_hash` and empty `aff_genres` and `aff_actors`. The reply is an HTML fragment of result links. `user_hash` comes from the home page (`dle_login_hash`). Every search endpoint returns 403 unless the request carries the `h_check` cookie, which the home page's script sets to `10+15`. We read that sum from the page instead of hard-coding 25.
- **Title URLs:** films are `/film-ancien/{id}-{slug}.html`, `/film-en-streaming/{id}-{slug}.html` and `/films-prochainement/…` (upcoming, no playable links). Series are `/serie-en-streaming/{id}-{slug}-saison-N.html` and `/vf/{id}-{slug}-saison-N.html`. A `/vostfr/` list also exists.
- **Listings** (DLE categories, all return 200):
  - Films: `/film-en-streaming/`, with genre lists `/film-en-streaming/{action,animation,arts-martiaux,aventure,biopic,comedie,comedie-dramatique,crime,documentaire,drame,espionnage,exclue,famille,fantastique,guerre,historique,horreur,musical,policier,romance,science-fiction,spectacles,thriller,western}/`.
  - Other film lists: `/film-ancien/` (older films) and `/films-prochainement/` (upcoming, not playable).
  - Series: `/serie-en-streaming/` (latest episodes), `/saison-complete/` (complete seasons), `/vf/` and `/vostfr/`.
  - Pagination is DLE's `page/N/` with the same `class="pnext"><a ` marker as fstream.
  - Cards use a different template from fstream: `div.mov.clearfix`, title in `.mov-t`, poster from `/checkimg.php?urli=…`. `scraper.parse_listing` finds **0 cards** on them (checked).
- **Players:** `.linkstab a[data-v="fx1_…"]` with `<span data-n="base64(hoster)">`. Series episode tabs and film VOSTFR tabs have no `data-n`, only "Lecteur N". They are keyed `lecteur1`, `lecteur2` and so on, and their resolver is picked at play time from the embed's host: vidara goes to filmoon, uqload to uqload, lplaygo to luluvid, a known unsupported host to none, and anything else to voe (VOE's throwaway mirrors). Hoster names seen: `Vidara, Voe, LuLuTV, DdStream, Save, uqload, Filelions, Fire`. VOSTFR tabs sit under `.vostfr-links`. On series pages the tabs are grouped per episode in `div.ep{N}vf` and `div.ep{N}vs` blocks.
- Pages load with a plain GET. No cookies or Cloudflare clearance needed.

### Anti-bot scheme (`ajax_player.php`)

Each page carries an inline script:

```js
var _a=[...],_m=87,_in=4388,_mu=257;      // XOR-ed "k|salt"
_sg(v,k) = hash over (v+"|"+k+"|"+salt): h = (h*_mu + c) & 0x7fffffff, start _in → 8 hex chars
```

The page itself sends `v, k, b, pid` (plus `s` and `t`, added by an XHR hook). Observed server behaviour:

| Request | Reply |
|---|---|
| `b=1` (the page's "not headless" flag), plus `pid` on film pages (series pages don't send one) | **Real** embed (all 4 of our resolvers turned it into HLS) |
| `b` missing or `0` | **Decoy** embed (same host, a code that 404s) |
| `s` wrong, missing, or XOR-ed bot variant | No difference seen today |

So `b=1` with `pid` is what matters today. We still send a correct `s` and `t=1`, because they're cheap and the server may start checking them.

## Design

### Module `src/sestudio/sites/flemmix.py`

```python
FLEMMIX_SEED = "https://flemmix.bio"

class FlemmixSite(ContentSite):
    id = "flemmix"
    display_name = "Flemmix"

    def refresh(self) -> None:          # every 15 min, via the existing loop
        self.base_url = resolve_flemmix_domain(self.base_url)

    def search(self, query) -> list[SeasonCard]: ...
    def fetch_page(self, url, lang="vf") -> PageResult: ...
    def owns_url(self, url) -> bool:     # any known Flemmix host, old or current
    def resolve_candidate(self, candidate, host_resolvers) -> StreamSource: ...
```

### Domain lookup: `resolve_flemmix_domain(current) -> str`

Try sources 1 → 3 in order and return the first candidate that passes validation. If none passes, keep `current` and log a warning (the refresh contract allows raising, but carrying on is kinder). Every saved `page_url` is rewritten to the current host before it is fetched, so library entries and links saved under an old domain keep working.

### Anti-bot: `FlemmixPlayer` (pure functions plus one HTTP call)

```python
@dataclass(frozen=True)
class PlayerKeys:
    k: str
    salt: str
    init: int
    mul: int
    pid: str

def parse_keys(html: str) -> PlayerKeys            # from the inline _a/_m/_in/_mu script + postId
def sign(v: str, keys: PlayerKeys) -> str          # _sg, without the bot XOR
def request_embed(client, origin, page_url, v, keys) -> str   # POST, returns "u"
```

- `parse_keys` raises `SiteError("Flemmix player script changed")` when the pattern is missing. That is the canary for a scheme change.
- `request_embed` sends `v, k, b=1, pid, s, t=1` with `Referer: page_url`, `Origin`, and `X-Requested-With: XMLHttpRequest`.

### Where the token becomes an embed (lazy)

`fetch_page` does **not** call `ajax_player.php`. A season has about 36 tokens, so resolving them all up front would mean 36 POSTs per page view. Instead, `Episode.embed_urls[provider] = f"{page_url}#fx={token}"`.

`resolve_candidate` then does this for the one candidate being played:

1. GET `page_url` for fresh keys. Tokens may be bound to the page load's `k`; this is an open question, and fetching fresh is the safe default.
2. Find the same hoster tab by `(episode, lang, hoster)`, because the token text may differ between loads.
3. POST to get the embed, then hand it to `host_resolvers[...]`.

**Decoy check:** if the resolver fails with "404 / not found / expired", retry once with a fresh page load. If that fails too, raise `SiteError("Flemmix returned a decoy link — anti-bot scheme may have changed")`.

### Hoster mapping

| `data-n` | provider key | status |
|---|---|---|
| Vidara | `filmoon` | ✅ resolves |
| Voe | `voe` | ✅ resolves |
| LuLuTV | `luluvid` | ✅ resolves |
| uqload | `uqload` | ✅ resolves |
| DdStream, Save (mixdrop), Filelions, Fire | (unmapped) | listed, skipped by `stream_candidates` order; no new resolvers in V1 |

`provider_order()` is `("voe", "filmoon", "luluvid", "uqload")`.

### Discover entry (catalog)

`FlemmixSite` is also a `Catalog`, like `FstreamSite`, so the existing `/catalogs` routes list it in Discover with no frontend change. It reuses fstream's DLE catalog machinery rather than copying it:

- **Move the shared catalog parts.** `Kind`, `Listings`, `_SORTS`, `schema()`, `discover()` (category URL, `page/N/`, DLE sort POST, 404-past-last-page, `pnext` detection) and `shelves()` move out of `FstreamSite` into a shared `DleCatalog` mixin. The mixin takes a listing parser and an origin. `FstreamSite` keeps fstream's parser, and behaves exactly as before.
- **Flemmix gets its own parser.** `parse_flemmix_listing(html, origin)` reads `div.mov` cards (title, poster, page URL, year when present) and drops `/films-prochainement/` cards. The same parser serves search results, because they use the same card markup.
- **The origin is the live domain**, kept current by `refresh()`, so Discover follows domain changes too.

```python
FLEMMIX_LISTINGS = Listings(
    description="Films & séries · VF & VOSTFR",
    kinds={
        "films": Kind("Films", "/film-en-streaming/",
                      genres=[("Action", "/film-en-streaming/action/"), ...],   # the 24 genre paths above
                      collections=[("Films anciens", "/film-ancien/")]),
        "series": Kind("Séries", "/serie-en-streaming/",
                       collections=[("Saisons complètes", "/saison-complete/"),
                                    ("VF", "/vf/"), ("VOSTFR", "/vostfr/")],
                       series_only=True),
    },
    shelves=[("Nouveaux films", {"kind": "films"}),
             ("Nouveaux épisodes", {"kind": "series"}),
             ("Saisons complètes", {"kind": "series", "list": "/saison-complete/"})],
)
```

`/films-prochainement/` is left out of the lists because nothing in it plays.

### Registry

`build_sites()` gets a `"flemmix": FlemmixSite(listings=FLEMMIX_LISTINGS)` entry. No frontend change: sites already show up in search and as sources generically, and catalogs already show up in Discover. Upcoming titles (`/films-prochainement/`) are dropped from search results.

## Tech stack

Python 3.13, httpx via `sestudio.http_client.new_client`, BeautifulSoup (already used by fstream), pytest. No new dependencies.

## Commands

```
Test:   ./tests.sh            (or: uv run pytest tests/sites/test_flemmix_site.py -q)
Lint:   ./precommit.sh
Live:   uv run python -m sestudio ...  (not run against the live Windows server without asking)
```

## Project structure

```
src/sestudio/sites/flemmix.py          site, domain lookup, player keys, listing parser, FLEMMIX_LISTINGS
src/sestudio/sites/dle_catalog.py      shared DLE Discover mixin (moved out of fstream.py)
src/sestudio/sites/fstream.py          uses the mixin; behaviour unchanged
src/sestudio/sites/__init__.py         registry entry
tests/sites/test_flemmix_site.py       SiteContractMixin + unit tests, HTTP mocked
tests/sites/fixtures/flemmix/          saved HTML: home, alerte page, neufneuf page, film, series, search fragment, film listing, series listing
```

## Testing strategy

- **Contract:** subclass `SiteContractMixin` with mocked HTTP.
- **Unit tests, pure:**
  - `parse_keys` on a saved film page gives the k, salt and pid we know.
  - `sign` reproduces a signature captured from the real page.
  - The neufneuf XOR decode gives `https://flemmix.bio`.
  - Parsing the alert page gives `flemmix.bio`.
  - Validation rejects the parked `flemmix.com` page and the `flemmix.fr` clone.
- **Unit tests, flow:**
  - `request_embed` sends `b=1` and `pid`.
  - `resolve_candidate` retries once on a 404 and then raises the decoy `SiteError`.
  - Domain fallback goes stale seed → alert page → neufneuf.
- **Discover:**
  - `parse_flemmix_listing` on the saved film and series listings returns cards with title, poster and page URL, and no `films-prochainement` cards.
  - `discover()` builds `/film-en-streaming/action/page/2/` for that genre and page, and sends DLE's sort POST for a non-date sort.
  - The existing fstream catalog tests still pass unchanged after the move to `DleCatalog`.
- **Manual live check** (one script, not in CI): search "dune", then play Clayface (Voe) and one Dune Prophecy episode, and confirm each gives an `m3u8`.

## Boundaries

- **Always:** keep the HTTP layer mocked in tests. Validate every discovered domain before using it. Name the site's own errors `SiteError`.
- **Ask first:** restarting or updating the live Windows server. Adding new hoster resolvers (DdStream, mixdrop, Filelions). Saving the last-good domain to disk or the DB.
- **Never:** use a headless browser to scrape. Send the bot-XOR signature. Hit `ajax_player.php` for every tab during `fetch_page`.

## Success criteria

1. Searching "dune" returns Flemmix cards for Dune (2021), Dune Part Two and Dune Prophecy, each with `source == "flemmix"`, and no `films-prochainement` cards.
2. Clayface (`/film-en-streaming/37344-clayface.html`) plays in VF via Voe, and in VOSTFR via at least one VOSTFR tab.
3. Dune Prophecy season 1 lists 6 episodes, and episode 1 plays.
4. When the seed domain is down, `refresh()` switches to the alert page's domain, and a `page_url` saved on `flemmix.bio` still opens once the domain moves.
5. If `b=1` stops working (simulated by a decoy fixture), playback fails with the decoy `SiteError` after exactly one retry, not with a raw 404.
6. Discover lists Flemmix as a source. Its Films kind shows a genre filter, a "Films anciens" list and the five sorts. Opening Films → Action → page 2 shows real cards that open and play. The Discover source page shows the three Flemmix shelves.
7. FStream's Discover entry is unchanged: same filters, same cards on page 1.
8. `./tests.sh` and `./precommit.sh` pass.

## Out of scope (deferred)

- Resolvers for DdStream (playmogo), mixdrop, Filelions (morencius) and Fire (frstream.life): extra hosters, but four already work.
- Reading the Matrix announcements room: it needs a Matrix account token.
- Home `browse()` rows for Flemmix: Discover shelves cover it; Home rows can come later.
- Actor lists (`/xfsearch/acteurs/…`) as a Discover filter.
- Flemmix's anime site `french-anime.com`: we already have french-manga.
- Saving the last-good domain across restarts: refresh finds it in under a second anyway.

## Open questions

1. **Is a token tied to the page load's `k`?** The design assumes it may be, so it re-fetches the page before every play. If tokens turn out to be portable, that GET can be dropped. I'll test this in the first PR.
2. **Is VOSTFR its own language in the app** (`lang="vostfr"`, as fstream does), or only an extra player tab? I'd follow fstream: `available_langs=["vf","vostfr"]`.
3. **Move the DLE catalog code into a shared mixin, or let `FlemmixSite` subclass `FstreamSite`?** The spec moves it: Flemmix shares fstream's catalog code but none of its search, page parsing or link unwrapping. Subclassing would be fewer lines but would inherit all of that.
