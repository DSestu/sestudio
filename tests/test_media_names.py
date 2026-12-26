"""What a release name says (docs/SPEC-media.md §4). All names are of public films."""

from __future__ import annotations

import time

import pytest

from sestudio.downloaded import DownloadedFile, episode_of, version_of
from sestudio.media_names import arrange, clean, clean_folder, fold, recording

FILMS = [
    # Dots, a year, then how it was made.
    ("The.Gorge.2025.Multi.WEBRIP-Site.BLOG", "The Gorge", 2025),
    ("Dune.Part.Two.2024.Fansub.Vostfr.HDRIP", "Dune Part Two", 2024),
    ("[ Torrent911.pm ] Dune.Part.Two.2024.HDRIP", "Dune Part Two", 2024),
    ("Killers.of.the.Flower.Moon.2023.FRENCH.HDRip.x264.AC3", "Killers of the Flower Moon", 2023),
    ("Doctor.Strange.2016.IMAX.2160p.DSNP.WEB-DL.x265.10bit.HDR", "Doctor Strange", 2016),
    ("Joker.2019.VOSTFR.1080p.WEB-DL.X264.AC3-Site.cc", "Joker", 2019),
    ("Mine.2016.FRENCH.BRRip.XviD.AC3-Site.ec", "Mine", 2016),
    ("Welcome.to.Marwen.2018.FRENCH.HDRip.x264---Site.X", "Welcome to Marwen", 2018),
    ("22.July.2018.FRENCH.NF.WEBRip.x264", "22 July", 2018),
    ("21.Jump.Street.2012.FRENCH.BRRiP.XViD-GRP", "21 Jump Street", 2012),
    ("The.Family.Plan.2.2025.Multi.WEBRIP", "The Family Plan 2", 2025),
    ("Guardians.Of.The.Galaxy.Vol.3.2023.Vff.WEBRIP", "Guardians Of The Galaxy Vol 3", 2023),
    ("The.Matrix.1999.2160p.DV.HDR10Plus.Ai-Enhanced.H265", "The Matrix", 1999),
    ("The.Running.Man.2025.TRUEFRENCH.VF2.WEB.H264-SUPPLY", "The Running Man", 2025),
    ("Take.Cover.2024.French.WEBRIP-Site.RODEO (1)", "Take Cover", 2024),
    ("Mais.qui.a.re-tue.Pamela.Rose.2012", "Mais qui a re-tue Pamela Rose", 2012),
    # The year in brackets, or after the tags, or only a part of the title.
    ("The Lord of the Rings The Fellowship of the Ring (2001) 1080p BRRip 5.1 x264 -YTS", "The Lord of the Rings The Fellowship of the Ring", 2001),
    ("Vendredi 13 (2009)", "Vendredi 13", 2009),
    ("TERMINAGOLF_(1996).TRUEFRENCH.BDRip", "TERMINAGOLF", 1996),
    ("Major_League__2_(1994)_FRENCH_DVDrip_MPEG-4", "Major League 2", 1994),
    ("From.Paris.With.Love.FRENCH.2010.DVDRip.XViD.X10", "From Paris With Love", 2010),
    ("Agora.DVDRip.XviD.2009 version anglaise", "Agora", 2009),
    ("2012.FRENCH.BDRip", "2012", 0),
    ("1917", "1917", 0),
    ("Halloween_2007", "Halloween", 2007),
    ("Harry Potter 7 et les Reliques de la mort (partie 1) 2010 Truefrench BDrip x264", "Harry Potter 7 et les Reliques de la mort", 2010),
    # No year.
    ("Up.In.The.Air.FRENCH.DVDRiP.REPACK.1CD.XviD-SLiM", "Up In The Air", 0),
    ("Inglourious.Basterds.FRENCH.BDRiP.XviD", "Inglourious Basterds", 0),
    ("Django.Unchained.REPACK.FRENCH.BDRip.zone-telechargement.com", "Django Unchained", 0),
    ("L.Honneur.Du.Dragon.DVDRip.www.site.eu", "L'Honneur Du Dragon", 0),
    ("Batman.Begins.fr.FiCTiON.WwW.FS-Exclue.CoM", "Batman Begins", 0),
    ("Rogue.TRUEFRENCH.BRRiP.XviD.AC3-GRP", "Rogue", 0),
    ("Kung Fu Panda", "Kung Fu Panda", 0),
    ("un jour sans fin", "Un jour sans fin", 0),
    ("Là-haut", "Là-haut", 0),
    ("Sin_City", "Sin City", 0),
    ("le_chemin_de_la_liberté", "Le chemin de la liberté", 0),
    ("OSS 117 Rio ne repond plus", "OSS 117 Rio ne repond plus", 0),
    ("Rocky 4 French DVDRip HQ XViD-RLD", "Rocky 4", 0),
    ("Funny People - TS", "Funny People", 0),
    ("17 Ans Encore - DVDRip", "17 Ans Encore", 0),
    ("Cloud atlas vf", "Cloud atlas", 0),
    ("Madagascar(French)", "Madagascar", 0),
    ("Dikkenek(Version Longue)", "Dikkenek", 0),
    ("Cocktail ( Tom Cruise )", "Cocktail", 0),
    ("Vanilla.Sky.French.DVDRiP.By.SomeOne", "Vanilla Sky", 0),
    ("Equilibrium by someone for wawa mania", "Equilibrium", 0),
    ("American Pie 5_By_Zeus9_4WM", "American Pie 5", 0),
    ("Full Metal Jacket_up_by_b_babar_for_wawamania", "Full Metal Jacket", 0),
    ("Men in black 2 [site91.com]", "Men in black 2", 0),
    ("Welcome [2160p]", "Welcome", 0),
    ("Jason Bourne 2 - La mort dans la peau", "Jason Bourne 2 - La mort dans la peau", 0),
    ("Mr.and.Mrs.Smith", "Mr and Mrs Smith", 0),
    ("Il.etait.une.fois.", "Il etait une fois", 0),
    ("Un.Prophete.FRENCH.DVDRiP.CD2.XviD-X21", "Un Prophete", 0),
    # Nothing but tags, or nothing at all, stays as it is.
    ("web", "Web", 0),
    ("[1080p]", "1080p", 0),
    ("S.W.A.T", "S W A T", 0),
]  # fmt: skip


