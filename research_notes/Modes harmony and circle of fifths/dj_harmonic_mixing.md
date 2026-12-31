# Harmonic mixing for DJs and computational music-compatibility systems

Research notes, 2026-11-14. Some primary PDFs could not be fetched: Faraldo's PhD thesis (over 10 MB, then an HTML redirect), the Gebhardt et al. 2016 full text (MDPI returned 403, and the TUM and INESC pages blocked automated access), the Euromac 2017 abstract (host down) and the Springer ECIR 2016 chapter (behind a login). Claims from those papers come from abstracts or search snippets only and are marked "(abstract/snippet only)".

## 1. Camelot / Open Key rules, their circle-of-fifths mapping, and their limits

### Takeaway
Camelot gives each of the 24 major/minor keys a number from 1 to 12 and a letter (A = minor, B = major). Moving ±1 in number is a step around the circle of fifths. Swapping A↔B at the same number moves to the relative key, which uses the same 7 notes. Mixed In Key's official "creative" moves are +2 ("Energy Boost") and −5 ("Armin van Buuren"). +7 is a community extension. The system knows only major and minor, so modes, pentatonic tracks and ambiguous tonality all get forced into one of 24 labels.

### Cited Findings
- Basic harmonic mix: from 8A you can go to 8A, 7A, 9A or 8B (same number, ±1, or switch the letter) — [Digital DJ Pool](https://digitaldjpool.com/blog/harmonic-mixing-camelot-wheel/); [Mixed In Key Energy Boost tutorial](https://mixedinkey.com/?p=188) calls the "−1, 0, +1 mix" the basic harmonic mix to learn first.
- Energy Boost (+2): mix into the key two numbers higher on the same letter (5A→7A, 8A→10A). MIK says to use it "every 20-30 minutes, but not ALL the time" and warns that doing it too often will "overwhelm your audience" — [Mixed In Key](https://mixedinkey.com/?p=188).
- "Armin van Buuren variation" (−5): 8A→3A or 12A→7A. MIK says Armin van Buuren and Skrillex use it, and suggests pairing it with a rise in MIK Energy Level — [Mixed In Key](https://mixedinkey.com/?p=188).
- MIK presents Energy Boost, the Jaws Mix, the Pay Attention Mix and Power Block mixing as creative tools rather than default transitions, and tells DJs to listen to each transition before trusting the change — [Mixed In Key: change energy with Camelot wheel](https://mixedinkey.com/workflows/change-energy-with-camelot-wheel/); [Advanced Harmonic Mixing Techniques](https://mixedinkey.com/Book/Use-Advanced-Harmonic-Mixing-Techniques/).
- +7 jumps (for example 8A→3A) appear in third-party guides as "energy boost / drop" moves. Those guides admit the moves "aren't strictly harmonic". MIK's official pages do not describe +7. One DJ forum notes that +7 twice (+14) wraps round to +2 — [DEV Community Camelot guide](https://dev.to/birrings/camelot-wheel-for-developers-harmonic-mixing-without-the-music-theory-phd-21i8); [DJTechTools forum](https://forum.djtechtools.com/t/tricks-to-using-the-camelot-wheel-please-read/65155).
- The first computational harmonic-mixing methods came from industry and used key distance on the Camelot wheel or circle of fifths. Maçãs et al. call this a "large-scale" indicator: it keeps tonal stability by preferring "the same or a related diatonic key pitch set", but it says nothing about local, beat-level consonance — [Maçãs, Rodrigues, Bernardes, Machado 2018, MixMash visualisation](https://cdv.dei.uc.pt/wp-content/uploads/2020/03/macas2018c.pdf).
- Consumer key tools report a Dorian track as its nearest major or minor key (D Dorian becomes D minor or C major, whichever fits better). This is a secondary source and is illustrative only — [Signalkey: modes explained](https://www.signalkey.io/learn/modes-explained).

### Inferences
- Camelot's distance metric matches the shared-note count of the parent diatonic sets. Same number or A↔B: 7/7 notes shared. ±1: 6/7 notes. ±2: 5/7 notes. +7 is a semitone up the chromatic scale (7 fifths = 1 semitone mod 12), which shares only 2/7 notes. So +7 is a planned clash, and is safe only when the outgoing track has thinned out tonally. The app's 7/6/≤5 scoring reproduces Camelot's "safe" set exactly and labels Energy Boost (+2 = 5/7) as a clash, which agrees with MIK's own advice to use it sparingly. (These counts follow from the circle of fifths. They are not taken from a cited source.)
- "Relative keys are equal" (8A = 8B in pitch content) is accurate about pitch sets. It is not accurate about tonal centre. Going from A-minor-centred to C-major-centred material is a change of tonic and brightness that Camelot cannot represent. The app's tonic + mode + brightness model fills that gap.

### Gaps
- I found no primary source for "Mark Davis invented the Camelot wheel". The MIK page I fetched does not name a creator. I did not fetch the Traktor "Open Key" (1d–12m) documentation. Both are well-known industry facts, but these notes do not source them.
- I did not find "diagonal moves" (for example 8A→9B) documented on an official MIK page I could fetch.

## 2. Key detection accuracy in electronic music

### Takeaway
On the GiantSteps EDM key set, commercial tools did better than general-purpose academic extractors in 2015: Rekordbox 71.9% correct, Mixed In Key 67.2%, KeyFinder 45.4%, QM 39.4%, Essentia 30.5%. That set is biased toward tracks Beatport got wrong. The best genre-agnostic CNN (Korzeniowski & Widmer 2018) gets 67.9% correct, 74.6 weighted, on GiantSteps. Even then, about 19% of errors fall in the fifth or relative categories and about 13% are "other" (unrelated) keys. Expect roughly 1 in 3 EDM key labels to be wrong, and expect about half of the wrong ones to still land on a Camelot neighbour.

### Cited Findings
- MIREX weighted score: w = r_c + 0.5·r_fifth + 0.3·r_relative + 0.2·r_parallel. "Other" errors get 0 and are "the most severe errors" — [Korzeniowski & Widmer 2018, ISMIR](https://arxiv.org/abs/1808.05340).
- GiantSteps Key dataset: 604 two-minute Beatport excerpts. The labels come from user corrections of wrong Beatport key tags on a Beatport forum, plus expert annotations. 84.8% of the set is minor. The most frequent keys are Fm (12.0%), then Cm and Gm. 57% of excerpts are house styles. Drum-and-bass: 38 tracks, 81.6% minor, most often Gm (28.9%). Dubstep: 22 tracks, 90.9% minor, most often Fm (22.7%) — [Knees, Faraldo, Herrera, Vogl, Böck, Hörschläger, Le Goff 2015, ISMIR](http://mtg.upf.edu/system/files/publications/246_Paper.pdf).
- Benchmark (Table 5, % correct / fifth / relative / parallel / other / weighted) — [Knees et al. 2015](http://mtg.upf.edu/system/files/publications/246_Paper.pdf):
  - Rekordbox: 71.85 / 10.10 / 3.97 / 7.28 / 6.79 / 79.55
  - Mixed In Key: 67.22 / 9.27 / 5.63 / 5.30 / 12.58 / 74.60
  - KeyFinder: 45.36 / 20.69 / 6.79 / 7.78 / 19.37 / 59.30
  - QM-Key: 39.40 / 16.89 / 13.41 / 5.13 / 25.17 / 52.90
  - Beatport tags (baseline, biased because the set was built from Beatport errors): 29.14 / 21.52 / 8.77 / 19.20 / 21.36 / 46.37
  - Essentia: 30.46 / 17.55 / 11.09 / 11.42 / 29.47 / 44.85
- The authors note the set "is biased towards examples that are hard to classify specifically for the Beatport algorithms". Their conclusions: commercial algorithms are "likely optimized for EDM", and the results "challenge the stereotypical view on EDM as being 'trivial cases'" — [Knees et al. 2015](http://mtg.upf.edu/system/files/publications/246_Paper.pdf).
- Korzeniowski & Widmer's all-convolutional CNN (AllConv), trained across genres, on GiantSteps: 74.6 weighted, 67.9 correct, 7.0 fifth, 8.1 relative, 4.1 parallel, 12.9 other. The previous CNN (CK1) scored 74.3 weighted. On the KeyFinder set: 76.1 weighted (bgate/KeyFinder 72.4). On Billboard pop: 85.1. On classical: 96.6. The authors state that key templates differ by genre and favour one mode over the other, and that local-key models "need to consider the harmonic coherence of the whole piece" — [Korzeniowski & Widmer 2018](https://arxiv.org/abs/1808.05340).
- Faraldo et al. built a template-based EDM key method with new key profiles and two pre-processing stages, and report improvements on independent pop and EDM sets (abstract/snippet only; no numbers retrieved) — [Faraldo, Gómez, Jordà, Herrera 2016, "Key Estimation in Electronic Dance Music", ECIR](https://recercat.cat/handle/10230/33060). A 2017 multi-profile follow-up was evaluated on three EDM datasets against academic and commercial systems (abstract only) — [Faraldo et al. 2017, AES, "A multi-profile method for key estimation in EDM"](https://repositori.upf.edu/items/cbc3155d-661b-46fd-9120-7054f57cbbfb/full).
- GiantSteps+ key: the same 600-odd Beatport excerpts with labels revised by Faraldo — [mirdata giantsteps_key loader](https://mirdata.readthedocs.io/en/stable/_modules/mirdata/datasets/giantsteps_key.html).
- Essentia's key algorithm "will report major modes (which are poorly represented in EDM) as minor" when its EDM profiles are used (search snippet) — [Essentia Key reference](https://essentia.upf.edu/reference/std_Key.html).

### Inferences
- About 20–35% of all EDM labels (5–10% fifth plus 4–13% relative/parallel, depending on tool) are "near" errors. A wrong Camelot label therefore often still lands on a Camelot-compatible key, which partly explains why Camelot works well enough in practice despite about 30% label error. A note-set model like the app's inherits this tolerance: a fifth error flips one note (6/7 still shared), and a relative error flips none.
- "Other" errors are 7–13% for the best systems and about 20–30% for open-source extractors (Essentia, QM, KeyFinder), and they are what cause real clashes. If the app's detector descends from librosa/Essentia-style chroma templates, its error profile probably looks more like the open-source rows than the Rekordbox/MIK rows.
- Because these benchmarks score only 24 classes, they cannot show how often a Phrygian track is called "the relative major" or "a fifth away". Phrygian on E shares its notes with C major and A minor, so a 24-class detector reports it as A minor (scored as a "relative" or "fifth" error against an E-minor label) or as E minor (scored as correct, with the mode lost).

### Gaps
- I could not retrieve Faraldo's thesis tables, so I have no accuracy figures for the edmkey methods or for later Rekordbox 5/6, Traktor or MIK 10 versions. I found no 2020–2026 independent benchmark of commercial DJ key detectors.
- I found no published rate of "Phrygian read as relative major" in EDM. It cannot be measured on 24-class ground truth.

## 3. Mode detection beyond major/minor in pop and EDM

### Takeaway
The only substantial EDM-specific work I found is from Faraldo, Herrera and Jordà (UPF MTG). They report frequent non-major/minor modal variants, Phrygian in particular, and find that pitch-class sets of 6 or fewer notes are more common in EDM than full 7-note scales. Faraldo argues for open-ended key labels that cover modal and ambivalent tonality. I found no validated modal classifier for EDM.

### Cited Findings
- Faraldo, Herrera & Jordà (Euromac 2017, extended abstract): "we often observed modal variants other than the traditional major and minor scales, with a notable presence of the phrygian. However, pitch-class sets with 6 or less notes are found more frequently than the traditional heptatonic scales" (snippet only; full text unavailable) — [Euromac 2017 postprint](https://creaa.unistra.fr/websites/gream/Activites/Euromac_2017_-_Postprint_-_Extended_abstract_-_FARALDO_Angel_-_HERRERA_Parfecto_-_JORDA_Sergi.pdf).
- Faraldo's PhD thesis (UPF 2017, Zenodo 2018) uses a corpus of over 2,000 EDM excerpts and argues that standard methods rest on a binary major/minor model "which might not accommodate popular music styles". He proposes "more open-ended key labels, accounting for other modal practises and ambivalent tonal configurations" (abstract/snippet only) — [Faraldo PhD thesis, Zenodo](https://zenodo.org/records/1154586).
- Very sparse tracks (for example a bass line alone) can have a clear tonic but no sense of mode (secondary source) — [Signalkey: modes explained](https://www.signalkey.io/learn/modes-explained).
- Korzeniowski & Widmer note that key templates are genre-dependent and favour one mode. EDM's 84.8% minor share is one example of that bias — [Korzeniowski & Widmer 2018](https://arxiv.org/abs/1808.05340); [Knees et al. 2015](http://mtg.upf.edu/system/files/publications/246_Paper.pdf).
- A 2026 arXiv paper classifies modes (Dorian, Mixolydian, minor pentatonic, major, minor) from pitch-class histograms using the 3rd and the 6th and 7th degrees. It uses folk tunes (TheSession), not EDM (snippet only) — [arXiv 2607.12673](https://arxiv.org/pdf/2607.12673).

### Inferences
- The app finds Aeolian, Phrygian and harmonic minor on neurofunk and is unsure because the 2nd and 6th degrees are quiet. That matches Faraldo's finding that many EDM tracks use 6 or fewer pitch classes. The ambiguity is probably a property of the music, not a detector bug. When the ♭2/2 or ♭6/6 degrees are absent, the honest output is a pitch-class subset (for example a 5-note frame {1, ♭3, 4, 5, ♭7}) that fits several modes, not a forced 7-note mode.
- Suggested change: score compatibility on the observed salient pitch-class set, weighted by salience, rather than on the inferred 7-note scale. Treat the unheard degrees as "free" (they cannot clash) instead of guessing them. Two tracks that share a confident {1, ♭3, 4, 5, ♭7} core but differ on an inaudible 2nd degree should count as near-pivots, not 6/7.
- Confidence could come from the salience margin between the competing degree variants (for example ♭2 vs 2 energy relative to the tonic), measured mostly in sections with sustained pads or leads rather than drum and bass-only sections. Per-section rather than whole-track estimation fits Korzeniowski's point about local versus global key.

### Gaps
- I found no published Phrygian, Dorian or Aeolian frequencies for dubstep, DnB or house specifically, beyond Faraldo's qualitative "notable presence of the phrygian". The "Dorian in house" claim is common DJ lore with no source here.
- I could not confirm whether Faraldo's thesis dataset includes public modal labels. One search summary said so, but I could not verify it.

## 4. Academic mashup and mix compatibility systems

### Takeaway
Research has moved from key labels to signal-level measures. AutoMashUpper (2013/2014) scores chroma similarity under pitch shift, plus rhythm and spectral balance. Gebhardt, Davies & Seeber (2015/2016) score psychoacoustic roughness and pitch commonality over ±6 semitones and found listeners preferred them over a commercial key-based tool. Bernardes, Davies & Guedes (2017) combine local consonance with large-scale key affinity in the Tonal Interval Space, and MixMash (2018) puts that method in an interface. Analyses of real DJ sets show DJs rarely transpose tracks. I found no study that measures how often DJs follow Camelot rules.

### Cited Findings
- **AutoMashUpper** (Davies, Hamel, Yoshii, Goto; ISMIR 2013, IEEE/ACM TASLP 2014): splits a song into phrase-level sections and scores candidates by "mashability". The score combines harmonic compatibility (chroma similarity, allowing semitone pitch shifts), rhythmic compatibility and spectral balance. A listening test checked mashability against user enjoyment — [ISMIR 2013](https://archives.ismir.net/ismir2013/paper/000077.pdf); [TASLP 2014](https://staff.aist.go.jp/m.goto/PAPER/IEEETASLP201412davies.pdf).
- **Gebhardt, Davies & Seeber** ("Harmonic mixing based on roughness and pitch commonality", DAFx-15; "Psychoacoustic approaches for harmonic music mixing", Applied Sciences 6(5):123, 2016): extract spectral partials from both tracks. Shift one track by ±6 semitones in 1/8-semitone steps and score each frame's consonance with a modified Hutchinson–Knopoff roughness model plus Terhardt-based pitch commonality. In DAFx-15, listeners preferred the most consonant alignments over those suggested by an existing commercial DJ-mixing system. The 2016 listening test with musically trained participants found that "sensory roughness computed from a small number of partials in each of the musical audio signals constitutes a reliable indicator to yield maximum perceptual consonance and pleasantness ratings" (abstract only) — [DAFx archive](https://dafx.de/paper-archive/details/VVCYuTXWkEB3l4VKeUZ0-A); [Applied Sciences 2016 (INESC TEC record)](https://repositorio.inesctec.pt/handle/123456789/3896); [MDPI](https://mdpi.com/138694).
- **Four families of harmonic-mixing methods** (Maçãs et al. 2018): key affinity (Camelot/circle of fifths), chroma-vector similarity (AutoMashUpper), sensory-dissonance minimisation (Gebhardt), and hybrid/hierarchical models (Bernardes). The first three each use a single attribute. Chroma and dissonance methods "privilege local alignments at the time scale of beat durations, over large-scale harmonic structure" — [Maçãs et al. 2018](https://cdv.dei.uc.pt/wp-content/uploads/2020/03/macas2018c.pdf).
- **Hierarchical harmonic mixing** (Bernardes, Davies, Guedes; CMMR 2017, LNCS 11265, pp. 151–170): two compatibility measures, both computed in the 12-D Tonal Interval Space (a weighted DFT of chroma). Small-scale compatibility S combines perceptual relatedness distance with the dissonance of the combined audio (minimised, following Gebhardt). Large-scale compatibility L is the distance to the 24 major/minor key locations — [Maçãs et al. 2018](https://cdv.dei.uc.pt/wp-content/uploads/2020/03/macas2018c.pdf); [researchr record](https://researchr.org/publication/BernardesDG17-0/reviews).
- **MixMash** (Maçãs, Rodrigues, Bernardes, Machado 2018) shows tracks and the 24 keys as nodes in a force-directed graph weighted by S and L, and adds rhythmic, spectral and timbral descriptors — [Maçãs et al. 2018](https://cdv.dei.uc.pt/wp-content/uploads/2020/03/macas2018c.pdf). A later Mixmash-AIS version for loops validated its objective function against user enjoyment in a perceptual test (search snippet only) — [Bernardes software page](https://sites.google.com/site/bernardes7/software).
- **Real DJ mixes** (Kim, Choi, Sacks, Yang, Nam; ISMIR 2020): 1,557 mixes from 1001Tracklists, 13,728 unique tracks, 24,202 played tracks, 20,765 transitions, mostly house and trance. Only 2.5% of played tracks were transposed, and 94.3% of those by one semitone. 86.1% were tempo-adjusted by less than 5%, 94.5% by less than 10%. Transition lengths peak at multiples of 32 beats. The authors infer DJs mostly leave master tempo (keylock) on. The paper does not analyse key relationships between consecutive tracks. Chroma alignment worked poorly for drum- and ambience-heavy techno — [Kim et al. 2020](https://arxiv.org/abs/2008.10267).
- A 2024 TU Wien thesis on rule-based fully automatic DJ mixing ("Mosaikbox") exists (not read) — [Sowula 2024](https://repositum.tuwien.at/bitstream/20.500.12708/212628/1/Sowula-2024-Mosaikbox%20Improving%20Fully%20Automatic%20DJ%20Mixing%20Through%20Rule-ba...-vor.pdf).

### Inferences
- Kim et al. show that DJs barely transpose, so harmonic matching in practice is done by choosing tracks, not by pitch-shifting them. A set-building app that ranks by compatibility is therefore working on the step that matters.
- No large-scale study I found measured how often DJs pick Camelot-adjacent keys. That figure could be computed from Kim et al.'s public alignments plus a key detector.

### Gaps
- I could not get the numeric listening-test results (participant count, effect sizes) for Gebhardt 2016 or Bernardes 2017. I also do not know which commercial system Gebhardt compared against; it is probably Mixed In Key, but that is unconfirmed.

## 5. Does harmonic compatibility measurably matter to listeners?

### Takeaway
The only direct listening evidence I found is from the mashup and mixing systems themselves. Gebhardt et al. found that consonance-maximised alignments were preferred over a commercial key-based tool, and that roughness predicts pleasantness. AutoMashUpper and Mixmash-AIS checked their scores against user enjoyment. I found no controlled study of in-key versus clashing DJ transitions in real club or set context, with or without Camelot.

### Cited Findings
- Roughness from a few partials per track reliably predicts the highest perceived consonance and pleasantness (musically trained listeners) — [Gebhardt et al. 2016](https://repositorio.inesctec.pt/handle/123456789/3896).
- Consonance-maximised alignments were preferred over those suggested by a commercial DJ-mixing system — [Gebhardt et al. DAFx-15](https://dafx.de/paper-archive/details/VVCYuTXWkEB3l4VKeUZ0-A).
- AutoMashUpper's listening test checked mashability against enjoyment — [Davies et al. 2014](https://staff.aist.go.jp/m.goto/PAPER/IEEETASLP201412davies.pdf).
- Practitioner view: key clashes matter only when tonal content overlaps during the transition (snippet summary) — [DEV Community Camelot guide](https://dev.to/birrings/camelot-wheel-for-developers-harmonic-mixing-without-the-music-theory-phd-21i8).

### Inferences
- The evidence supports scoring the overlap region rather than whole-track keys. A clash between two drum-and-bass-only sections is inaudible, while a clash between two sustained pads is not. For neurofunk, where intros and outros are often drums plus a reese bass, the bass's pitch content dominates the overlap, so it should get the most weight.

### Gaps
- I found no listener study that compares Camelot-compatible and incompatible transitions in DJ sets, and none that targets DnB, dubstep or ambient.

## 6. Tempo/pitch shifting: keylock versus vinyl mode

### Takeaway
With keylock (master tempo) on, tempo changes leave the key unchanged. Without it, the pitch moves by 12·log2(tempo ratio) semitones, so about ±6% equals ±1 semitone, which is ±7 Camelot steps. Real DJs keep keylock on, adjust tempo by less than 5% in 86% of cases, and transpose only 2.5% of tracks, almost always by one semitone.

### Cited Findings
- 2.5% of played tracks were transposed, and 94.3% of those by one semitone. Tempo adjustment was under 5% for 86.1% of tracks. The authors infer master-tempo/keylock is usually on — [Kim et al. 2020](https://arxiv.org/abs/2008.10267).
- AutoMashUpper and Gebhardt et al. both search over pitch shifts (semitone steps in AutoMashUpper; 1/8-semitone steps over ±6 semitones in Gebhardt) to find the most compatible transposition — [Davies et al. 2014](https://staff.aist.go.jp/m.goto/PAPER/IEEETASLP201412davies.pdf); [Gebhardt et al. 2015](https://dafx.de/paper-archive/details/VVCYuTXWkEB3l4VKeUZ0-A).

### Inferences
- The arithmetic: 12·log2(1.06) ≈ 1.01 semitones. A +1 semitone shift is +7 on Camelot (8A→3A), and −1 semitone is −7 (equal to +5). This is why the +7 "energy" move matches the semitone lift DJs get by nudging the pitch fader up about 6% in vinyl mode. The one-semitone transpositions Kim et al. found are probably such cases or deliberate key-shift-to-match moves. In the app's note-set model, transposing a 7-note set by one semitone keeps 2/7 notes, and by a fifth keeps 6/7. A "transpose to fit" search over ±1–2 semitones, as AutoMashUpper and Gebhardt do, would surface partners that are otherwise ≤5/7.
- DnB at 170–175 BPM is rarely mixed with tracks more than a few percent away, so in vinyl mode the shift is a fraction of a semitone. That is detuning, which raises roughness, rather than a clean key change. This is one more argument for roughness-based scoring with continuous pitch.

### Gaps
- I did not fetch Rekordbox or Traktor manual pages for their keylock and key-shift features (for example Traktor's key adjust and Rekordbox's key sync). They are not cited here.

## Summary of implications for the app (inferences)
- Keep the shared-note score. It is equivalent to Camelot's safe set, and since near errors (fifth, relative and parallel together, about 20% of labels for the best tools on GiantSteps) cost at most one note, it degrades gracefully under detector error.
- Weight notes by salience (chroma energy, or as in Gebhardt and Bernardes, roughness from the top few partials) instead of a binary 7-note set. Treat inaudible degrees as unknown rather than guessing them. Faraldo's finding that 6-or-fewer-note sets are common in EDM supports this.
- Score the overlap sections (outro A plus intro B), not whole tracks. Add a roughness term (modified Hutchinson–Knopoff over a few partials) as the local measure, and keep the note-set and tonic score as the large-scale measure, as in Bernardes's hierarchical method.
- Expose confidence. Abstain from mode labels when the ♭2/2 or ♭6/6 evidence is weak, and show a subset or frame instead.
- Possible validation: Kim et al.'s dataset (public code and alignments) could show whether real house and trance DJs follow note-set adjacency more often than chance.
