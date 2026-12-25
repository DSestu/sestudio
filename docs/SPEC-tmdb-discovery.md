# Spec: finding something to watch on TMDB — V1

> Status: built 2026-12-25 (#768, #769, #772, #774 and Check my sources), from the approved stories and mockups.
> Mockups, desktop and phone: `docs/proto/discovery/tmdb-discovery.html`.
> Starts after #764, which fixed the filter bugs.

## 1. Objective

The TMDB page in Discover exposed TMDB's own query fields: Votes, Lowest rated, typed years. It
scored 18/40 in the critique. The shelves worked; the filters led to unknown titles, hid what they
did, and repeated themselves in a row, two lines of genres and a panel. The owner's main use, finding
good recent films and series, took four settings (sort, votes, score, typed years) and still had no
"last 12 months".

Success: good recent films and series are on screen when the page opens, one more tap narrows them to
a genre, and every filter can be understood, changed and removed where it is shown.

## 2. User stories (ranked)

**Pick something tonight**

12. I find good recent films and series, overall or in one genre. *(Added last, ranked first.)*
1. On the couch with no title in mind, I get good, well-known titles in one or two taps.
2. I switch between films and series at any time, without opening a panel.
3. I combine a mood (one or more genres) with an era, such as 90s thrillers.
4. I ask for the best of something and get titles people have actually rated.

**Narrow it down**

5. I choose the original language, such as French, Korean or Japanese.
6. I always see which filters are on, and can change or remove each one in a tap.
7. I see how many titles match before I scroll.
8. When nothing matches, I'm told which filter to drop.

**Keep going**

9. I open a title, come back, and find my list and my place in it.
10. I see what's coming soon, with dates.
11. I know whether my sources have a title before I open it.

## 3. Behaviour

### 3.1 Filters

| Filter | Values | Default | Notes |
|---|---|---|---|
| Type | Films, Series, Anime series, Anime films (§10) | Films | A switch, always visible |
| Sort | Most popular, Top rated, Lowest rated, Newest, Oldest, Title A–Z | Most popular | Top rated and Lowest rated keep the 200-vote minimum of #764, or 50 over a recent period, and say so in the menu |
| Genres | TMDB's list, several at once | none | Any of these / All of these, offered from two genres |
| Years | Last 3, 6 or 12 months; 2020s to 1970s; Before 1970; or From–To | any | One choice at a time. A recent period is counted back from today, each time the list opens |
| Language | Any, French, English, Korean, Japanese, Spanish, Italian, then more | Any | The original language (`with_original_language`), one at a time |
| Score | Any, 6+, 7+, 8+, 9+ | Any | A minimum only. Setting one also asks for 50+ votes, and the menu says so |
| Release | Out now, Coming soon, Both | Out now | |

- Votes is removed. An old link that carries it opens without it. Lowest rated was removed too, then brought
  back on 2026-12-25 to find very bad films and series.
- Films ↔ Series keeps every filter that exists on both sides. A genre with no equivalent is
  dropped, as today.

### 3.2 Good & recent

- A button placed before the genres, on both sizes. It sets two ordinary filters: **Last 12 months**
  and **7+**. Both show as set filters and can be changed or removed.
- It reads as on while both are exactly that. A second tap removes both. Genres, language and Type
  are left alone, so "good recent Korean thrillers" is three choices.
- The order stays Most popular. Checked on 2026-12-25: this gives 164 films and 154 series, led by
  titles people know. Top rated over the same year is led by small titles with devoted fans.
- For series, recent means the series itself started in that period. Counting new seasons fills the
  list with long runners (Doraemon, The Simpsons, NCIS).
- It asks for at least 50 votes, for films and series, whatever the sort (settled 2026-12-25).
- Films still only in cinemas stay in: they were 13 of the 164.

### 3.3 Desktop

- First row: Type, Sort, Years, Language, Score, Release. Second row: Good & recent, picked genres, then
  common ones up to seven in all, then **More genres**.
- Each filter opens its own small menu under itself. The Filters button and panel are gone.
- A set filter shows its value. Its label opens the menu; its ✕ removes it.
- A menu closes on Esc, a click outside or a second click. Focus goes back to the filter.

### 3.4 Phone

- First row: Type and Sort. Second row, swiped: Filters (with a count of set filters), Good &
  recent, then set filters, then one-tap genres.
- **Filters** opens a sheet with every filter. Tapping a set filter opens a sheet with that one only.
- Both sheets keep their buttons in view: Clear all (or Remove) and **Show 561 films**.
- Any / All for genres lives in the sheet, under Genres.
- Every control is at least 44px high.

### 3.5 Results

- Above the grid: the count, Clear all, Check my sources; on desktop also Any / All and
  Grid / Details. The count comes with the first page of results. TMDB stops counting just above
  20,000, so more reads "20,000+ films".
- A new count is announced to screen readers.
- While a filter applies, the previous posters stay, dimmed, until the new ones arrive.
- **Nothing matches:** one line per set filter that would bring results back, with how many ("Remove
  1980s · 12 films"), best first, at most four. Genres set to All first offer Any. These counts are
  asked for only when the list is empty.
- **Back from a title** shows the same list, as far as it was loaded, at the same poster. This lasts
  until the page is reloaded.

### 3.6 Shelves

- Films and Series each have their own: Good and recent (the list of 3.2), Trending this week, Coming
  soon, then six genres.
- See all opens exactly the shelf's list. Trending's becomes more trending pages, not "popular".
- **Coming soon** is the 100 most awaited titles, soonest first, each with its date. All of TMDB by
  date starts with titles nobody has heard of (checked 2026-12-25), so it is never shown that way.
  The count reads "100 most awaited".

### 3.7 Check my sources

- A switch, off at first. The app remembers it across devices, like the grid / details choice.
- On: each poster on screen gets "3 sources", "Not found" or "Checking…". Not-found posters are
  dimmed, never hidden or moved. Only posters on screen are checked, four at a time; changing a
  filter drops the checks still waiting.
- A title counts as found when a site lists the same name, and the same year give or take one when
  both state it: the rule the release watchers already use.
- Answers are reused for 24 hours when found and 6 hours when not.
- A source gets 4 seconds. One that doesn't answer is left out for 10 minutes and named beside the
  switch ("UniqueStream didn't answer"), so one slow site doesn't slow every poster. If none
  answer, posters get no mark.
- A source is asked one title at a time, a second apart.
- FStream and French-Manga each take 20 searches in 60 seconds, then refuse every search until those
  60 seconds are over, normal ones included (measured 2026-12-25). So each is asked about 15 titles a
  minute at most. Past that a poster shows what the other sources said, or "Checking…", and asks
  again every 10 seconds until those two have had their turn.
- The mark is a count, not languages: a site search doesn't return VF / VOSTFR.

### 3.8 Other catalogues

FStream, Flemmix, UniqueStream and the others draw their filters with the same components, so they
get the new row, menus and sheets too. Their filters, values and defaults don't change. Count,
Check my sources and removal hints appear only where the catalogue can give them: TMDB, for now.

## 4. Technical approach

- **Stack:** Python and FastAPI, React 19, Vite, Tailwind 4, daisyUI 5. No new dependency.
- **Catalogue contract** (`src/sestudio/catalogs.py`): `FilterField` gains named ranges for a range
  field and a link from Any / All to Genres; a page of results gains an optional `total`.
- **TMDB** (`src/sestudio/tmdb.py`): `discover` takes a language and returns `total_results`;
  trending is paged.
- **Sources:** a new read-only route takes a title, year and type, and returns which sites have it
  and which didn't answer. The name-matching rule moves out of `watchers/criteria.py` so that both
  share it.
- **Frontend:** `components/discover/` holds the row, menus and sheets. Desktop menus use
  `Popover` (added by #762) and phone sheets `ResponsiveModal`. Filters stay in the URL.
- **`ResponsiveModal`** gains Esc, a dialog role and focus handling. Every sheet in the app uses it.

Style follows the code around it: filters are data the backend declares, not TMDB special cases in
the frontend.

```python
FilterField(
    "language",
    "Language",
    "select",
    [{"value": "", "label": "Any"}, {"value": "fr", "label": "French"}],
)
```

## 5. Commands and tests

```
Backend tests:   uv run pytest -q tests/web/test_tmdb.py tests/web/test_catalogs_route.py
Frontend tests:  cd frontend && npx vitest run
Lint:            uv run ruff check src tests && cd frontend && npm run lint
Build:           cd frontend && npm run build
```

- **pytest**, with TMDB and sites faked: the request sent for each filter, totals, coming soon,
  trending pages, source matching, the 4-second limit, reuse of answers.
- **vitest:** filter values, URL round trips, removal hints, labels.
- **Browser**, on the production build at 1440×900 and 390×844: every criterion below. The dev
  server handles history differently and hides Back bugs.

## 6. Success criteria

0. With nothing set, the first shelf is Good and recent, for films and for series. Every title in it
   came out in the last 12 months, scores 7 or more and has the minimum votes. Adding a genre takes
   two taps from the landing page. (12)
1. From the landing page, one tap on a genre, or none at all, shows known titles. (1)
2. Films / Series is visible on every TMDB screen at both sizes, and one tap switches. (2)
3. Thriller + 1990s takes at most three taps on desktop and four on phone. (3)
4. Top rated, alone or with any one genre and no recent period, shows no title with fewer than 200 votes. (4)
5. Korean lists only titles whose original language is Korean. (5)
6. Every set filter is on screen or one swipe away, and can be changed or removed from there. (6)
7. The count above the grid equals TMDB's total, and matches the sheet's button. (7)
8. An empty list offers at least one way out that gives results, or says only Clear all will. (8)
9. After loading three pages, opening a title and going Back lands on the same poster. (9)
10. Coming soon is in date order and shows a date on every title. (10)
11. With Check my sources on and one site down, a poster's mark appears within 5 seconds of its
    check starting. (11)
12. With the switch off, browsing sends no search to any site. (11)
13. Every menu and sheet works with the keyboard alone, and text contrast is at least 4.5:1.
14. The other catalogues list the same titles for the same filters as before.

## 7. Boundaries

- **Always:** both sizes in every PR; rebuild `frontend/dist`; keep the TMDB key out of errors.
- **Ask first:** a new dependency, a database change, any change to another catalogue's filters,
  restarting the live server.
- **Never:** hide a title because no source has it; search sites while the switch is off.

## 8. Out of scope (deferred)

- **Runtime, Available at home, Hide watched:** offered on 2026-12-25 and not picked.
- **More presets** ("Good tonight", "Family"): Good & recent and the shelves come first.
- **New seasons of older series:** followed series already get them from watchers and Home.
- **VF / VOSTFR on posters:** needs each title's page opened, too slow for a grid.
- **Showing only titles my sources have:** would mean checking hundreds of titles per list.
- **Release watchers' own genre picker:** still means "all of these", and says so.

## 9. Settled (2026-12-25)

- **News, talk shows and soaps** are left out of Most popular and Good & recent for series unless
  picked, with a line above the grid saying so. TMDB's most popular series otherwise include
  Tagesschau, a daily soap and two talk shows.
- **A new season of an older series is not "recent"** (3.2).

## 10. Anime (added 2026-12-25)

- Type gains **Anime series** and **Anime films**, with shelves of their own. TMDB has no anime
  category: here it is Animation whose original language is Japanese, Chinese, Korean or Thai.
- Going by country instead would add *Cyberpunk: Edgerunners*, but also Western cartoons drawn in
  Asia. TMDB's own "anime" tag is on too few Chinese and Korean titles to list by.
- Anime series leave out the Kids genre unless it is picked: most Korean ones are for toddlers. Films
  have no such genre, only Family, which *Spirited Away* is in.
- Chinese and Korean each have a shelf, since Japanese titles fill the top of a mixed list. TMDB can't
  filter Trending, so anime has New in the last 3 months instead.
- Several genres always mean all of them: TMDB can't ask for Animation and any of the others.
- The Animation genre of Films and Series leaves out titles tagged "anime", and says so, unless an
  Asian language is picked. About 15 well-known, untagged titles (*Ne Zha*, *Scissor Seven*) are in both.
- A title TMDB only has in another script, with no French name, shows its English one, in every TMDB
  list. The sites can be searched for that one.