@pytest.mark.parametrize(("raw", "title", "year"), FILMS)
def test_a_release_name_says_a_title(raw, title, year):
    assert clean(raw) == (title, year)


@pytest.mark.parametrize(
    ("raw", "title"),
    [
        ("12.Monkeys.S01.1080p.BluRay.x265.HEVC.6CH-MRN", "12 Monkeys"),
        ("[ Torrent911.in ] The Mandalorian.S02.MULTI.1080p.WEB-DL.H264", "The Mandalorian"),
        ("Loki (2021) Season 1 S01 (1080p BluRay x265 HEVC 10bit EAC3 5.1)", "Loki"),
        ("[group] Death Note [1080p] [MULTI-AUDIO] [x265] [10bit]", "Death Note"),
        ("Naruto Kai Intégrale VOSTFR", "Naruto Kai"),
        ("Heavenly Delusion (Tengoku Daimakyou)", "Heavenly Delusion"),
        ("Stargate SG-1", "Stargate SG-1"),
        ("The Sandman - Season 2 - Volume 1", "The Sandman"),
        ("H saison2", "H"),
        ("S02", "S02"),
    ],
)  # fmt: skip
def test_a_folder_names_its_show(raw, title):
    assert clean_folder(raw).title == title


@pytest.mark.parametrize(
    ("a", "b"),
    [
        ("La Fievre Du Samedi Soir", "La Fièvre du samedi soir"),
        ("Mr and Mrs Smith", "Mr. & Mrs. Smith"),
        ("Hansel et Gretel", "Hansel & Gretel"),
        ("Men in black3", "Men in Black III"),
        ("Everybodys Fine", "Everybody's Fine"),
        ("Le Coeur Des Hommes 2", "Le Cœur des hommes 2"),
        ("L Honneur du dragon", "L'Honneur du dragon"),
    ],
)
def test_two_spellings_of_a_title_are_one(a, b):
    assert fold(a) == fold(b)


def test_a_sequel_is_not_the_film_before_it():
    assert len({fold(t) for t in ("Rocky", "Rocky II", "Rocky III", "Rocky IV")}) == 4


def test_a_tv_recording_says_what_was_on_and_when():
    stamped = recording("Un jour à la ferme 2025_12_08_16_37_00 - Les champignons")
    assert stamped == ("Un jour à la ferme", "Les champignons", "2025-12-08T16:37")
    box = recording("W9 - Seul sur Mars - 09-01-2025 21h12 02h37 (824)")
    assert box == ("Seul sur Mars", "", "2025-01-09T21:12")
    war = recording("France 2 - 1939-1945 - Et le monde bascule - 06-05-2025 20h52 02h20 (3)")  # fmt: skip
    assert war and war.name == "1939-1945 - Et le monde bascule"
    assert recording("Saga 01 - Épisode 2") is None


# --- a storage's files ----------------------------------------------------------- #


def file(path: str) -> DownloadedFile:
    """As the scan describes a video in no season's folder."""
    *dirs, name = path.split("/")
    stem = version_of(name.rsplit(".", 1)[0])[0]
    said = episode_of(stem)
    season, number, title = said or (0, 0, stem)
    series = dirs[-1] if said and dirs else stem
    return DownloadedFile(path, series, season, number, title, "other", "/".join(dirs), 1, 1.0)  # fmt: skip


def said(*paths: str) -> dict[str, tuple]:
    return {
        s.file.path.split("/")[-1]: (
            s.file.series,
            s.file.season,
            s.file.number,
            s.name,
        )
        for s in arrange(file(p) for p in paths)
    }


def test_a_folder_of_numbered_files_is_one_show():
    got = said(
        "Anime/Show Kai/Show Kai 01 - Un début.avi",
        "Anime/Show Kai/Show Kai 02 - La suite.avi",
        "Anime/Show Kai/Show Kai 03 - La fin.avi",
    )
    assert got["Show Kai 02 - La suite.avi"] == ("Show Kai", 1, 2, "Show Kai")


@pytest.mark.parametrize(
    "names",
    [
        ["01.Rebirth.1080p.multi.mkv", "Episode.02.Confrontation.1080p.mkv", "03.Dealings.1080p.mkv", "04.Pursuit.mkv", "05.Tactics.mkv", "06.Unraveling.mkv"],
        ["Ep. 1 - Une histoire.avi", "Ep. 2 - Une autre.avi", "Ep. 14 - La dernière.avi"],
        ["X Yabai - 068 - Le sourire - 1080p.mkv", "X Kaï - 069 - Le pays - 720p.mp4", "X Kaï - 070 - Le roi - 720p.mp4"],
        ["01.mkv", "02.mkv", "03.mkv"],
    ],
)  # fmt: skip
def test_ways_to_number_an_episode(names):
    got = arrange(file(f"Show/{n}") for n in names)
    assert {s.name for s in got if s.file.season == 1} == {"Show"}
    # One oddly named file in six stays a film; the rest are numbered.
    assert sum(s.file.season == 1 for s in got) >= len(names) - 1


def test_a_show_in_parts_is_one_show_numbered_through():
    paths = [f"Show/Saga {p:02} - Part/Show - {n:03} - Title.mkv" for p in (1, 2) for n in range(p * 10, p * 10 + 3)]  # fmt: skip
    got = arrange(map(file, paths))
    assert {(s.file.series, s.file.season) for s in got} == {("Show", 1)}
    assert {s.part for s in got} == {"Saga 01 - Part", "Saga 02 - Part"}
    assert [s.was for s in got][0] == ("Show - 010 - Title", 0, 0)


def test_parts_numbered_again_from_one_are_seasons():
    paths = [f"Show/Livre {p}/{n:02} - Title.mkv" for p in (1, 2) for n in (1, 2, 3)]
    got = {(s.file.season, s.file.number) for s in arrange(map(file, paths))}
    assert got == {(p, n) for p in (1, 2) for n in (1, 2, 3)}


def test_two_numbered_shows_side_by_side_stay_two():
    paths = [f"Anime/{show}/{n:02} - Title.mkv" for show in ("Abc", "Xyz") for n in (1, 2, 3)]  # fmt: skip
    assert {s.file.series for s in arrange(map(file, paths))} == {"Abc", "Xyz"}


def test_a_parent_with_a_film_beside_the_parts_is_not_the_show():
    paths = [f"Show/Saga {p}/{n:02} - T.mkv" for p in (1, 2) for n in (p * 3, p * 3 + 1, p * 3 + 2)]  # fmt: skip
    got = arrange(map(file, [*paths, "Show/The Movie.mkv"]))
    assert {s.file.series for s in got} == {"Saga 1", "Saga 2", "The Movie"}


@pytest.mark.parametrize(
    "names",
    [
        ["Saga 1 Le début 2001.mkv", "Saga 2 La suite 2002.mkv", "Saga 3 La fin 2004.mkv"],
        ["Saga 1 Le début.mkv", "Saga 2 La suite.mkv", "Saga 3 La fin.mkv"],
        ["01. Alpha (1999).mkv", "02. Beta (2003).mkv", "03. Gamma (2005).mkv"],
        ["The Matrix.mkv", "The Matrix Reloaded.mkv", "The Matrix Revolutions.mkv"],
        ["2012.mkv", "Alpha.mkv", "Beta.mkv", "Gamma.mkv"],
    ],
)  # fmt: skip
def test_films_in_a_folder_stay_films(names):
    assert all(s.file.season == 0 for s in arrange(file(f"Films/{n}") for n in names))


def test_a_season_said_by_the_folder():
    paths = [f"old/H saison2/2{n:02} Une histoire.avi" for n in (1, 2, 3)]
    got = arrange(map(file, paths))
    assert {(s.name, s.file.season, s.file.number) for s in got} == {("H", 2, n) for n in (1, 2, 3)}  # fmt: skip


def test_episodes_go_by_the_name_in_the_file_not_the_folder():
    got = said("SAS_Rogue Heros_S02/SAS.Rogue.Heroes.S02E01.FRENCH.mp4", "south_park/s1e1.mp4")  # fmt: skip
    assert got["SAS.Rogue.Heroes.S02E01.FRENCH.mp4"][3] == "SAS Rogue Heroes"
    assert got["SAS.Rogue.Heroes.S02E01.FRENCH.mp4"][0] == "SAS_Rogue Heros_S02"
    assert got["s1e1.mp4"][3] == "South park"


def test_two_shows_loose_in_one_folder_are_two():
    got = said("Bag/Alpha.S01E01.mkv", "Bag/Beta.S01E01.mkv")
    assert got["Alpha.S01E01.mkv"] == ("Alpha", 1, 1, "Alpha")
    assert got["Beta.S01E01.mkv"] == ("Beta", 1, 1, "Beta")


def test_recordings_of_one_programme_share_its_name_and_keep_their_key():
    paths = [f"rec/La ferme 2025_12_0{d}_16_37_00 - Sujet {d}.ts" for d in (1, 2, 3)]
    got = arrange(map(file, paths))
    assert {s.name for s in got} == {"La ferme"}
    assert all(s.file.season == 0 and s.was is None and s.recorded for s in got)
    episode = said("rec/6ter - Charmed (S08E20 - Le monde) - 01-12-2023 18h38 03h01 (620).m2ts")  # fmt: skip
    assert list(episode.values()) == [("Charmed", 8, 20, "Charmed")]


def test_a_large_library_is_read_fast():
    # shortcut: a wide limit, as this machine is shared; it is 130 ms for 3,400 files.
    files = [file(f"Show {i // 20}/Show {i // 20} - {i % 20:03} - Title.mkv") for i in range(4000)]  # fmt: skip
    arrange(files)
    start = time.perf_counter()
    arrange(files)
    assert time.perf_counter() - start < 3


def test_an_answer_is_kept_for_the_folder_that_holds_nothing_else():
    from sestudio.media_names import places

    show = {"TV/Show/S1/1.mkv", "TV/Show/S1/2.mkv", "TV/Show/S2/1.mkv"}
    others = {"TV/Else/1.mkv", "film.mkv"}
    assert places(show, show | others) == {"TV/Show/"}
    # Never the folder above it, even when the show is all there is in it.
    assert places(show, show) == {"TV/Show/"}
    # A show's only season says it for the seasons to come.
    one = {"TV/Show/Season 1/1.mkv", "TV/Show/Season 1/2.mkv"}
    assert places(one, one | others) == {"TV/Show/"}
    # Among other files, each file for itself; what is whole, as a folder.
    mixed = {"Mix/a.mkv", "Mix/b.mkv", "Mix/In/c.mkv"}
    assert places(mixed, mixed | {"Mix/z.mkv"}) == {"Mix/a.mkv", "Mix/b.mkv", "Mix/In/"}
    assert places({"A 1/x.mkv", "A 2/x.mkv"}, others) == {"A 1/", "A 2/"}
    assert places({"Alone/x.mkv"}, {"Alone/x.mkv"}) == {"Alone/x.mkv"}
