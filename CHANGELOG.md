# Changelog

## [1.45.0](https://github.com/DSestu/sestudio/compare/v1.44.0...v1.45.0) (2027-01-02)


### New features

* **watch:** full screen holds from a video to its Up next ([#935](https://github.com/DSestu/sestudio/issues/935)) ([e52ed47](https://github.com/DSestu/sestudio/commit/e52ed47d27ae81d07b5a0d6d4d365c56613396b0))


### Bug fixes

* **player:** another video starts at its own place, not where the last one was ([#937](https://github.com/DSestu/sestudio/issues/937)) ([135dae1](https://github.com/DSestu/sestudio/commit/135dae1a3e424820b8e3da126073e35242f5f6b4))

## [1.44.0](https://github.com/DSestu/sestudio/compare/v1.43.0...v1.44.0) (2027-01-01)


### New features

* **activity:** one row per stream, a channel filter, a grid view and undo ([#918](https://github.com/DSestu/sestudio/issues/918)) ([f7335b7](https://github.com/DSestu/sestudio/commit/f7335b7de5d0d5a8407c0da9a606a04c80e988a2))
* **library:** a page of its own for Watching, Watchlist and Favourites ([#931](https://github.com/DSestu/sestudio/issues/931)) ([6a9aa72](https://github.com/DSestu/sestudio/commit/6a9aa726f744b7f4930957708042c6313bdc20ba))
* **library:** local titles play their frames on the Watchlist's posters too ([#933](https://github.com/DSestu/sestudio/issues/933)) ([3a7af09](https://github.com/DSestu/sestudio/commit/3a7af09186e8e6fdf84c9241ad116258ad40dc89))
* **library:** TMDB scores on Watching, and local videos play their frames ([#932](https://github.com/DSestu/sestudio/issues/932)) ([308845e](https://github.com/DSestu/sestudio/commit/308845ee1ffd3715981f7f40fcd95c62fb6ec7a6))
* **private:** private mode locks after 5 minutes in the background ([#912](https://github.com/DSestu/sestudio/issues/912)) ([509b2dd](https://github.com/DSestu/sestudio/commit/509b2dd8d4ce4f68cebb3cb53423146a6985bb5c))
* **voices:** leave lines already in the dub's language to the actor ([#906](https://github.com/DSestu/sestudio/issues/906)) ([96155d3](https://github.com/DSestu/sestudio/commit/96155d387b01e86658af60667462fa3bb93d2a90))
* **watch:** a YouTube channel's side list mixes in popular and older videos ([#914](https://github.com/DSestu/sestudio/issues/914)) ([9a5de7f](https://github.com/DSestu/sestudio/commit/9a5de7f3a48206d79993245fcc67cd87ff008ea1))
* **watch:** what else to watch sits beside a video, in one list with labels ([#922](https://github.com/DSestu/sestudio/issues/922)) ([38ac17f](https://github.com/DSestu/sestudio/commit/38ac17fee9e2289da30fb0c1bde48675ab20c8ed))
* **youtube:** Discover, a channel and a video lead to each other ([#917](https://github.com/DSestu/sestudio/issues/917)) ([758e5ad](https://github.com/DSestu/sestudio/commit/758e5adde10e0e2a4473cb2e61a3f85286601a05))


### Bug fixes

* **activity:** the filter bar can be clicked again ([#920](https://github.com/DSestu/sestudio/issues/920)) ([9f55ffe](https://github.com/DSestu/sestudio/commit/9f55ffe35a85fb2c6ab468b2f8028bfd054ab1dd))
* **activity:** the whole row or card can be clicked ([#919](https://github.com/DSestu/sestudio/issues/919)) ([122a94e](https://github.com/DSestu/sestudio/commit/122a94e90e643199d9f0771ce2ef0b0ddc05796e))
* **ai-frames:** small movements are drawn, not frozen and then jumped ([#921](https://github.com/DSestu/sestudio/issues/921)) ([cb05d6d](https://github.com/DSestu/sestudio/commit/cb05d6d893d366a9bb623f2071963f7215b39bbe))
* **bflix:** a film starts at once, its subtitles follow ([#930](https://github.com/DSestu/sestudio/issues/930)) ([88d230c](https://github.com/DSestu/sestudio/commit/88d230c48182c6a80cf769b5ed56c7d6193db649))
* **bflix:** films play again, video segments named .txt are no longer read as playlists ([#923](https://github.com/DSestu/sestudio/issues/923)) ([b24fd58](https://github.com/DSestu/sestudio/commit/b24fd581dc1af04115048f1fe8f7b9d83d95d446))
* **build:** install missing frontend packages on Windows ([#908](https://github.com/DSestu/sestudio/issues/908)) ([5f1f8c6](https://github.com/DSestu/sestudio/commit/5f1f8c604337c9ba6ceb0305143439d801ca1ca2))
* **flows:** an unasked transposition is a last resort again, and older specs match the app ([#928](https://github.com/DSestu/sestudio/issues/928)) ([b4baf54](https://github.com/DSestu/sestudio/commit/b4baf547e25b02246af33efc7776212b85e6d07f))
* **library:** unticking the last title leaves selection mode ([#926](https://github.com/DSestu/sestudio/issues/926)) ([1e8832a](https://github.com/DSestu/sestudio/commit/1e8832a6d1164463a0212c71bdfcdb29b2bb4d72))
* **media:** a folder plays in the order it is listed in ([#929](https://github.com/DSestu/sestudio/issues/929)) ([74f5c54](https://github.com/DSestu/sestudio/commit/74f5c54b856c997f318795b322db12ca2c5280b5))
* **media:** unticking the last file leaves selection mode ([#925](https://github.com/DSestu/sestudio/issues/925)) ([0de8982](https://github.com/DSestu/sestudio/commit/0de898245c0ff492e78871409afd9ec0d9c306b2))
* **nav:** the search bar no longer slides 8px before it sticks ([#916](https://github.com/DSestu/sestudio/issues/916)) ([7936833](https://github.com/DSestu/sestudio/commit/793683382e1211dcbc4be0ad9710d90de0f1333d))
* **private:** a playing video holds off the 30-minute lock ([#915](https://github.com/DSestu/sestudio/issues/915)) ([b8f6235](https://github.com/DSestu/sestudio/commit/b8f62351b55a097ed68112138ed772472d433dc1))
* **private:** a refresh stays in private mode, closing the page ends it ([#911](https://github.com/DSestu/sestudio/issues/911)) ([d834134](https://github.com/DSestu/sestudio/commit/d8341341a3a30bef64ca67b5b3f4779049d39178))
* **private:** the lock no longer waits for the browser's cache to be wiped ([#910](https://github.com/DSestu/sestudio/issues/910)) ([ff42f5e](https://github.com/DSestu/sestudio/commit/ff42f5e1d7b1cdc961781b4dfc84f069e34bc2d4))
* **stream:** a lower quality no longer jumps every six seconds on NVIDIA ([#913](https://github.com/DSestu/sestudio/issues/913)) ([d7705a1](https://github.com/DSestu/sestudio/commit/d7705a1ec60b5f163f3a703f4e6a3558da11fbc5))
* **watch:** a video's Up next starts by itself ([#934](https://github.com/DSestu/sestudio/issues/934)) ([42a6948](https://github.com/DSestu/sestudio/commit/42a6948056105b78d4c4979555f42633d87fb341))
* **watch:** downloaded titles play when their site page is gone ([#909](https://github.com/DSestu/sestudio/issues/909)) ([7df3254](https://github.com/DSestu/sestudio/commit/7df32545d21e080d5aaff4cca52a15a1a440159d))


### Documentation

* harmony theory and modes research, plus the Android sans-serif font ([#927](https://github.com/DSestu/sestudio/issues/927)) ([ed70865](https://github.com/DSestu/sestudio/commit/ed70865309e10270ba20c3ddc24d5d8269651f7e))
* remove finished plans, old research and unused dmux hooks ([#924](https://github.com/DSestu/sestudio/issues/924)) ([9656163](https://github.com/DSestu/sestudio/commit/965616398ff8e0d998e8ef05e59b75b32aec6084))

## [1.43.0](https://github.com/DSestu/sestudio/compare/v1.42.0...v1.43.0) (2026-12-28)


### New features

* **player:** slow motion, with the AI frames drawn for the speed ([#904](https://github.com/DSestu/sestudio/issues/904)) ([5c82841](https://github.com/DSestu/sestudio/commit/5c82841e27401d9c03f996b0e800da6535300902))
* **player:** video always plays at 1x, with no speed control ([#902](https://github.com/DSestu/sestudio/issues/902)) ([23fdd26](https://github.com/DSestu/sestudio/commit/23fdd2631a8eb32fc701fc9821410135034ef17c))
* **storage:** open a Freebox in another home, and a new README ([#905](https://github.com/DSestu/sestudio/issues/905)) ([0b69081](https://github.com/DSestu/sestudio/commit/0b69081e3187427a45ac086b3f9cb51f524c0e68))

## [1.42.0](https://github.com/DSestu/sestudio/compare/v1.41.0...v1.42.0) (2026-12-28)


### New features

* **private:** locking leaves private mode at once, under a big lock ([#899](https://github.com/DSestu/sestudio/issues/899)) ([2d81e54](https://github.com/DSestu/sestudio/commit/2d81e54c9139b025cb09b4f24ed10c378c23cac5))


### Bug fixes

* **voices:** shapes in fansub subtitles no longer stop a dub or show as text ([#901](https://github.com/DSestu/sestudio/issues/901)) ([287bed9](https://github.com/DSestu/sestudio/commit/287bed9a1b583ae6a068c377bb236bb0531cf077))

## [1.41.0](https://github.com/DSestu/sestudio/compare/v1.40.0...v1.41.0) (2026-12-27)


### New features

* **player:** AI subtitles, magnet tabs, AI during a pause, a smaller timeline and a new audio player ([#893](https://github.com/DSestu/sestudio/issues/893)) ([e4023e1](https://github.com/DSestu/sestudio/commit/e4023e119798d120d981ee18ffbe5613fee33e7e))
* **settings:** smooth repeated frames, Off, 4 or 8, in Settings only ([#898](https://github.com/DSestu/sestudio/issues/898)) ([c42bb07](https://github.com/DSestu/sestudio/commit/c42bb079a542f13335d7e5df713993b2179288c9))
* **settings:** Video and Music storage drag like every other tab row ([#894](https://github.com/DSestu/sestudio/issues/894)) ([850829a](https://github.com/DSestu/sestudio/commit/850829a3f5c8807f8c531e6b9201fbd6b5071a3d))


### Bug fixes

* **media:** Back returns to where the page was left, and a button goes to the top ([#890](https://github.com/DSestu/sestudio/issues/890)) ([8c06003](https://github.com/DSestu/sestudio/commit/8c060030079ba01ddf5c327cb71516ac4503c02b))
* **phone:** the playing strip and panels stop below the top bar ([#892](https://github.com/DSestu/sestudio/issues/892)) ([203016f](https://github.com/DSestu/sestudio/commit/203016fb2a7af21de9d026d23132925a6fcf8e91))
* **player:** fullscreen turns with the phone instead of locking to landscape ([#895](https://github.com/DSestu/sestudio/issues/895)) ([4c5c433](https://github.com/DSestu/sestudio/commit/4c5c433b0da6ca27632a590816e731eebdb176a3))
* **player:** the AI light's ring plays in full when AI frames come on in a pause ([#896](https://github.com/DSestu/sestudio/issues/896)) ([b96afd5](https://github.com/DSestu/sestudio/commit/b96afd5ed4750daf760e3076b2b4604444ab8c75))


### Performance improvements

* **voices:** a dub keeps up better, and YouTube's own captions give its words ([#897](https://github.com/DSestu/sestudio/issues/897)) ([f1df1f5](https://github.com/DSestu/sestudio/commit/f1df1f592859f6c8cfb5408ff230012296346f8f))

## [1.40.0](https://github.com/DSestu/sestudio/compare/v1.39.0...v1.40.0) (2026-12-27)


### New features

* **cast:** the casting panel shows the TV, its timeline and every Playback choice ([#887](https://github.com/DSestu/sestudio/issues/887)) ([9d106d2](https://github.com/DSestu/sestudio/commit/9d106d25fed050da84a0e624784b497029415ef3))
* **settings:** search every setting and change it in the results ([#884](https://github.com/DSestu/sestudio/issues/884)) ([69f2127](https://github.com/DSestu/sestudio/commit/69f2127e1d1c4cc2d9754047d6cc8d5c7ce44978))
* **watch:** the episode list can show pictures, in three layouts ([#879](https://github.com/DSestu/sestudio/issues/879)) ([711e0de](https://github.com/DSestu/sestudio/commit/711e0dec983f09fc2885d7f8b84183c3ee941953))


### Bug fixes

* **player:** the bundled ffmpeg no longer crashes on some videos under Ubuntu 26.04 ([#889](https://github.com/DSestu/sestudio/issues/889)) ([8960903](https://github.com/DSestu/sestudio/commit/8960903712f85dd26958e57224e5b1bee5e18106))
* **servers:** a server can no longer lock itself out by using itself ([#882](https://github.com/DSestu/sestudio/issues/882)) ([be4e3a1](https://github.com/DSestu/sestudio/commit/be4e3a154b2e6d08a4a6580609cf5d5f0cfb717e))
* **voices:** voices kept ready speak again instead of loading from scratch ([#886](https://github.com/DSestu/sestudio/issues/886)) ([eac1543](https://github.com/DSestu/sestudio/commit/eac15432c607652a46581d92c8083fe3efb63fc6))
* **warp:** a restarted or killed server no longer leaves its tunnel running ([#883](https://github.com/DSestu/sestudio/issues/883)) ([08da9ab](https://github.com/DSestu/sestudio/commit/08da9ab2889c8e7c0e0d8cd12d91673a7239fa6c))
* **youtube:** a video refused as "not a bot" is asked for by the other route ([#881](https://github.com/DSestu/sestudio/issues/881)) ([7a71ddb](https://github.com/DSestu/sestudio/commit/7a71ddb0c149ea17d44691d961afa4f410e7bc18))


### Performance improvements

* **voices:** a dub starts sooner, and is heard a segment at a time ([#885](https://github.com/DSestu/sestudio/issues/885)) ([64e7329](https://github.com/DSestu/sestudio/commit/64e7329bfb6ca0903544d6beb3616e1c4964bd8e))

## [1.39.0](https://github.com/DSestu/sestudio/compare/v1.38.0...v1.39.0) (2026-12-27)


### New features

* **media:** a file's card goes through ten of its frames ([#849](https://github.com/DSestu/sestudio/issues/849)) ([9ae8823](https://github.com/DSestu/sestudio/commit/9ae88236792e561313b75ac9500cabb7bf23db5d))
* **media:** a folder of audio opens on its last sentence, and has a shelf in Watch ([#866](https://github.com/DSestu/sestudio/issues/866)) ([82b6552](https://github.com/DSestu/sestudio/commit/82b65526246ac1601c72f6bf231804f11a822000))
* **media:** an audio file opens as words between two languages, with its ribbon ([#860](https://github.com/DSestu/sestudio/issues/860)) ([f25b9c4](https://github.com/DSestu/sestudio/commit/f25b9c4a814e0a4b477411e21c75fdd60405a605))
* **media:** an audio file plays on a TV or a speaker, and its words follow here ([#872](https://github.com/DSestu/sestudio/issues/872)) ([13d53c5](https://github.com/DSestu/sestudio/commit/13d53c579f0233ba84e1770ad55acb9c731959b5))
* **media:** audio files are listed on every storage ([#850](https://github.com/DSestu/sestudio/issues/850)) ([dbf5fc3](https://github.com/DSestu/sestudio/commit/dbf5fc3c4369f019ce54672810654e5efa764bf5))
* **media:** delete several files behind one summary, and see what is kept in extra versions ([#841](https://github.com/DSestu/sestudio/issues/841)) ([bc831ac](https://github.com/DSestu/sestudio/commit/bc831ac902b792da65eb16e40cd2c447024fb621))
* **media:** every card on screen plays its ten frames ([#865](https://github.com/DSestu/sestudio/issues/865)) ([170dac7](https://github.com/DSestu/sestudio/commit/170dac71717d60aa05057c078e25c488dc02349b))
* **media:** files are read for what they are, and TMDB is asked once, for sure matches ([#835](https://github.com/DSestu/sestudio/issues/835)) ([827f6b2](https://github.com/DSestu/sestudio/commit/827f6b220886f6c0b9cf0d5409b470d598cafcec))
* **media:** Files can be shown as cards ([#848](https://github.com/DSestu/sestudio/issues/848)) ([f388e80](https://github.com/DSestu/sestudio/commit/f388e808e7779147185f665598c1be4881ccb638))
* **media:** Files mode, one list of folders and files to sort, find and select, with the downloads ([#840](https://github.com/DSestu/sestudio/issues/840)) ([9adbfef](https://github.com/DSestu/sestudio/commit/9adbfeff3528e2d3c3431ee584b76717fe1ddc4e))
* **media:** fix a title once, and the old Downloaded layouts are gone ([#842](https://github.com/DSestu/sestudio/issues/842)) ([86e8575](https://github.com/DSestu/sestudio/commit/86e85758285d26405ae9ec1fd88ced96113081a3))
* **media:** folders look like folders in Files ([#859](https://github.com/DSestu/sestudio/issues/859)) ([e2a6a2d](https://github.com/DSestu/sestudio/commit/e2a6a2d5ff4dd35e9f2275f6bddd9b41184f2cc8))
* **media:** how long each video runs is read in the background and kept ([#834](https://github.com/DSestu/sestudio/issues/834)) ([85c54c1](https://github.com/DSestu/sestudio/commit/85c54c1777434ceee5115db0e92e6168dfdfcda2))
* **media:** private titles are asked of nobody, and their stills are sealed ([#833](https://github.com/DSestu/sestudio/issues/833)) ([f354fd4](https://github.com/DSestu/sestudio/commit/f354fd4f98cef2126018b8e75db88f6019c5dd58))
* **media:** the cards on screen keep playing their ten frames ([#871](https://github.com/DSestu/sestudio/issues/871)) ([e3105bb](https://github.com/DSestu/sestudio/commit/e3105bbd2691610de8bd0c3ec4a6836b630f46ad))
* **media:** the library shows at once, even when the disk sleeps ([#831](https://github.com/DSestu/sestudio/issues/831)) ([b340089](https://github.com/DSestu/sestudio/commit/b340089bd62c74f90f618543bdd0a9614a609223))
* **media:** the ten frames start by themselves, on the desktop too ([#857](https://github.com/DSestu/sestudio/issues/857)) ([7874cea](https://github.com/DSestu/sestudio/commit/7874cea25fe1eab2c69ab9502d9327fe0a384619))
* **media:** Watch mode, shelves of what there is and one tap to go on ([#837](https://github.com/DSestu/sestudio/issues/837)) ([8be0023](https://github.com/DSestu/sestudio/commit/8be002377aa576d8133618a48301c6fccf34b610))
* **media:** who says what in an audio file, in both languages ([#853](https://github.com/DSestu/sestudio/issues/853)) ([321bad4](https://github.com/DSestu/sestudio/commit/321bad436cfc39d0d529dd826b6271c5d0736e68))
* **playback:** the voices and the subtitles are lanes of the Playback panel ([#852](https://github.com/DSestu/sestudio/issues/852)) ([1d6930f](https://github.com/DSestu/sestudio/commit/1d6930fdeaa2c27bf7581f162310fba0c6193dd6))
* **private:** a private video is locked for casting until the passphrase is given ([#855](https://github.com/DSestu/sestudio/issues/855)) ([a2b4c0d](https://github.com/DSestu/sestudio/commit/a2b4c0de8a704da5c47b8aa8a8f0dd0b88f1ab92))
* **voices:** AI audio, AI subtitles and balance in the player ([#830](https://github.com/DSestu/sestudio/issues/830)) ([fd957ee](https://github.com/DSestu/sestudio/commit/fd957ee2eed41d3a86f3838c490c5afc246c419a))
* **voices:** dubs and voice balance in what plays, segment by segment ([#829](https://github.com/DSestu/sestudio/issues/829)) ([3762065](https://github.com/DSestu/sestudio/commit/376206531130ab3d5ead255df6e1e5124b619e43))
* **voices:** dubs, AI subtitles and balance on a TV and a Chromecast ([#832](https://github.com/DSestu/sestudio/issues/832)) ([2149371](https://github.com/DSestu/sestudio/commit/21493711c815ebf5452faf09805771e0c2777890))
* **voices:** dubs, AI subtitles and voice balance on live streams ([#843](https://github.com/DSestu/sestudio/issues/843)) ([1d9153a](https://github.com/DSestu/sestudio/commit/1d9153a614d2c480e735c0811ff05bfb5c6a79c6))
* **voices:** lyrics with their translation, karaoke and the dub of speech, on music ([#845](https://github.com/DSestu/sestudio/issues/845)) ([64b3486](https://github.com/DSestu/sestudio/commit/64b3486260ed8237336767e2fb1cb960a4a2b4a3))
* **voices:** prepare dubs, subtitles and voices ahead of watching ([#839](https://github.com/DSestu/sestudio/issues/839)) ([20ff0be](https://github.com/DSestu/sestudio/commit/20ff0be9ea787706c9be94478c27ddfd3027cee6))
* **voices:** the AI voices engine, installed from Settings ([#827](https://github.com/DSestu/sestudio/issues/827)) ([e8745cc](https://github.com/DSestu/sestudio/commit/e8745cc7fb0187b54791ec8b5b36a3eaa2c2ac5f))
* **voices:** the French of France, and what the models are told in Settings ([#847](https://github.com/DSestu/sestudio/issues/847)) ([d391ed1](https://github.com/DSestu/sestudio/commit/d391ed19f1395e3eb8f7059ef35f026b45d41987))
* **watch:** the Playback panel has two faces, Picture and Sound ([#862](https://github.com/DSestu/sestudio/issues/862)) ([54bfda4](https://github.com/DSestu/sestudio/commit/54bfda4cda2308e90670090f518e9fc351d973f9))


### Bug fixes

* **cast:** a cast no longer pauses on a slow host, and its sound keeps in step ([#878](https://github.com/DSestu/sestudio/issues/878)) ([3e95b7a](https://github.com/DSestu/sestudio/commit/3e95b7a9111e4fec989d8cb91ab1e5154575ad05))
* **media:** an open folder stays open when the storage list lands ([#846](https://github.com/DSestu/sestudio/issues/846)) ([b995ae5](https://github.com/DSestu/sestudio/commit/b995ae5b5d815eef10938de8c36466c6cad57531))
* **media:** cards that move into sight without a scroll play too ([#867](https://github.com/DSestu/sestudio/issues/867)) ([fca226a](https://github.com/DSestu/sestudio/commit/fca226a13263cc32037ed2adddab3bab4b4ec218))
* **media:** the cards' slideshows change frame at the same moment ([#869](https://github.com/DSestu/sestudio/issues/869)) ([eeec874](https://github.com/DSestu/sestudio/commit/eeec874f1f3f3e7d609be9bdaee0f3a8f78821c1))
* **media:** the phone's Discover menu stops under the page's header instead of sliding behind it ([#844](https://github.com/DSestu/sestudio/issues/844)) ([1573cc8](https://github.com/DSestu/sestudio/commit/1573cc8758a2d149eb048a2e01effe575d475b4b))
* **server:** quitting no longer hangs after a site's script ran out of time ([#870](https://github.com/DSestu/sestudio/issues/870)) ([a93ca0b](https://github.com/DSestu/sestudio/commit/a93ca0be1e6e5b1bad0fadd7cab64004cefc461a))
* **server:** V8 starts with the server, so decoding a link no longer crashes it ([#856](https://github.com/DSestu/sestudio/issues/856)) ([fb701ba](https://github.com/DSestu/sestudio/commit/fb701ba1134854f084ad2df9bd861cb89f43c5ef))
* **voices:** a character keeps one voice from line to line ([#873](https://github.com/DSestu/sestudio/issues/873)) ([f205945](https://github.com/DSestu/sestudio/commit/f205945728063e00c89ecf24a24d069e7b51cdb5))
* **voices:** a dubbed line keeps the actor's voice, tone and pace ([#877](https://github.com/DSestu/sestudio/issues/877)) ([0e08892](https://github.com/DSestu/sestudio/commit/0e088925f0fc4262d50ac461a52f97f0f57c7712))
* **voices:** dub at the sound rate of the video, so a player keeps its pitch ([#838](https://github.com/DSestu/sestudio/issues/838)) ([f75125a](https://github.com/DSestu/sestudio/commit/f75125a721a437dc26b5faa0da79fe10e04611bf))
* **voices:** go back to the AI dub after the player gave up on a slow start ([#836](https://github.com/DSestu/sestudio/issues/836)) ([583cd85](https://github.com/DSestu/sestudio/commit/583cd854b566aac6ade35c1603e5aef000edc803))
* **voices:** the dub keeps time with who speaks ([#858](https://github.com/DSestu/sestudio/issues/858)) ([7977a6b](https://github.com/DSestu/sestudio/commit/7977a6b9b0d10194b64302e6dd0e9ca356f13ad6))
* **voices:** the voices process leaves with the server, even in the middle of a job ([#854](https://github.com/DSestu/sestudio/issues/854)) ([d8adbad](https://github.com/DSestu/sestudio/commit/d8adbada3423a7a7fca39156200607c1400c94f4))
* **voices:** the voices process no longer freezes on Windows as its models load ([#864](https://github.com/DSestu/sestudio/issues/864)) ([d107b73](https://github.com/DSestu/sestudio/commit/d107b7303840ed507ee0ebfe1a159895b4d57385))
* **watch:** every source search grouped stays reachable on the watch page ([#851](https://github.com/DSestu/sestudio/issues/851)) ([dec8dd7](https://github.com/DSestu/sestudio/commit/dec8dd71e16ff434275133900fdb4883b6db5823))
* **watch:** opening another file or episode plays it, not the one before ([#876](https://github.com/DSestu/sestudio/issues/876)) ([261634e](https://github.com/DSestu/sestudio/commit/261634ef7cadc088f879ee865133c753671916a0))


### Miscellaneous Chores

* heavy commands take turns, and the full test suite runs on GitHub ([#861](https://github.com/DSestu/sestudio/issues/861)) ([2338816](https://github.com/DSestu/sestudio/commit/23388167d986b7cc71b2bedcbb34b26709f20d14))


### Documentation

* **voices:** spec and plan for AI dubbing, subtitles and voice balance ([#826](https://github.com/DSestu/sestudio/issues/826)) ([9513d51](https://github.com/DSestu/sestudio/commit/9513d51d6c564138c0a132d2e8b346115e2c7a60))


### CI configuration

* checks run only what a change can break, and share the work evenly ([#868](https://github.com/DSestu/sestudio/issues/868)) ([cb8b4c0](https://github.com/DSestu/sestudio/commit/cb8b4c05c283e6aeb3fce4d44e66b607d86fbc12))


### Performance improvements

* **voices:** a dub starts sooner, and says truly how fast it is made ([#875](https://github.com/DSestu/sestudio/issues/875)) ([042dca8](https://github.com/DSestu/sestudio/commit/042dca864c4583e156302c4b3584eb5525bc884f))
* **voices:** the translator loads beside the other models, not after them ([#874](https://github.com/DSestu/sestudio/issues/874)) ([7ba3af2](https://github.com/DSestu/sestudio/commit/7ba3af25ae9332df946b46df73cfc375d83265b2))


### Test improvements

* the suite runs in parallel, without waits or network ([#863](https://github.com/DSestu/sestudio/issues/863)) ([bf1eaa1](https://github.com/DSestu/sestudio/commit/bf1eaa157033efd868d0a6e9ce41bfbdcda818d4))

## [1.38.0](https://github.com/DSestu/sestudio/compare/v1.37.1...v1.38.0) (2026-12-26)


### New features

* **links:** pasted links to the local network open ([#822](https://github.com/DSestu/sestudio/issues/822)) ([f5d6dda](https://github.com/DSestu/sestudio/commit/f5d6dda6f1a75d0cb3dab898e0ac3fd84b13a0fd))
* **watch:** pick what to download on season tracks ([#824](https://github.com/DSestu/sestudio/issues/824)) ([42a6f64](https://github.com/DSestu/sestudio/commit/42a6f64465d9b7cd67b054b4a946c129a66f7fd7))
* **watch:** the tabs under the player slide, and a finger drags them ([#823](https://github.com/DSestu/sestudio/issues/823)) ([1a3ddf2](https://github.com/DSestu/sestudio/commit/1a3ddf270fcc8ef66d4cba14ce216c77f64c5c91))


### Bug fixes

* **bridge:** AI frames on shares opened through a bridge, and their folder can be changed ([#825](https://github.com/DSestu/sestudio/issues/825)) ([9415220](https://github.com/DSestu/sestudio/commit/94152201c0acb88c8a5fb9b097485937a86b3266))
* **watch:** each caption shows once after AI frames or an episode change ([#820](https://github.com/DSestu/sestudio/issues/820)) ([fe0a398](https://github.com/DSestu/sestudio/commit/fe0a3988a845f87b3e838497253ca13cbd2d12d5))

## [1.37.1](https://github.com/DSestu/sestudio/compare/v1.37.0...v1.37.1) (2026-12-25)


### Bug fixes

* **bflix:** VOSTFR subtitles, live address, and a dead quality no longer stops the video ([#818](https://github.com/DSestu/sestudio/issues/818)) ([a47c73a](https://github.com/DSestu/sestudio/commit/a47c73acbfbb515a5e71855eb25a2dc66e8cedef))
* **watch:** captions stay when AI frames or a lower quality are on ([#817](https://github.com/DSestu/sestudio/issues/817)) ([c22af3e](https://github.com/DSestu/sestudio/commit/c22af3e885b59ae68b4468bb0a3bc466c7cb4cee))

## [1.37.0](https://github.com/DSestu/sestudio/compare/v1.36.1...v1.37.0) (2026-12-25)


### New features

* **links:** play GIFs ([#814](https://github.com/DSestu/sestudio/issues/814)) ([49b532f](https://github.com/DSestu/sestudio/commit/49b532fb6c824080f18a48ad149c6cdb5fd30c15))
* **watch:** drag the Playback sheet down to close it ([#813](https://github.com/DSestu/sestudio/issues/813)) ([20fbb84](https://github.com/DSestu/sestudio/commit/20fbb84317998f970d3848e2ba14dcdc99ecf22b))


### Bug fixes

* **watch:** AI frames load while the video is paused, and their hill always shows ([#816](https://github.com/DSestu/sestudio/issues/816)) ([e6f1d39](https://github.com/DSestu/sestudio/commit/e6f1d39723107409010c5673eca6691a65a279a0))

## [1.36.1](https://github.com/DSestu/sestudio/compare/v1.36.0...v1.36.1) (2026-12-25)


### Bug fixes

* **downloads:** count writing each frame in the time an improve should take ([#811](https://github.com/DSestu/sestudio/issues/811)) ([a30110d](https://github.com/DSestu/sestudio/commit/a30110d2ae367017189bb08544beec7e72948e9e))

## [1.36.0](https://github.com/DSestu/sestudio/compare/v1.35.0...v1.36.0) (2026-12-25)


### New features

* **discover:** sort TMDB by lowest rated, to find very bad films and series ([#802](https://github.com/DSestu/sestudio/issues/802)) ([9b18de1](https://github.com/DSestu/sestudio/commit/9b18de17087eba6baace31f01bc20811a0bfe150))
* **downloads:** choose Original or Improved, and keep both as one title ([#808](https://github.com/DSestu/sestudio/issues/808)) ([bb2c534](https://github.com/DSestu/sestudio/commit/bb2c5342b2c8ed99788d14202f71bebe6f938bb5))
* **downloads:** make an improved copy of a whole video ([#804](https://github.com/DSestu/sestudio/issues/804)) ([1155bec](https://github.com/DSestu/sestudio/commit/1155beccb741baae654ac0ae0390127da6d80650))
* **links:** open a page with several videos as a series ([#800](https://github.com/DSestu/sestudio/issues/800)) ([acbd3e7](https://github.com/DSestu/sestudio/commit/acbd3e76be788a5860c95475a3af1d6c63b94468))
* **settings:** AI frames are opt-in, except on Colab ([#806](https://github.com/DSestu/sestudio/issues/806)) ([6e0bf5d](https://github.com/DSestu/sestudio/commit/6e0bf5da62d4c34b0211b1435634bdd1426b4982))
* **watch:** choose a file's version, and light and mist its saved AI frames ([#809](https://github.com/DSestu/sestudio/issues/809)) ([869b249](https://github.com/DSestu/sestudio/commit/869b249948b79d323443ce65e58d59c046d428de))


### Bug fixes

* **downloads:** an improve job waits for the AI to set itself up ([#810](https://github.com/DSestu/sestudio/issues/810)) ([f624c6b](https://github.com/DSestu/sestudio/commit/f624c6b89507bb1e0239b9c79a1a574a9676b40a))
* **downloads:** measure AI speed only on a server with a GPU ([#805](https://github.com/DSestu/sestudio/issues/805)) ([fe50ab1](https://github.com/DSestu/sestudio/commit/fe50ab1ce389cbab4dee164e5800f8b8afff638d))
* **watch:** a GPU slower than playback draws only AI frames that land in time ([#807](https://github.com/DSestu/sestudio/issues/807)) ([5711914](https://github.com/DSestu/sestudio/commit/5711914dc510055c7e038046ad60787bc66bd1c8))

## [1.35.0](https://github.com/DSestu/sestudio/compare/v1.34.0...v1.35.0) (2026-12-25)


### New features

* **discover:** browse anime series and films apart from animation ([#801](https://github.com/DSestu/sestudio/issues/801)) ([cc960da](https://github.com/DSestu/sestudio/commit/cc960daa423b6862ac963587f8259277f45d474e))
* **settings:** reach every source through Cloudflare WARP ([#797](https://github.com/DSestu/sestudio/issues/797)) ([6451453](https://github.com/DSestu/sestudio/commit/645145351424a1d994a15db375b7bfe6824603b3))


### Bug fixes

* **colab:** send video traffic through Cloudflare WARP ([#796](https://github.com/DSestu/sestudio/issues/796)) ([4dc3726](https://github.com/DSestu/sestudio/commit/4dc372604cd293ea75b50d1dfa2b496aa43238e2))
* **discover:** FStream and French-Manga answer every source check ([#799](https://github.com/DSestu/sestudio/issues/799)) ([4863b06](https://github.com/DSestu/sestudio/commit/4863b06340d63ae4ce82da7e07a70a3d7c1f91ce))

## [1.34.0](https://github.com/DSestu/sestudio/compare/v1.33.0...v1.34.0) (2026-12-25)


### New features

* **links:** play videos whose picture and sound come apart ([#795](https://github.com/DSestu/sestudio/issues/795)) ([1fb6758](https://github.com/DSestu/sestudio/commit/1fb67589cfdfb20f7d57fcdfb249cafcee2c363e))


### Bug fixes

* **discover:** open TMDB with Good & recent on from the desktop rail ([#793](https://github.com/DSestu/sestudio/issues/793)) ([fd3674a](https://github.com/DSestu/sestudio/commit/fd3674a305670ce5f2f2c16eab3ba809ef77d705))
* KissKH answers every source check, and Health tests each site's search ([#792](https://github.com/DSestu/sestudio/issues/792)) ([131c600](https://github.com/DSestu/sestudio/commit/131c600bb0e44f77970e83007ead451e0911c9da))

## [1.33.0](https://github.com/DSestu/sestudio/compare/v1.32.3...v1.33.0) (2026-12-25)


### New features

* Colab prepares AI frames at startup, and held drawings are smoothed up to 4 frames by default ([#791](https://github.com/DSestu/sestudio/issues/791)) ([ce0603a](https://github.com/DSestu/sestudio/commit/ce0603a0f8c09d1a1b3b61f69a5d4a56125bb878))
* **links:** paste a link to any site and play, cast or download it ([#790](https://github.com/DSestu/sestudio/issues/790)) ([d010ae2](https://github.com/DSestu/sestudio/commit/d010ae24d37d97443e0939ff25a7ed5082000991))
* **watch:** try every source at once, play the first, move to a better picture ([#788](https://github.com/DSestu/sestudio/issues/788)) ([f1dad57](https://github.com/DSestu/sestudio/commit/f1dad57292773ccf61c0894b974f1c7bc93f953d))


### Bug fixes

* run on Python 3.13, so the AI engine installs on the phone and with plain uvx ([#787](https://github.com/DSestu/sestudio/issues/787)) ([6151340](https://github.com/DSestu/sestudio/commit/615134087b7ec14f652d0894fd827a542f30d794))

## [1.32.3](https://github.com/DSestu/sestudio/compare/v1.32.2...v1.32.3) (2026-12-25)


### Bug fixes

* **colab:** the link opens again instead of answering "Host not allowed" ([#785](https://github.com/DSestu/sestudio/issues/785)) ([4c5fe72](https://github.com/DSestu/sestudio/commit/4c5fe722041fec09cccb80bc97f582c6f0c10069))
* **search:** results show as each source answers instead of after the slowest ([#786](https://github.com/DSestu/sestudio/issues/786)) ([9833c32](https://github.com/DSestu/sestudio/commit/9833c320a59a3f232788d697cc456941d8b1ab38))


### Code refactoring

* one helper each for screen width, music API calls and queueing ([#784](https://github.com/DSestu/sestudio/issues/784)) ([2b278d5](https://github.com/DSestu/sestudio/commit/2b278d5d72ed5eb860d81fddb2d65941d149c9d3))
* remove dead code across the app and server ([#782](https://github.com/DSestu/sestudio/issues/782)) ([9948301](https://github.com/DSestu/sestudio/commit/9948301dbe43677e4fc669ee2fbd7756817fa35f))

## [1.32.2](https://github.com/DSestu/sestudio/compare/v1.32.1...v1.32.2) (2026-12-25)


### Bug fixes

* **android:** setup installs sestudio again, with uv pinned to a version that works in proot ([#780](https://github.com/DSestu/sestudio/issues/780)) ([a760f5e](https://github.com/DSestu/sestudio/commit/a760f5e1da8e0368d807b900556185d8acfb9e5b))

## [1.32.1](https://github.com/DSestu/sestudio/compare/v1.32.0...v1.32.1) (2026-12-25)


### Bug fixes

* **android:** setup tries other routes when a Debian mirror serves an old package list ([#779](https://github.com/DSestu/sestudio/issues/779)) ([42d2a32](https://github.com/DSestu/sestudio/commit/42d2a32aae8a1d8f0eac36401c9f86b121d2073c))
* **watch:** the Playback panel names the Source quality again ([#777](https://github.com/DSestu/sestudio/issues/777)) ([cba186d](https://github.com/DSestu/sestudio/commit/cba186df32d0b84033eaf514d31d2c41f3d35923))

## [1.32.0](https://github.com/DSestu/sestudio/compare/v1.31.0...v1.32.0) (2026-12-25)


### New features

* **discover:** Check my sources marks which titles you can play ([#775](https://github.com/DSestu/sestudio/issues/775)) ([2d97780](https://github.com/DSestu/sestudio/commit/2d97780026e2602f3e00f737e5225e9b702501fc))

## [1.31.0](https://github.com/DSestu/sestudio/compare/v1.30.0...v1.31.0) (2026-12-25)


### New features

* **discover:** Back from a title returns to the same poster ([#774](https://github.com/DSestu/sestudio/issues/774)) ([791eb94](https://github.com/DSestu/sestudio/commit/791eb94bfa16e3e3be9926b4c243fce34d37b72e))
* **discover:** one tap for good recent titles, and filters you can read ([#769](https://github.com/DSestu/sestudio/issues/769)) ([9d9cf0f](https://github.com/DSestu/sestudio/commit/9d9cf0f753d001d3e7b841a1f1a5ed2a0fbc3812))
* **discover:** shelves for films and for series, and a way out of empty lists ([#772](https://github.com/DSestu/sestudio/issues/772)) ([24c1660](https://github.com/DSestu/sestudio/commit/24c1660ca6fd5b7bd5b4cbd4cf9639eaf37d5383))
* **ui:** every sheet closes on Esc, keeps the focus and says its name ([#768](https://github.com/DSestu/sestudio/issues/768)) ([d2b85a2](https://github.com/DSestu/sestudio/commit/d2b85a21d0ffaf5a2e4f491ba6a3cfcc770479a9))
* **watch:** Playback opens on its button, beside the video ([#762](https://github.com/DSestu/sestudio/issues/762)) ([deeb2fa](https://github.com/DSestu/sestudio/commit/deeb2faffc8eeb8549d8e0cfff7038f6c802e9eb))


### Bug fixes

* **discover:** TMDB filters keep what you type, stay removed and say when TMDB fails ([#764](https://github.com/DSestu/sestudio/issues/764)) ([217122b](https://github.com/DSestu/sestudio/commit/217122b65735a0e1336b38228881f4acdd6d8dd7))
* **tmdb:** a title gets its own details, not a more popular namesake's ([#770](https://github.com/DSestu/sestudio/issues/770)) ([0a1dfc1](https://github.com/DSestu/sestudio/commit/0a1dfc14314139be0d02fb996aa76b01a21c3d8c))
* **watch:** banner, sources card, phone header and source switch under the player ([#766](https://github.com/DSestu/sestudio/issues/766)) ([322e647](https://github.com/DSestu/sestudio/commit/322e6479db72fdd9541e1f096f672e4da85a624b))
* **watch:** easier taps, plainer words and quicker motion under the player ([#773](https://github.com/DSestu/sestudio/issues/773)) ([e620dfa](https://github.com/DSestu/sestudio/commit/e620dfa68ebd7479b6111b87e41cacd7359a3a10))


### Documentation

* spec, mockups and plan for finding something to watch on TMDB ([#767](https://github.com/DSestu/sestudio/issues/767)) ([68109fd](https://github.com/DSestu/sestudio/commit/68109fd9b22443441ed64f8fa657507945ce8eea))


### Performance improvements

* **tmdb:** drop cached details no version reads any more ([#771](https://github.com/DSestu/sestudio/issues/771)) ([9012871](https://github.com/DSestu/sestudio/commit/9012871aad03cb18953775b20532355460d44d0e))

## [1.30.0](https://github.com/DSestu/sestudio/compare/v1.29.0...v1.30.0) (2026-12-25)


### New features

* **watch:** the AI light moves like an aurora, in the film's own colours ([#763](https://github.com/DSestu/sestudio/issues/763)) ([2ab8cc0](https://github.com/DSestu/sestudio/commit/2ab8cc0f9f0043e0aa334bce735f30324b7a7927))


### Bug fixes

* **server:** two links decoded at once no longer kill the server ([#760](https://github.com/DSestu/sestudio/issues/760)) ([07a0519](https://github.com/DSestu/sestudio/commit/07a0519d136dae8bf04e1f77a2fdf1128946f102))

## [1.29.0](https://github.com/DSestu/sestudio/compare/v1.28.1...v1.29.0) (2026-12-25)


### New features

* **settings:** a line to copy gets the Twitch token without developer tools ([#757](https://github.com/DSestu/sestudio/issues/757)) ([c398b9b](https://github.com/DSestu/sestudio/commit/c398b9b02c7007ed2bcc9f3f7c7383183eea5aed))
* **watch:** a light round the picture and the casting controls while AI frames play ([#759](https://github.com/DSestu/sestudio/issues/759)) ([130a681](https://github.com/DSestu/sestudio/commit/130a681486fa730804d530bb59f9b9b5540f626b))


### Bug fixes

* **discover:** the phone menu's YouTube and Twitch tiles open their pages ([#755](https://github.com/DSestu/sestudio/issues/755)) ([0956282](https://github.com/DSestu/sestudio/commit/095628295b152617011ff176d7300ed268ed3c66))
* **stream:** AI frames show on Twitch and YouTube videos sent as fragmented MP4 ([#756](https://github.com/DSestu/sestudio/issues/756)) ([0ef4010](https://github.com/DSestu/sestudio/commit/0ef4010c76396f82385c22d653188a73b793646f))

## [1.28.1](https://github.com/DSestu/sestudio/compare/v1.28.0...v1.28.1) (2026-12-25)


### Bug fixes

* **watch:** AI frames speed no longer counts pieces already on disk ([#753](https://github.com/DSestu/sestudio/issues/753)) ([a168854](https://github.com/DSestu/sestudio/commit/a168854802fc0109e91113a020f22e6355a7d0c0))

## [1.28.0](https://github.com/DSestu/sestudio/compare/v1.27.2...v1.28.0) (2026-12-25)


### New features

* **watch:** the Player card shows AI frames coming, ready and held ([#750](https://github.com/DSestu/sestudio/issues/750)) ([8e11173](https://github.com/DSestu/sestudio/commit/8e111731e6a3ca19f5d6d83297d50520f1eebeb3))


### Bug fixes

* **android:** setup no longer fails when Debian's Release files look expired ([#752](https://github.com/DSestu/sestudio/issues/752)) ([f103755](https://github.com/DSestu/sestudio/commit/f1037559a7780d59d57d4af06f5705a02d3e25f9))

## [1.27.2](https://github.com/DSestu/sestudio/compare/v1.27.1...v1.27.2) (2026-12-24)


### Bug fixes

* **watch:** the performance line says AI frames are on their way until they show ([#748](https://github.com/DSestu/sestudio/issues/748)) ([d8d31ac](https://github.com/DSestu/sestudio/commit/d8d31acde005da58175cf9a33a51a12b32de9cc4))

## [1.27.1](https://github.com/DSestu/sestudio/compare/v1.27.0...v1.27.1) (2026-12-24)


### Bug fixes

* **play:** the quality picked is kept when AI frames arrive ([#746](https://github.com/DSestu/sestudio/issues/746)) ([24bd9c8](https://github.com/DSestu/sestudio/commit/24bd9c8cb66a05b901570cc9f77da1e0385cf26c))

## [1.27.0](https://github.com/DSestu/sestudio/compare/v1.26.0...v1.27.0) (2026-12-24)


### New features

* **cast:** live streams on a TV keep their sound in step, and a busy GPU never stalls one ([#744](https://github.com/DSestu/sestudio/issues/744)) ([038c2a0](https://github.com/DSestu/sestudio/commit/038c2a060420a93aeab9847c3391b7d670671746))
* **play:** a lighter quality for every stream, and rates judged at the quality picked ([#741](https://github.com/DSestu/sestudio/issues/741)) ([c5df72e](https://github.com/DSestu/sestudio/commit/c5df72e140fd8c4a2674dd9d86ac8a5323337662))
* **play:** live streams get every quality and frame rate in the browser and on Chromecast ([#743](https://github.com/DSestu/sestudio/issues/743)) ([069fbdd](https://github.com/DSestu/sestudio/commit/069fbddd5f2b3a0e6649f91bfb22f40635e4d06a))
* **play:** one rule decides how every video plays, on every screen ([#740](https://github.com/DSestu/sestudio/issues/740)) ([fd9768e](https://github.com/DSestu/sestudio/commit/fd9768e58e31039896bbb7581cd7d3b4804e293c))
* **play:** the same quality and frame rate controls everywhere, saying what plays now ([#745](https://github.com/DSestu/sestudio/issues/745)) ([47e2333](https://github.com/DSestu/sestudio/commit/47e2333f9b81e144292a7b0871e41bf3021d9c07))
* **play:** videos with no length or frame rate in their header get every choice ([#742](https://github.com/DSestu/sestudio/issues/742)) ([17e04ab](https://github.com/DSestu/sestudio/commit/17e04ab78402b4b124ba9a2c2e131b82c7c245b5))


### Bug fixes

* **bflix:** yflix plays again and can be re-encoded ([#738](https://github.com/DSestu/sestudio/issues/738)) ([17d43ed](https://github.com/DSestu/sestudio/commit/17d43ededf685c67375fcd782b5f1c901c8bb675))
* **storage:** private files on a server can be re-encoded ([#736](https://github.com/DSestu/sestudio/issues/736)) ([65ae362](https://github.com/DSestu/sestudio/commit/65ae3625f84c43f85e5a37f0e1b970fd47ad03f0))
* **stream:** HDR keeps its colours when AI frames start ([#737](https://github.com/DSestu/sestudio/issues/737)) ([5867cdb](https://github.com/DSestu/sestudio/commit/5867cdb87ba65721c9a39d6e846914cd4e330fc2))


### Documentation

* spec and plan for one playback on every stream ([#735](https://github.com/DSestu/sestudio/issues/735)) ([28467d3](https://github.com/DSestu/sestudio/commit/28467d339f8e3b8e0fb78fd15cab80caefc5b089))

## [1.26.0](https://github.com/DSestu/sestudio/compare/v1.25.0...v1.26.0) (2026-12-24)


### New features

* **cast:** AI frames for held drawings picked from the cast screens ([#733](https://github.com/DSestu/sestudio/issues/733)) ([8414f7f](https://github.com/DSestu/sestudio/commit/8414f7fc189cd7a852153e259878362dfce73795))

## [1.25.0](https://github.com/DSestu/sestudio/compare/v1.24.0...v1.25.0) (2026-12-24)


### New features

* **cast:** every stream can be cast at another frame rate ([#732](https://github.com/DSestu/sestudio/issues/732)) ([9fe493b](https://github.com/DSestu/sestudio/commit/9fe493be8f58e8046376fe1a27f2b42b1449f14e))


### Bug fixes

* **storage:** a server away from this Wi-Fi reaches the phone over Tailscale ([#730](https://github.com/DSestu/sestudio/issues/730)) ([f32082b](https://github.com/DSestu/sestudio/commit/f32082bbb6b0fac6bf2c1abb785fa00fb62d3882))

## [1.24.0](https://github.com/DSestu/sestudio/compare/v1.23.0...v1.24.0) (2026-12-24)


### New features

* **downloaded:** any folder plays as one season ([#721](https://github.com/DSestu/sestudio/issues/721)) ([3bb96de](https://github.com/DSestu/sestudio/commit/3bb96de715a506aa630d93de4a207a82100244cf))
* **media:** browse-only storages open folder by folder ([#722](https://github.com/DSestu/sestudio/issues/722)) ([7a5fab0](https://github.com/DSestu/sestudio/commit/7a5fab071b47d502b7f0b931a46ead73a1573fac))
* **media:** play any folder as one season, from the tree and the browser ([#723](https://github.com/DSestu/sestudio/issues/723)) ([0cd899a](https://github.com/DSestu/sestudio/commit/0cd899ad68aff1f5f5c9bb81b2f07cded7cc013e))
* **private:** an encrypted private store and the reset CLI ([#710](https://github.com/DSestu/sestudio/issues/710)) ([1d1a864](https://github.com/DSestu/sestudio/commit/1d1a864e462e3ac17ade9f99f7acf9544cf9ed77))
* **private:** closing the Android app ends private mode ([#714](https://github.com/DSestu/sestudio/issues/714)) ([b8cfdf6](https://github.com/DSestu/sestudio/commit/b8cfdf68723b62d286355b18b469c039ff7ff181))
* **private:** private storages hidden on every route, castable by token ([#715](https://github.com/DSestu/sestudio/issues/715)) ([23c08f8](https://github.com/DSestu/sestudio/commit/23c08f8360cad9806fd7dc9014dc0d192575a65f))
* **private:** private storages in the switcher, Settings and Save to ([#713](https://github.com/DSestu/sestudio/issues/713)) ([0325c18](https://github.com/DSestu/sestudio/commit/0325c1815b8f9da78e641e85b53ce30aff588b52))
* **private:** private watch progress, Home, downloads and caches ([#716](https://github.com/DSestu/sestudio/issues/716)) ([72c2c05](https://github.com/DSestu/sestudio/commit/72c2c05253fc4438c72a1413b3c37e0007dfcfe6))
* **private:** unlock API, passphrase never searched, logs scrubbed ([#712](https://github.com/DSestu/sestudio/issues/712)) ([50340f6](https://github.com/DSestu/sestudio/commit/50340f635b82493415710e6c5c3ba16c7c7df178))
* **private:** unlock from Search, lock glyph, nothing kept on the device ([#711](https://github.com/DSestu/sestudio/issues/711)) ([74968b4](https://github.com/DSestu/sestudio/commit/74968b48a59b6ead54f44f37fa1b663c226c9c5c))
* **storage:** browse-only storages, never scanned, listed one folder at a time ([#720](https://github.com/DSestu/sestudio/issues/720)) ([f0035ac](https://github.com/DSestu/sestudio/commit/f0035acce4c21c139a1fd942ea5d8a665fd0c31a))
* **watch:** Next and Shuffle in the open episode list ([#727](https://github.com/DSestu/sestudio/issues/727)) ([a8e1da2](https://github.com/DSestu/sestudio/commit/a8e1da261d7081f967285953e640c4459a064ec4))
* **watch:** shuffle any season, unwatched first, on the browser and the TV ([#719](https://github.com/DSestu/sestudio/issues/719)) ([22d9fc5](https://github.com/DSestu/sestudio/commit/22d9fc5abbbed4e1269da9ccc9765cbc8c802245))


### Bug fixes

* **media:** a folder season stays a folder on the watch page ([#724](https://github.com/DSestu/sestudio/issues/724)) ([3e05ee6](https://github.com/DSestu/sestudio/commit/3e05ee6eb81024ec43a757c6e44f68e424e72b22))
* **private:** unlocking refreshes storages and the downloaded library ([#717](https://github.com/DSestu/sestudio/issues/717)) ([0fdb02d](https://github.com/DSestu/sestudio/commit/0fdb02d762b074cdaf595063bd2574f5532b7237))
* **storage:** this phone rejoins a server that dropped its bridge ([#729](https://github.com/DSestu/sestudio/issues/729)) ([1dd8e75](https://github.com/DSestu/sestudio/commit/1dd8e751e6745257c1d975571940010f14c3fa1f))
* **stream:** re-encoded streams keep up on slow hosts and fall back to the host's own ([#725](https://github.com/DSestu/sestudio/issues/725)) ([409fef5](https://github.com/DSestu/sestudio/commit/409fef5843b4620b5073df0e8f6f94168bfa6ba2))
* **watch:** changing the frame rate of a file on disk no longer stops the player ([#726](https://github.com/DSestu/sestudio/issues/726)) ([4be8b90](https://github.com/DSestu/sestudio/commit/4be8b90b431541b83d8902dde1afb32cbbd7aab1))
* **watch:** the Playback panel no longer blames the server when nothing is asked of it ([#728](https://github.com/DSestu/sestudio/issues/728)) ([3238bf0](https://github.com/DSestu/sestudio/commit/3238bf06c6935af4d3fbd5235601c964b32b24a5))


### Documentation

* **browse-only:** spec and mockups for browse-only storages, folder seasons and shuffle ([#718](https://github.com/DSestu/sestudio/issues/718)) ([04fd9cb](https://github.com/DSestu/sestudio/commit/04fd9cb3fe6ecd9bd0c8b4400f970f9feb2a2ec5))
* **private-mode:** spec and mockups for a sudo-style private mode ([#708](https://github.com/DSestu/sestudio/issues/708)) ([a83c938](https://github.com/DSestu/sestudio/commit/a83c93875d28add93198f63fb95ca71f468a3d94))

## [1.23.0](https://github.com/DSestu/sestudio/compare/v1.22.0...v1.23.0) (2026-12-21)


### New features

* **activity:** a feed of what watchers found, with watcher problems on the watcher ([#707](https://github.com/DSestu/sestudio/issues/707)) ([f01458f](https://github.com/DSestu/sestudio/commit/f01458f910c608f356764626065894c00b9f7079))
* **search:** titles first, ranked by best match ([#705](https://github.com/DSestu/sestudio/issues/705)) ([0762953](https://github.com/DSestu/sestudio/commit/0762953bdf2e0e7ced54adb4fd6ccc538acc6844))

## [1.22.0](https://github.com/DSestu/sestudio/compare/v1.21.0...v1.22.0) (2026-12-20)


### New features

* **watch:** pick disk or online from a switch, sites as an accordion ([#704](https://github.com/DSestu/sestudio/issues/704)) ([7810cd7](https://github.com/DSestu/sestudio/commit/7810cd772c0b3b42cb6328a2e4474c453a585528))


### Bug fixes

* **home:** For you recommends from TMDB only, no site search burst ([#702](https://github.com/DSestu/sestudio/issues/702)) ([355346f](https://github.com/DSestu/sestudio/commit/355346f746da974ca14edd928ed578d434ce5334))

## [1.21.0](https://github.com/DSestu/sestudio/compare/v1.20.3...v1.21.0) (2026-12-20)


### New features

* **search:** group results by TMDB match by default, from Settings ([#700](https://github.com/DSestu/sestudio/issues/700)) ([fda1e5b](https://github.com/DSestu/sestudio/commit/fda1e5b6e609a2e6c23f3770b4b59fe7b7ef8fe5))

## [1.20.3](https://github.com/DSestu/sestudio/compare/v1.20.2...v1.20.3) (2026-12-20)


### Bug fixes

* **fstream:** follow the live domain and the new anti-bot cookie ([#698](https://github.com/DSestu/sestudio/issues/698)) ([4c7ee59](https://github.com/DSestu/sestudio/commit/4c7ee599e70df067d8ce9d974bab7ab08a84d73f))

## [1.20.2](https://github.com/DSestu/sestudio/compare/v1.20.1...v1.20.2) (2026-12-19)


### Documentation

* add design mocks and flow prototypes ([#696](https://github.com/DSestu/sestudio/issues/696)) ([07a7337](https://github.com/DSestu/sestudio/commit/07a73374db6b471d8b39b7f3952a3ea6430f55f2))

## [1.20.1](https://github.com/DSestu/sestudio/compare/v1.20.0...v1.20.1) (2026-12-19)


### Bug fixes

* **cast:** cut a provider stream's segments at their time, not its next keyframe ([#693](https://github.com/DSestu/sestudio/issues/693)) ([2452c53](https://github.com/DSestu/sestudio/commit/2452c53739d96076d716979570e730ac48183161))
* **watch:** report playback stats on Android, where the CPU load is hidden ([#694](https://github.com/DSestu/sestudio/issues/694)) ([4742a3e](https://github.com/DSestu/sestudio/commit/4742a3e1d67dedb0651c961a12a5877322a0700b))

## [1.20.0](https://github.com/DSestu/sestudio/compare/v1.19.0...v1.20.0) (2026-12-19)


### New features

* a Twitch account token in Settings lets subscriber-only VODs play, and a locked VOD says how to unlock it ([#608](https://github.com/DSestu/sestudio/issues/608)) ([611b1a6](https://github.com/DSestu/sestudio/commit/611b1a6b6bbfdbc75717c941751a1643122ba046))
* **cast:** Send to TV opens a sheet with TV tiles and a rescan ([#692](https://github.com/DSestu/sestudio/issues/692)) ([7982c62](https://github.com/DSestu/sestudio/commit/7982c62063ab682e15217ca04c49dae8f88067ee))
* **storage:** send downloads to an FTP, SFTP or SMB storage ([#691](https://github.com/DSestu/sestudio/issues/691)) ([35c3c4d](https://github.com/DSestu/sestudio/commit/35c3c4d1bca01f3c66991d1f6503d112ecaf217f))


### Bug fixes

* **android:** give nightly servers the default TMDB key so BFlix searches ([#689](https://github.com/DSestu/sestudio/issues/689)) ([872b447](https://github.com/DSestu/sestudio/commit/872b44769edb2f1a36362ee2d210a3269fd74278))
* **cast:** a page on a Tailscale address casts from the server's LAN address ([#690](https://github.com/DSestu/sestudio/issues/690)) ([bc78f6c](https://github.com/DSestu/sestudio/commit/bc78f6c0a8f26839bea34ff3a7d4f5926b493925))
* **downloads:** scroll the download sheet as one on phones, rank flemmix's player slots ([#688](https://github.com/DSestu/sestudio/issues/688)) ([3efd0df](https://github.com/DSestu/sestudio/commit/3efd0dfaa3e7a946ff9f4f7dbba378f5558067b4))

## [1.19.0](https://github.com/DSestu/sestudio/compare/v1.18.2...v1.19.0) (2026-12-19)


### New features

* **watch:** show playback performance by default, also for YouTube and Twitch ([#683](https://github.com/DSestu/sestudio/issues/683)) ([a62fa74](https://github.com/DSestu/sestudio/commit/a62fa74304acd81efefb0d7dff15460d2e36c33c))


### Bug fixes

* **cast:** keep a segment a player waits on when the quality changes ([#685](https://github.com/DSestu/sestudio/issues/685)) ([55c4125](https://github.com/DSestu/sestudio/commit/55c41257cd8eea57bb3880124b36173c12c74dee))
* **fstream:** list each season of a series that search groups into one result ([#684](https://github.com/DSestu/sestudio/issues/684)) ([b6551f4](https://github.com/DSestu/sestudio/commit/b6551f433b9d5195609e7a2e9b90076845bbfe8f))

## [1.18.2](https://github.com/DSestu/sestudio/compare/v1.18.1...v1.18.2) (2026-12-18)


### Bug fixes

* **fstream:** fall back to DLE's search controller when search.php is forbidden ([#681](https://github.com/DSestu/sestudio/issues/681)) ([142a484](https://github.com/DSestu/sestudio/commit/142a484b6c6f802121da2da4fbe3d10ad054c9c5))

## [1.18.1](https://github.com/DSestu/sestudio/compare/v1.18.0...v1.18.1) (2026-12-18)


### Bug fixes

* **bridge:** ffmpeg reads a share held here from here ([#678](https://github.com/DSestu/sestudio/issues/678)) ([593482e](https://github.com/DSestu/sestudio/commit/593482e91332a846a6d06415a419e164781189d7))
* **dlna:** read a Freebox cast whose URI it echoes with a bare & ([#679](https://github.com/DSestu/sestudio/issues/679)) ([4966854](https://github.com/DSestu/sestudio/commit/496685448152b0c2ec5c77aa85425a6527d50668))
* **dlna:** seek and show the time of a Freebox cast ([#680](https://github.com/DSestu/sestudio/issues/680)) ([09d3416](https://github.com/DSestu/sestudio/commit/09d3416facab2540f53043facb68b20bbb533d43))
* **nearby:** list a Freebox's SMB shares ([#674](https://github.com/DSestu/sestudio/issues/674)) ([8d6d6b4](https://github.com/DSestu/sestudio/commit/8d6d6b4923d2165f25f6c24f6394a3fd9228a4fd))
* **relay:** ffmpeg reads stored files on an HTTPS-only server ([#677](https://github.com/DSestu/sestudio/issues/677)) ([149534e](https://github.com/DSestu/sestudio/commit/149534efc0b02b7d9bb262233327826143bb980c))
* **storage:** open the Copy/Move picker without crashing ([#676](https://github.com/DSestu/sestudio/issues/676)) ([afb62c2](https://github.com/DSestu/sestudio/commit/afb62c211cdaaaeda075caaff4a8159afb46a599))

## [1.18.0](https://github.com/DSestu/sestudio/compare/v1.17.0...v1.18.0) (2026-12-16)


### New features

* **flemmix:** fetch player links through a built-in WARP tunnel ([#673](https://github.com/DSestu/sestudio/issues/673)) ([68e0740](https://github.com/DSestu/sestudio/commit/68e07401f916008d23c15ea0a8d6cac670cfea26))


### Bug fixes

* **flemmix:** run the page's own player signer ([#671](https://github.com/DSestu/sestudio/issues/671)) ([e2e996c](https://github.com/DSestu/sestudio/commit/e2e996c479267a00e8bdf290c72d4245a990a362))

## [1.17.0](https://github.com/DSestu/sestudio/compare/v1.16.0...v1.17.0) (2026-12-09)


### New features

* **creators:** new since last visit, card actions, For you, channel shelves ([#663](https://github.com/DSestu/sestudio/issues/663)) ([ff4de88](https://github.com/DSestu/sestudio/commit/ff4de887cc864b1e0addd32dbe35e6fd35f53679))
* **creators:** related videos, For you and subscriber-only marks ([#662](https://github.com/DSestu/sestudio/issues/662)) ([345571b](https://github.com/DSestu/sestudio/commit/345571b008b6afbb3b97e8044c928a32e855c8be))
* **home:** YouTube For you widget, and search inside a channel ([#668](https://github.com/DSestu/sestudio/issues/668)) ([f0aea91](https://github.com/DSestu/sestudio/commit/f0aea91fa8302df0000831113dce70d6bba022f2))
* **search:** channels and videos in Everything ([#667](https://github.com/DSestu/sestudio/issues/667)) ([4ccdafa](https://github.com/DSestu/sestudio/commit/4ccdafae1b5bcf733e181b879f1b89356983b305))
* **settings:** motion on Storage, Video and Music ([#669](https://github.com/DSestu/sestudio/issues/669)) ([6894c26](https://github.com/DSestu/sestudio/commit/6894c2609b7ab2e66e3e4c6b920314e2fe04490b))
* **sites:** add Flemmix (ex-Wiflix) as a source ([#664](https://github.com/DSestu/sestudio/issues/664)) ([59640fa](https://github.com/DSestu/sestudio/commit/59640fa6a30b4abe645ec88a7146557147f03a54))
* **sites:** Flemmix in Discover, and ranked before FStream ([#666](https://github.com/DSestu/sestudio/issues/666)) ([fc71bff](https://github.com/DSestu/sestudio/commit/fc71bfffcdd7006f50237e8f3a400cfb337360b5))
* **watch:** AI frames on YouTube and Twitch ([#656](https://github.com/DSestu/sestudio/issues/656)) ([5877d8b](https://github.com/DSestu/sestudio/commit/5877d8b73ea2b4e12d382781c7fc261686183ca1))
* **watch:** performance panel as KPI cards and a quality × rate matrix ([#670](https://github.com/DSestu/sestudio/issues/670)) ([20d2bfa](https://github.com/DSestu/sestudio/commit/20d2bfa543fd0ce551d2002ef5ff1781a5d30e40))
* **watch:** performance panel names what limits playback ([#659](https://github.com/DSestu/sestudio/issues/659)) ([6a396d1](https://github.com/DSestu/sestudio/commit/6a396d174f4bae6de4d1f15516d0a8f80d0c5f08))
* **watch:** Up next for videos, Related tab, corner countdown ([#665](https://github.com/DSestu/sestudio/issues/665)) ([994c238](https://github.com/DSestu/sestudio/commit/994c2382481dcde01327ccbc91131bfbd16f5562))


### Bug fixes

* **bflix:** skip a dead master so the next server plays ([#658](https://github.com/DSestu/sestudio/issues/658)) ([cd81e9d](https://github.com/DSestu/sestudio/commit/cd81e9d43245f2728ad78f885d29febe9cc403d5))
* **music:** keep the transport under a title that wraps to two lines ([#660](https://github.com/DSestu/sestudio/issues/660)) ([91ba874](https://github.com/DSestu/sestudio/commit/91ba874f0b85b5784c12273b3d0403ced7134ca0))


### Code refactoring

* **sites:** move fstream's DLE Discover code into a shared mixin ([#661](https://github.com/DSestu/sestudio/issues/661)) ([9b1c85f](https://github.com/DSestu/sestudio/commit/9b1c85f6244565b830d5bb08c6ec69eb489c8c9d))

## [1.16.0](https://github.com/DSestu/sestudio/compare/v1.15.0...v1.16.0) (2026-12-07)


### New features

* a title's watch, watchlist and favourite toggles sit in its header instead of behind ⋯ ([#653](https://github.com/DSestu/sestudio/issues/653)) ([caff3d9](https://github.com/DSestu/sestudio/commit/caff3d95d772484a1a9faaeb2de7975796e45e97))
* default source order is anime sites first and bflix hosts first, and Reset restores it for sites too ([#647](https://github.com/DSestu/sestudio/issues/647)) ([21a626d](https://github.com/DSestu/sestudio/commit/21a626d50683dedbf0696a0f0c897aafc26ba518))
* Settings › Storage switches between Video and Music, sorted by where files live, and Servers is now Remote sestudio servers ([#640](https://github.com/DSestu/sestudio/issues/640)) ([c2dc731](https://github.com/DSestu/sestudio/commit/c2dc7316c8e71d034d49ced2b4d250e8b9a64f7b))
* **watch:** one pill for language and source, and the sources panel lists where to watch ([#654](https://github.com/DSestu/sestudio/issues/654)) ([6da63f2](https://github.com/DSestu/sestudio/commit/6da63f2f561fc044826698852172c3fa4416ede3))


### Bug fixes

* a restart frees watcher downloads left queued by the last run again: the tidy-up called the reset where it no longer lives ([#645](https://github.com/DSestu/sestudio/issues/645)) ([d75625c](https://github.com/DSestu/sestudio/commit/d75625c8c1b7a7a95bd9a3e85113626f39db08e2))
* AI frames no longer tremble: TensorRT draws in half precision again, as INT8 put five times the error into each frame ([#650](https://github.com/DSestu/sestudio/issues/650)) ([943fa30](https://github.com/DSestu/sestudio/commit/943fa30891ba3018ab574a2fe5db5fd00d3dc517))
* AI frames ready on the server reach the player: a swap that came back at the source's rate is asked again a segment later ([#642](https://github.com/DSestu/sestudio/issues/642)) ([07a64a3](https://github.com/DSestu/sestudio/commit/07a64a3b2d051d5ce6932388a311ba73cc6eec36))
* BFlix loads: browser plays flixhq/allmovies/yflix qualities directly, dead servers replaced, re-encode capped at 1080p, 429 retried ([#646](https://github.com/DSestu/sestudio/issues/646)) ([3aeadad](https://github.com/DSestu/sestudio/commit/3aeadad393e03304e53a71ada7e381507e6566ea))
* **frontend:** lint passes again ([#655](https://github.com/DSestu/sestudio/issues/655)) ([78321d3](https://github.com/DSestu/sestudio/commit/78321d3bfbe194a563b88098a69483d52b7dafc9))
* fstream's uqload, voe and filmoon links resolve again: the fsprotect.link wrapper is unwrapped ([#649](https://github.com/DSestu/sestudio/issues/649)) ([621d264](https://github.com/DSestu/sestudio/commit/621d264a37cb7217c83adeeff5c8d775a2bb0561))
* fsvid streams play again: the proxy asks for br like a browser, and refuses a playlist that lists itself ([#638](https://github.com/DSestu/sestudio/issues/638)) ([d367ff3](https://github.com/DSestu/sestudio/commit/d367ff37c3ab0c156fe37125b9787d0c4f5c686b))
* luluvid resolves again on its live domain, and voe slots holding a MixDrop link play ([#651](https://github.com/DSestu/sestudio/issues/651)) ([4231331](https://github.com/DSestu/sestudio/commit/4231331e0ee004794d53d3f8bb967054915d29b9))
* **music:** skip the library scan at startup once mixes are migrated ([#652](https://github.com/DSestu/sestudio/issues/652)) ([c0c5b61](https://github.com/DSestu/sestudio/commit/c0c5b619f7d2bafefb3e740b36605ccb1ff933a8))
* still shots no longer tremble with AI frames: a picture that does not change is repeated, not redrawn softer by RIFE ([#643](https://github.com/DSestu/sestudio/issues/643)) ([13db59f](https://github.com/DSestu/sestudio/commit/13db59fed250da583dd29a9f412764cf98f24fb7))


### Performance improvements

* a title on disk opens at once: its episodes come from the client's listing, and the player skips the playlist check ([#644](https://github.com/DSestu/sestudio/issues/644)) ([37c5cba](https://github.com/DSestu/sestudio/commit/37c5cba50555182dfee60808af2fff33e15d353c))
* AI frames at 1080p 120 fps: INT8 TensorRT, threaded pipeline, speed judged at 1080p ([#641](https://github.com/DSestu/sestudio/issues/641)) ([cd0557a](https://github.com/DSestu/sestudio/commit/cd0557aabeb3e279026ee8a65b71f05cfc29f1ca))
* UniqueStream plays its own 720p and 1080p in the browser instead of a server re-encode ([#648](https://github.com/DSestu/sestudio/issues/648)) ([f0315f1](https://github.com/DSestu/sestudio/commit/f0315f1feb86f3adeee5f3ccc5171b0b3fba6fcf))

## [1.15.0](https://github.com/DSestu/sestudio/compare/v1.14.0...v1.15.0) (2026-12-05)


### New features

* play straight from the Music library, and + fills what plays ([#634](https://github.com/DSestu/sestudio/issues/634)) ([8ddf03f](https://github.com/DSestu/sestudio/commit/8ddf03f6794e40536aa1f5851a22c545de212ba1))


### Bug fixes

* a TV slow to start playing is still cast and shown, and every page finds a DLNA cast it lost or did not start ([#637](https://github.com/DSestu/sestudio/issues/637)) ([6b68afc](https://github.com/DSestu/sestudio/commit/6b68afc1fee8598ad6602a5ad61514df64a3dd2e))
* streams, subtitles and icons load again on newer Starlette, and start scripts pin dependencies to uv.lock ([#636](https://github.com/DSestu/sestudio/issues/636)) ([60206e6](https://github.com/DSestu/sestudio/commit/60206e6273545781dedd4e83104258541b601023))

## [1.14.0](https://github.com/DSestu/sestudio/compare/v1.13.0...v1.14.0) (2026-12-02)


### New features

* on a desktop the tape folds to its minimap once you build the Queue, giving the list the room ([#633](https://github.com/DSestu/sestudio/issues/633)) ([ef1bea4](https://github.com/DSestu/sestudio/commit/ef1bea424a42fb2bf1cfe3d621905ea6b82c3f2b))
* the Queue speaks only for rough joins, sums them up in one line, and can fix them all at once ([#632](https://github.com/DSestu/sestudio/issues/632)) ([1960abd](https://github.com/DSestu/sestudio/commit/1960abd4a7c259a19a543bdc7d045a824f47702b))


### Bug fixes

* a YouTube or Twitch cast to a Chromecast plays at the source's best, and its own qualities can be picked from the casting panel ([#606](https://github.com/DSestu/sestudio/issues/606)) ([77aa96b](https://github.com/DSestu/sestudio/commit/77aa96bdb84caf35203d6c2fc372ecef5dd1f21e))
* the Music page waits for the library instead of saying it is empty, names the search on the tape, and counts the same tracks as the explorer ([#629](https://github.com/DSestu/sestudio/issues/629)) ([6af9531](https://github.com/DSestu/sestudio/commit/6af9531de4762f8d41279cbd4c523ca861319fb3))


### Documentation

* the Music Queue gets room: the tape folds once you build, and only rough joins speak ([#631](https://github.com/DSestu/sestudio/issues/631)) ([315da56](https://github.com/DSestu/sestudio/commit/315da567f029e338b1ddaa427cd34b77eef32309))

## [1.13.0](https://github.com/DSestu/sestudio/compare/v1.12.0...v1.13.0) (2026-12-02)


### New features

* a box's media server opens as a read-only storage, here or through a phone: its films list, play and copy home, live TV left out ([#601](https://github.com/DSestu/sestudio/issues/601)) ([b7cced9](https://github.com/DSestu/sestudio/commit/b7cced9d43fdff9b1473d2282d529489095e2a2a))
* a downloaded file can be played, cast and deleted from any storage, not only the download folder ([#572](https://github.com/DSestu/sestudio/issues/572)) ([55ebfa2](https://github.com/DSestu/sestudio/commit/55ebfa2da8b82506e28bf1859628dddfcf0b8705))
* a Filter field in the music explorer narrows the tree in place, keeping the folders and groups around each match ([#568](https://github.com/DSestu/sestudio/issues/568)) ([183938a](https://github.com/DSestu/sestudio/commit/183938a41ec170c2292457235c1ac92f52e09e30))
* a flow can play from a library, artist, album or genre, each Only or Lean on it ([#531](https://github.com/DSestu/sestudio/issues/531)) ([a00f5de](https://github.com/DSestu/sestudio/commit/a00f5dee333c60f29b60bcdeea12535b1183a607))
* a folder, album, artist or genre opens the tape in Best blend; the whole library stays Grouped ([#589](https://github.com/DSestu/sestudio/issues/589)) ([c3daddd](https://github.com/DSestu/sestudio/commit/c3dadddabd1959954cce8fc1fb9152a9d29838db))
* a Freebox pairs from Nearby through Freebox OS: its disks are listed, and its file sharing turns on only after asking ([#602](https://github.com/DSestu/sestudio/issues/602)) ([74f999a](https://github.com/DSestu/sestudio/commit/74f999a2d93309070db26bb3331b8102e5a57013))
* a mix is a playlist in Blend mode, built in the board: drops pin where they land, re-orders keep rows in place, and the order locks on Play ([#586](https://github.com/DSestu/sestudio/issues/586)) ([5cdc3ae](https://github.com/DSestu/sestudio/commit/5cdc3ae3bada1001800a8aa19ffcb465013bb746))
* a new playlist opens empty in the editor, with numbered slots to drag into (phones: Library and Online buttons) ([#527](https://github.com/DSestu/sestudio/issues/527)) ([d58ce6e](https://github.com/DSestu/sestudio/commit/d58ce6ed98ac6c05fadbffa427929b6d39fab06b))
* a phone connected to home offers itself as the bridge from Nearby, asked once on the phone, with nothing to do on the desktop; Stop takes it back ([#605](https://github.com/DSestu/sestudio/issues/605)) ([38c7cf9](https://github.com/DSestu/sestudio/commit/38c7cf92054399be7b000dc5feda88d183f4b912))
* a share found through a bridge opens there, in memory only, and shows here inside the bridge's card, with Disconnect keeping its login ([#592](https://github.com/DSestu/sestudio/issues/592)) ([336f5f8](https://github.com/DSestu/sestudio/commit/336f5f8bd355d1c5ade9a0f114aace36d31ff84c))
* a share opens by itself when its bridge is back on the same Wi-Fi; away, Media says which Wi-Fi brings it back and copies wait for it ([#595](https://github.com/DSestu/sestudio/issues/595)) ([8d7c29a](https://github.com/DSestu/sestudio/commit/8d7c29a4bc2158bd7ad7836da67eb7bd8bf2a3d4))
* a storage that is switched off no longer stalls the app: its titles stay, greyed, with when it went away, and it comes back by itself ([#574](https://github.com/DSestu/sestudio/issues/574)) ([0487d40](https://github.com/DSestu/sestudio/commit/0487d400cba02f3dc453a0b8d7d8eeda6c8f1fa6))
* Add a storage › Nearby looks for shares on this server's network or a bridge's, by mDNS, SSDP and the box's ports ([#591](https://github.com/DSestu/sestudio/issues/591)) ([7c2ede3](https://github.com/DSestu/sestudio/commit/7c2ede3b3fae56e364cc2e99efc4c1f5bd879a6b))
* Add a storage › Server says how to reach another home's box without a phone there ([#596](https://github.com/DSestu/sestudio/issues/596)) ([8b8ab98](https://github.com/DSestu/sestudio/commit/8b8ab98f0fe983765e681c70fe2ca67e05c6e51c))
* Add a storage takes an SMB, SFTP or FTP server directly, with a Test button, and its card shows where it is ([#580](https://github.com/DSestu/sestudio/issues/580)) ([2e0b173](https://github.com/DSestu/sestudio/commit/2e0b17352f809bc02b65c70c76567557a8e1f340))
* album and artist pages get Play as a flow, beside Play and Shuffle ([#534](https://github.com/DSestu/sestudio/issues/534)) ([4d9fe1a](https://github.com/DSestu/sestudio/commit/4d9fe1a8589890b6be0ff122310a57befda1f0b6))
* an FTP, SFTP or SMB server can be added as a storage, its password kept apart in secrets.json ([#577](https://github.com/DSestu/sestudio/issues/577)) ([ec99545](https://github.com/DSestu/sestudio/commit/ec99545610b52ead8500b86b07f60cb3f519315f))
* an FTP, SFTP or SMB storage that holds music is a music library: listed, played and analysed through the relay ([#581](https://github.com/DSestu/sestudio/issues/581)) ([fe9198d](https://github.com/DSestu/sestudio/commit/fe9198dbdc394c60077d5d6225d94a2ea5fc5b99))
* another sestudio can be a bridge: its card says which Wi-Fi it is on, read on Android with a one-time location question ([#588](https://github.com/DSestu/sestudio/issues/588)) ([4a1cc3b](https://github.com/DSestu/sestudio/commit/4a1cc3bfc2964f215cf02797e09c83841f1e4bbf))
* another sestudio's films can be a storage here: listed beside yours and played through this server with its share token ([#583](https://github.com/DSestu/sestudio/issues/583)) ([e2726e4](https://github.com/DSestu/sestudio/commit/e2726e47235efe7935c8614240c46c6bf2515407))
* Best blend orders any set, weighted by Blend by and the harmony moves; tracks carry their file path ([#551](https://github.com/DSestu/sestudio/issues/551)) ([a8acc88](https://github.com/DSestu/sestudio/commit/a8acc8858ae7be3575ea155ad04cc3327ecd1422))
* Best blend tries a few openers and weighs clashes more when harmony leads, so no Blend by preset leaves a clash on a crowded set ([#564](https://github.com/DSestu/sestudio/issues/564)) ([d91cc9c](https://github.com/DSestu/sestudio/commit/d91cc9c4fc02ba2609df52c1f35be05159916899))
* Blend by sets what Best blend cares about, harmony, mood, energy or genre, on a radar with presets, and how welcome each key move is ([#560](https://github.com/DSestu/sestudio/issues/560)) ([2eb886e](https://github.com/DSestu/sestudio/commit/2eb886e5102e283eda3472fd5ac2f48cfe4fe180))
* Blend, one soft score for how well a track follows another, the same on server and app ([#539](https://github.com/DSestu/sestudio/issues/539)) ([8252869](https://github.com/DSestu/sestudio/commit/8252869d7b5a78e032b1701eeda6f5fa38636437))
* downloads are saved on the storage picked for them, and refused at once with the reason when it is offline or full ([#576](https://github.com/DSestu/sestudio/issues/576)) ([ba2544d](https://github.com/DSestu/sestudio/commit/ba2544d2774fcdfce0c3bbde8304708ca7f9446d))
* energy is a level on a fixed scale, shown as a bar and a number instead of four words ([#538](https://github.com/DSestu/sestudio/issues/538)) ([eaf90e8](https://github.com/DSestu/sestudio/commit/eaf90e8ea4cb2bfff90780599aa7804cd44ceebb))
* every join shows how well it blends, a ring that opens what each layer gave ([#544](https://github.com/DSestu/sestudio/issues/544)) ([0711c2e](https://github.com/DSestu/sestudio/commit/0711c2e45023aff80cc8f04810b5bae55a68a221))
* every track plays and draws at -14 LUFS ([#536](https://github.com/DSestu/sestudio/issues/536)) ([40844fc](https://github.com/DSestu/sestudio/commit/40844fcd5c64ce64bd9f94e3ae043c376aaef649))
* files can be copied or moved between storages by the server: checked before any original is deleted, with progress, pause and cancel ([#584](https://github.com/DSestu/sestudio/issues/584)) ([50936c8](https://github.com/DSestu/sestudio/commit/50936c8cf80083567f2edba1aa41f9bc38cc056c))
* files can be copied or moved to another storage from a title's files, the Tree and Browse, with a folder chooser and progress in the Queue ([#585](https://github.com/DSestu/sestudio/issues/585)) ([51a37dc](https://github.com/DSestu/sestudio/commit/51a37dc05877bc40e29d1dd0d42b373f6032ff1f))
* films copy both ways through a bridge, and a move to or from their share asks first ([#594](https://github.com/DSestu/sestudio/issues/594)) ([ca8fdb3](https://github.com/DSestu/sestudio/commit/ca8fdb3f0b8d54b4977215768f4de4933c0c771d))
* films on an FTP, SFTP or SMB storage are listed and play like files on disk, read through a relay on this server ([#578](https://github.com/DSestu/sestudio/issues/578)) ([14085ec](https://github.com/DSestu/sestudio/commit/14085ec84a41f37b08b004035f53819304235818))
* Fits after it, the orbit and Fits next rank by the Blend under your Blend by weights and Harmony moves ([#566](https://github.com/DSestu/sestudio/issues/566)) ([5661cd4](https://github.com/DSestu/sestudio/commit/5661cd44cb6ea20b3a7c4f22feb573e8292a2507))
* Fits next and the queue rank by Blend, and an energy lean ranks instead of filtering ([#543](https://github.com/DSestu/sestudio/issues/543)) ([1f50175](https://github.com/DSestu/sestudio/commit/1f50175cb58075f43f100035684055676d9739f6))
* Flows and Mixes open from the Music explorer instead of tabs, groups play as a flow from their row, and the page fits a phone ([#561](https://github.com/DSestu/sestudio/issues/561)) ([dc78016](https://github.com/DSestu/sestudio/commit/dc780160b836d2b734043178aa9afcbb7ba1e1b6))
* flows pick each track by how well it blends with the last, leaning up, level or down ([#540](https://github.com/DSestu/sestudio/issues/540)) ([deb6efa](https://github.com/DSestu/sestudio/commit/deb6efa860fd0d4356ee517e61bbd341f7b26bfd))
* library rows and genre chips open Play as a flow too ([#535](https://github.com/DSestu/sestudio/issues/535)) ([ad4b06b](https://github.com/DSestu/sestudio/commit/ad4b06b847a1f92d6d0c713c54921a82494fefce))
* Media shows one storage at a time, with a switcher in its header to change storage or see them all ([#573](https://github.com/DSestu/sestudio/issues/573)) ([72a05d1](https://github.com/DSestu/sestudio/commit/72a05d1ae1b283ac75a5a76341a32971fe56cce1))
* Nearby checks each place it finds with no login first, lists its shares and whether each can be read and written, and Open fills in the share and login ([#597](https://github.com/DSestu/sestudio/issues/597)) ([49c2113](https://github.com/DSestu/sestudio/commit/49c21130e74cd2fb9394d6e784f579f352cf4417))
* Nearby finds Windows PCs and modern NAS by WS-Discovery, and names boxes: Freebox by generation, Livebox, Bbox ([#599](https://github.com/DSestu/sestudio/issues/599)) ([0b467e1](https://github.com/DSestu/sestudio/commit/0b467e15c996a28029526babd36e13d9f38dce89))
* Nearby says when an SMB share needs a login or encrypts, with Log in on that share ([#600](https://github.com/DSestu/sestudio/issues/600)) ([508ccbe](https://github.com/DSestu/sestudio/commit/508ccbec52fb90191cd177c5725a55f8541ea624))
* one Music search box for names and sounds: mood words and a tempo become chips, the tape narrows live and the explorer lists online results first ([#556](https://github.com/DSestu/sestudio/issues/556)) ([2d9410a](https://github.com/DSestu/sestudio/commit/2d9410a6669fc5632343d67555cad75363df50a7))
* Right now starts at a level and holds, and each flow row says its moves over the shape it really plays ([#542](https://github.com/DSestu/sestudio/issues/542)) ([c75a830](https://github.com/DSestu/sestudio/commit/c75a830f6284506d32de62752ff9e8713f62cd28))
* select tracks on the Music tape and in the set by click, Ctrl, Shift or a box, then drag, add or remove them together ([#558](https://github.com/DSestu/sestudio/issues/558)) ([b11f86f](https://github.com/DSestu/sestudio/commit/b11f86f820b58ad59abd25e45a1811dca10e39ec))
* Settings › Storage lists every storage as a disk card, to add a folder, share or mount, say what it holds and pick where downloads go ([#575](https://github.com/DSestu/sestudio/issues/575)) ([45fb167](https://github.com/DSestu/sestudio/commit/45fb1670abfb7715451e5fb0a4fe86a0b536f421))
* switched to home, the phone serves a film of a share it holds itself, so a TV next to it plays it without the round trip home ([#593](https://github.com/DSestu/sestudio/issues/593)) ([4dfcd92](https://github.com/DSestu/sestudio/commit/4dfcd926a0fbe41c3ddca1dea22f020caa0c05a3))
* the flow editor leans Lift, Hold or Ease, sets each lane Must, Prefer or Ignore, and shows what it would play ([#541](https://github.com/DSestu/sestudio/issues/541)) ([20560a4](https://github.com/DSestu/sestudio/commit/20560a4c3efbf86ba1b14344ef915bf4904c5526))
* the Flows tab as one column of flows that say what they do and what they play ([#532](https://github.com/DSestu/sestudio/issues/532)) ([01f1436](https://github.com/DSestu/sestudio/commit/01f14362bb1979cd9bdb53368e3638159103cbea))
* the Flows tab plays from the sources in its From bar, each Only or Lean on it ([#533](https://github.com/DSestu/sestudio/issues/533)) ([2dd5148](https://github.com/DSestu/sestudio/commit/2dd514822f8eceba955ce61d436601b3b73ba65a))
* the music explorer is the page's one search, merges online results, and a Queue waits in the centre ([#604](https://github.com/DSestu/sestudio/issues/604)) ([eabd68a](https://github.com/DSestu/sestudio/commit/eabd68ae9e4f07a8b6cc14f0c0be5d2dfcf224ad))
* the music page explains its words — Blend, Fits, Orbit, joins and the rest — on hover, long-press or focus ([#622](https://github.com/DSestu/sestudio/issues/622)) ([173307d](https://github.com/DSestu/sestudio/commit/173307d30b07f5afdfa394a68d5ac828a36993f3))
* the Music page has a set under the tape: drop or add anything into it, pin tracks in place, Best blend the rest, then play, queue, save or play it as a flow ([#557](https://github.com/DSestu/sestudio/issues/557)) ([d28454e](https://github.com/DSestu/sestudio/commit/d28454ee42996903a45eb491c663308bd8a11c31))
* the Music page is one surface: an explorer with an icon rail, groupings and a file-explorer mode beside a grouped list ([#552](https://github.com/DSestu/sestudio/issues/552)) ([ee26a38](https://github.com/DSestu/sestudio/commit/ee26a382a5ea31317135593e0d9d100f15e635c8))
* the Music page's centre is a tape: every track a sigil sized by its length, grouped like the explorer, with Best blend, colour and a minimap ([#554](https://github.com/DSestu/sestudio/issues/554)) ([bfb2d22](https://github.com/DSestu/sestudio/commit/bfb2d22e9a2309dc693503ebfefdc4b06e97c4de))
* the Music page's right column shows the selected track: its facts, energy and sections, spectrum, balance and harmony, an orbit of the library around it and what fits after it; a hover card on every track ([#555](https://github.com/DSestu/sestudio/issues/555)) ([b32ec8c](https://github.com/DSestu/sestudio/commit/b32ec8c6176f6fb2c74ffd8fb121d252af636853))
* the music queue can be cleared from its menu, keeping the playing track, with an Undo ([#609](https://github.com/DSestu/sestudio/issues/609)) ([edcbd1d](https://github.com/DSestu/sestudio/commit/edcbd1d06dc2f6f049f4be20ed218483b744c659))
* the Music set lists its tracks under the lane with every join, flags clashes and jumps, and fixes them with a bridge, a better spot or Fix all ([#559](https://github.com/DSestu/sestudio/issues/559)) ([72e4001](https://github.com/DSestu/sestudio/commit/72e40012a9d724a25c02e03af11834182a4c5f69))
* the playlist timeline speaks the flow editor's language: Energy, Genre and Harmony lanes ([#530](https://github.com/DSestu/sestudio/issues/530)) ([ed376ed](https://github.com/DSestu/sestudio/commit/ed376ed5db86a2c4aa9b186fea3342efa5d61d05))
* the server keeps one list of storages (download folder, music folders, other servers), the start of several storage locations ([#571](https://github.com/DSestu/sestudio/issues/571)) ([d03ac00](https://github.com/DSestu/sestudio/commit/d03ac009fe9b4a8de53415fa2da7c7198b3d69b3))
* the set builder starts at a level and leans, and the smart-list energy rule is a level slider ([#545](https://github.com/DSestu/sestudio/issues/545)) ([67ab3ea](https://github.com/DSestu/sestudio/commit/67ab3eaff63997a8d619956899e2d42846634d50))
* tune Blend so lifts climb and eases fall in small steps, values set on the real library ([#546](https://github.com/DSestu/sestudio/issues/546)) ([eb70fe1](https://github.com/DSestu/sestudio/commit/eb70fe1edc4b17e2bbf5b5f96172504fb21f64f7))
* watchers check on a per-source default, set in Settings ([#504](https://github.com/DSestu/sestudio/issues/504)) ([74a626c](https://github.com/DSestu/sestudio/commit/74a626cd9926b5ed90a5b394cb7c5ff6034152fe))
* wav files are music: listed, analysed, played and cast ([#547](https://github.com/DSestu/sestudio/issues/547)) ([78223be](https://github.com/DSestu/sestudio/commit/78223bed250b205ecb4a58eae25c5c7a3c847651))


### Bug fixes

* a dead share, peer, ffmpeg or yt-dlp now fails cleanly instead of freezing downloads, transfers or analysis, and a restart leaves nothing stuck ([#618](https://github.com/DSestu/sestudio/issues/618)) ([5ddb30c](https://github.com/DSestu/sestudio/commit/5ddb30cdb54f8a898e5661b018528999240cd933))
* a film with no similar titles beside it plays across the full width of the watch page, not in a narrow centred column ([#607](https://github.com/DSestu/sestudio/issues/607)) ([89d387f](https://github.com/DSestu/sestudio/commit/89d387fbd7312a4140a64f18ef1a5ba03aaded94))
* a local disk waking from sleep stays online instead of showing offline, and a check that answers late counts at once ([#603](https://github.com/DSestu/sestudio/issues/603)) ([863d87f](https://github.com/DSestu/sestudio/commit/863d87f65882d26d3fbd3cc1ef6368d0eab1809a))
* a transposition is a last resort, ranked after every shared-notes move and just ahead of a clash ([#529](https://github.com/DSestu/sestudio/issues/529)) ([b8b4e6c](https://github.com/DSestu/sestudio/commit/b8b4e6c88c226dee704eec6b42a075be7bb5ab6c))
* an unreadable config file is set aside instead of being overwritten with defaults, and settings saved at the same moment no longer lose each other ([#612](https://github.com/DSestu/sestudio/issues/612)) ([d4999cb](https://github.com/DSestu/sestudio/commit/d4999cb542d26fe1f31674a5c6164eb4a7df95fc))
* another device on the network can no longer launch programs or rebind into the server, and moves and short downloads no longer lose files ([#611](https://github.com/DSestu/sestudio/issues/611)) ([3dfd376](https://github.com/DSestu/sestudio/commit/3dfd37664b0966aeccde259555014cd927595551))
* BFlix plays again: vidnest moved its API to promox.vidnest.fun, and a future move is now picked up from its player bundle on its own ([#610](https://github.com/DSestu/sestudio/issues/610)) ([aea15aa](https://github.com/DSestu/sestudio/commit/aea15aa7cdf449b3dfba56ee54a3dc1590bd32c3))
* nothing of sestudio is written on a share: access is asked, not tried, and a cut copy's .part is removed; guest SMB shares open ([#598](https://github.com/DSestu/sestudio/issues/598)) ([5715e0b](https://github.com/DSestu/sestudio/commit/5715e0bf6a58a08b69b48520b0567a24b013aeca))
* on a phone a tapped track opens a sheet with Play, Play next and Queue, and a failed link says so with Retry ([#619](https://github.com/DSestu/sestudio/issues/619)) ([7fe3cee](https://github.com/DSestu/sestudio/commit/7fe3cee89579954204f71d86c5d840fef8f54049))
* on phones, Home widgets are as tall as their content, without a blank strip under the posters ([#579](https://github.com/DSestu/sestudio/issues/579)) ([f364ddf](https://github.com/DSestu/sestudio/commit/f364ddf2127ae30a6e4509ba40eda716ecee617b))
* saving the Queue as a playlist asks for the name in the app, warns about a name already taken, and Backspace no longer removes a queued track ([#623](https://github.com/DSestu/sestudio/issues/623)) ([cf2bc65](https://github.com/DSestu/sestudio/commit/cf2bc65e372b85f8a7209e7d259e66ccfba3b850))
* the music explorer opens with lists and flows folded, its key hint goes once used, the bell shows a dot on the Music page, and controls share one look ([#626](https://github.com/DSestu/sestudio/issues/626)) ([8d932f8](https://github.com/DSestu/sestudio/commit/8d932f86434577708c654703a6155cda9b174500))
* the music no longer speeds up and slows down when the player opens, at random times or during beat-synced blends ([#569](https://github.com/DSestu/sestudio/issues/569)) ([7522cad](https://github.com/DSestu/sestudio/commit/7522cad870dfade6824a64cf15096bacd05d70ef))
* the music page meets contrast at 12px, the tape and queue work from the keyboard, and screen readers hear what's playing and what changed ([#625](https://github.com/DSestu/sestudio/issues/625)) ([dd7b9db](https://github.com/DSestu/sestudio/commit/dd7b9dbc80d1ef3f7ac2b1ffc883ee3ad58373cc))
* the music page says it is reading the analysis while summaries load, instead of showing every track as unread ([#616](https://github.com/DSestu/sestudio/issues/616)) ([65c4816](https://github.com/DSestu/sestudio/commit/65c481614f5964f0639ed40a2bd041cc83ee81f5))
* the Music page works from the keyboard: arrows walk the tape, set items and explorer tools take focus, and closing a panel returns focus to its opener ([#562](https://github.com/DSestu/sestudio/issues/562)) ([7cdc322](https://github.com/DSestu/sestudio/commit/7cdc322b4e9eed9481493f0cccb06ab58118e7bb))
* the Music page's columns reach the player bar, rail menus are no longer clipped, group headers stay in view and scrollbars are thin ([#567](https://github.com/DSestu/sestudio/issues/567)) ([e1775e0](https://github.com/DSestu/sestudio/commit/e1775e0522c5d1d950b2eeaae49f5835e06f0216))
* the Music page's last rough edges: the phone bell shows a dot, phone lengths read in hours, headings follow the page outline, and chevrons are drawn icons ([#627](https://github.com/DSestu/sestudio/issues/627)) ([6962ee3](https://github.com/DSestu/sestudio/commit/6962ee39b32c5d681fbf145dc5759d2d55d92b76))
* the music player bar always names the playing track, its title opens the player, and Close replaces the red Stop ([#614](https://github.com/DSestu/sestudio/issues/614)) ([b501b82](https://github.com/DSestu/sestudio/commit/b501b82447ff0b308329b9fed8d36da6c724e45f))
* the music tape bar splits into what you see and how it's shown, with visible labels; on a phone one View button holds order and colour ([#617](https://github.com/DSestu/sestudio/issues/617)) ([aeface6](https://github.com/DSestu/sestudio/commit/aeface6d3967e0d0c4dc502dbf86c56f5fbbf1ff))
* the music track panel puts facts and Play first, folds spectrum, balance and harmony, and Orbit's labels no longer cross its rings ([#621](https://github.com/DSestu/sestudio/issues/621)) ([88e9373](https://github.com/DSestu/sestudio/commit/88e937383bbfb9512398c6011b586009c7adee3e))
* the video mini-player joins onto the music bar as one dock instead of covering it, and a video that can't play shows a compact Can't play state ([#570](https://github.com/DSestu/sestudio/issues/570)) ([ac457a2](https://github.com/DSestu/sestudio/commit/ac457a2912e3bd4166f7ed95f6cbf028d1183bfc))
* the Windows build works again: the hover-card hook no longer shares its file name with HoverCard.tsx ([#565](https://github.com/DSestu/sestudio/issues/565)) ([efed3bd](https://github.com/DSestu/sestudio/commit/efed3bd40e9a329bba93ecda223b45dfa5296a97))
* through another server, "Source" quality becomes Auto so a 4K file starts over the tunnel ([#523](https://github.com/DSestu/sestudio/issues/523)) ([f09b1d7](https://github.com/DSestu/sestudio/commit/f09b1d7429573e90ff0e244e72683591ed9b4174))


### Code refactoring

* the video streaming, TV and watcher code each live in their own module instead of three oversized files ([#628](https://github.com/DSestu/sestudio/issues/628)) ([dcb71d8](https://github.com/DSestu/sestudio/commit/dcb71d82018a37ad0ba413a54a6ecbcb7f06a991))
* unused server code and routes are removed, and errors, ffmpeg probes and database transactions each go through one helper ([#624](https://github.com/DSestu/sestudio/issues/624)) ([f0f56d4](https://github.com/DSestu/sestudio/commit/f0f56d40b0b716304efa01fb14c7d35ac6300778))


### Miscellaneous Chores

* the live preview also prints its Tailscale URL, for working remotely ([#525](https://github.com/DSestu/sestudio/issues/525)) ([aa3f0f5](https://github.com/DSestu/sestudio/commit/aa3f0f5d7f1660788dea5640a3db25536a74fe8f))
* the live preview answers on its Tailscale name, so a remote PC can open it by name ([#526](https://github.com/DSestu/sestudio/issues/526)) ([0417ae1](https://github.com/DSestu/sestudio/commit/0417ae1e5e0a7f723dbb880677a2c38a7ce78e75))


### Documentation

* Blend spec, one soft score for what comes next, with its mockup board ([#537](https://github.com/DSestu/sestudio/issues/537)) ([42204b6](https://github.com/DSestu/sestudio/commit/42204b60ae038d57742e724483c6590d4378485c))
* spec for the Flows tab redesign and flows from a source ([#528](https://github.com/DSestu/sestudio/issues/528)) ([9e9cbf9](https://github.com/DSestu/sestudio/commit/9e9cbf9781e5026603afa2b99072ef077b231053))
* spec, plan and phone + desktop mockups for the Music page fixes from the 2026-12-02 critique ([#613](https://github.com/DSestu/sestudio/issues/613)) ([e7dfea3](https://github.com/DSestu/sestudio/commit/e7dfea3135e02e398e5df02c657fc62849c7930b))
* storage phase 3, a phone as a bridge to another home's network: stories, answers, picked screens and build plan ([#587](https://github.com/DSestu/sestudio/issues/587)) ([9d90e19](https://github.com/DSestu/sestudio/commit/9d90e19cc787bdd1873bf41ebe73050cfa0a4f97))


### Performance improvements

* a restart no longer re-reads every track's tags, storage checks run side by side, and Fits and Bridge suggestions stop rescanning the whole library ([#620](https://github.com/DSestu/sestudio/issues/620)) ([72413b4](https://github.com/DSestu/sestudio/commit/72413b4dbeacd71441d7ca927dfed30b615ea95c))
* a sleeping disk no longer freezes every request, API responses are compressed, and queueing a season resolves episodes in parallel ([#615](https://github.com/DSestu/sestudio/issues/615)) ([0ddc935](https://github.com/DSestu/sestudio/commit/0ddc935795eea551e72cd14d6a56e62a271664f9))
* Best blend orders a 46-track set in under 100 ms and moves tracks off clashes it used to leave at the end ([#563](https://github.com/DSestu/sestudio/issues/563)) ([dd4bb33](https://github.com/DSestu/sestudio/commit/dd4bb33c8db480c459c187fb9cc17467c7a8e7ae))
* opening the music player no longer waits on the GPU or lays out every queue row ([#548](https://github.com/DSestu/sestudio/issues/548)) ([b11c777](https://github.com/DSestu/sestudio/commit/b11c777a01eb37e4c66e3d3b351346621cd7df2f))
* switching the music player between its views no longer restyles the whole queue ([#550](https://github.com/DSestu/sestudio/issues/550)) ([0af1801](https://github.com/DSestu/sestudio/commit/0af1801880fa47d0fdc8da8d079b57b7996790fd))
* the music player stays mounted when closed, so opening it again skips the mount ([#549](https://github.com/DSestu/sestudio/issues/549)) ([44e8709](https://github.com/DSestu/sestudio/commit/44e87095cca42283e84e79280c094d002f9e6b5e))
* the music queue renders only the rows near the view ([#553](https://github.com/DSestu/sestudio/issues/553)) ([72d70f2](https://github.com/DSestu/sestudio/commit/72d70f22eba50d909a1a1aff102e08a4de70de6f))

## [1.12.0](https://github.com/DSestu/sestudio/compare/v1.11.0...v1.12.0) (2026-11-07)


### New features

* a live-preview skill gives each worktree its own preview URL ([#503](https://github.com/DSestu/sestudio/issues/503)) ([bf94147](https://github.com/DSestu/sestudio/commit/bf9414788b38e701fff1cf09913ad8e9d55a3252))
* a mix as a list: lineage, freeze, pins, read as a flow (lab) ([#491](https://github.com/DSestu/sestudio/issues/491)) ([6598c94](https://github.com/DSestu/sestudio/commit/6598c947437f43a4fdc4c26e0fe9ea67d27c9bac))
* a playlist edit mode: add from your folders or online, Fits follows the pointer, drag anything in ([#511](https://github.com/DSestu/sestudio/issues/511)) ([3ed9b18](https://github.com/DSestu/sestudio/commit/3ed9b183e4d901d75a88051b3bb19b4b1a14f00e))
* a playlist has a Map view that draws its path by mood and energy with what fits ringed, replacing the Explore tab ([#476](https://github.com/DSestu/sestudio/issues/476)) ([875c550](https://github.com/DSestu/sestudio/commit/875c550aaf9eba58354519d4d2451903f1cb4e00))
* a playlist's Fits next panel is one shared list that says why each track fits, filters by Smooth only and energy (more at the theory level), and lists each song once ([#470](https://github.com/DSestu/sestudio/issues/470)) ([278cdba](https://github.com/DSestu/sestudio/commit/278cdba3f4640cbe7ecc38f6060acd87eb24aae8))
* any music list (a library, genre, search, album, artist, smart list or the queue) saves as a playlist, and the queue's Order what's next reorders the tracks after the playing one by harmonic path, tempo or energy arc ([#478](https://github.com/DSestu/sestudio/issues/478)) ([222b95f](https://github.com/DSestu/sestudio/commit/222b95f980fcf02b28b684044408bd3a267b7bc3))
* branch conditions: a fork takes a future after skips, after a while, or after a time ([#493](https://github.com/DSestu/sestudio/issues/493)) ([efb04c7](https://github.com/DSestu/sestudio/commit/efb04c76e56fe31f654c536357b560161574fb95))
* every row of an open playlist shows the track's energy thread along its bottom edge, as the queue does ([#481](https://github.com/DSestu/sestudio/issues/481)) ([3d02e67](https://github.com/DSestu/sestudio/commit/3d02e6784d43ed3ac6cfd9d3fa8fa0b11e6af360))
* fits between any two tracks of the queue: gaps open in place, a rail of rough transitions, Fits next follows playback ([#509](https://github.com/DSestu/sestudio/issues/509)) ([89204b1](https://github.com/DSestu/sestudio/commit/89204b1605d356d6ed3524cce6e8f34676e1ccf5))
* Fits next on any track opens the shared panel beside the list (a sheet on phones), replacing the Tracks tab's Fits after mode ([#474](https://github.com/DSestu/sestudio/issues/474)) ([f1c49f7](https://github.com/DSestu/sestudio/commit/f1c49f7d4acf6f7b6c175529a7c54c29a761e2f2))
* Fits next ranks by the harmony pull and the playing flow (lab) ([#492](https://github.com/DSestu/sestudio/issues/492)) ([c1017e0](https://github.com/DSestu/sestudio/commit/c1017e014ea550d8fd53d3f19f983cacd68f1209))
* flow lab, an interactive prototype of the music flows spec ([#484](https://github.com/DSestu/sestudio/issues/484)) ([d5b6cc6](https://github.com/DSestu/sestudio/commit/d5b6cc695118af49a7ba06114466bd359ab004ca))
* flows and mixes are on the Music page for everyone, no lab flag ([#501](https://github.com/DSestu/sestudio/issues/501)) ([c73e40b](https://github.com/DSestu/sestudio/commit/c73e40b3abb722b95f90556097285c67fe1807f0))
* flows and mixes on the server: generator, documents and API ([#486](https://github.com/DSestu/sestudio/issues/486)) ([26af1af](https://github.com/DSestu/sestudio/commit/26af1af8809fb86d293e8b680b6a97af8bf16c06))
* Flows and Mixes tabs in Music: the dial, flow cards and mixes (lab) ([#488](https://github.com/DSestu/sestudio/issues/488)) ([7611bca](https://github.com/DSestu/sestudio/commit/7611bca0d3f3f7cdc778a79d0cc59fcf744828ea))
* flows keep a key colour, last any number of minutes, and say what fits each stretch ([#496](https://github.com/DSestu/sestudio/issues/496)) ([4d8c5cd](https://github.com/DSestu/sestudio/commit/4d8c5cd7f31ea8d987cef6185a004374a4f7df6a))
* New playlist opens a draft page that starts from a track, from drawn arcs or by hand, and is saved once it has a track; Shape holds Auto-order and Draw the arcs ([#471](https://github.com/DSestu/sestudio/issues/471)) ([dc8147a](https://github.com/DSestu/sestudio/commit/dc8147a70eaa6c76acfa1c822c38fc29142cbe76))
* one sestudio can stand in front of another, over Tailscale (server side) ([#521](https://github.com/DSestu/sestudio/issues/521)) ([eee93f8](https://github.com/DSestu/sestudio/commit/eee93f808e642da68d42ecfefccf710aae806d51))
* Settings › Servers, the "via" chip and the way back when the other server stops answering ([#522](https://github.com/DSestu/sestudio/issues/522)) ([ecf43e2](https://github.com/DSestu/sestudio/commit/ecf43e2669343bd0df5e0672fc77628b9d9c7542))
* tapping a clash or the clash count opens Fits between in the playlist panel, with the best swap, move or keep under it, replacing the Fix dialog ([#473](https://github.com/DSestu/sestudio/issues/473)) ([898a6d5](https://github.com/DSestu/sestudio/commit/898a6d5198ab32d44cac6b581489ce5143ca7107))
* the desktop rail fades and slides in with the music player expanding and out as it returns to full screen, following the drag like the other parts ([#480](https://github.com/DSestu/sestudio/issues/480)) ([c7def4d](https://github.com/DSestu/sestudio/commit/c7def4d4fa3e1662b02bfff3bea76505c5457a0c))
* the flow editor is three lanes of bricks: energy, genre and the key's colour (lab) ([#497](https://github.com/DSestu/sestudio/issues/497)) ([12a294a](https://github.com/DSestu/sestudio/commit/12a294a8e217f69d3dce906d6c2ff16df06444ae))
* the flow editor, desktop and phone (lab) ([#490](https://github.com/DSestu/sestudio/issues/490)) ([bdf396b](https://github.com/DSestu/sestudio/commit/bdf396b50160611513b98abb7048f4ddb433594c))
* the key comparison shows at every join, and a key moved up or down is a good join ([#519](https://github.com/DSestu/sestudio/issues/519)) ([a5be754](https://github.com/DSestu/sestudio/commit/a5be75491948f847434307708adb9509a202d82f))
* the key lands on the timeline: notes heard in fifths, the join's shared notes and verdict ([#500](https://github.com/DSestu/sestudio/issues/500)) ([fc5493e](https://github.com/DSestu/sestudio/commit/fc5493eb50779e7286f254733c39e5de33508cc1))
* the music player grows out of its bar and shrinks back into it, following a drag on phones and desktop ([#510](https://github.com/DSestu/sestudio/issues/510)) ([208bd7b](https://github.com/DSestu/sestudio/commit/208bd7b5786a4d5032f4e030bd857cef51823903))
* the player shows the playing flow: path, fork ahead, joins ([#489](https://github.com/DSestu/sestudio/issues/489)) ([504efbe](https://github.com/DSestu/sestudio/commit/504efbe983f2d622ad63befc8ee2a3f05729e167))
* the player's Fits next ranks after the last queued track with the shared list and filters, and Autopilot sits under it as Keep filling like this ([#475](https://github.com/DSestu/sestudio/issues/475)) ([a4c922e](https://github.com/DSestu/sestudio/commit/a4c922ee27f2a487406811c073d4ee4d2c5286c9))
* the queue plays a flow, re-renders its future and reads a hand-made queue as a flow ([#487](https://github.com/DSestu/sestudio/issues/487)) ([0520699](https://github.com/DSestu/sestudio/commit/0520699cb1c8b87b2213ac48e848071c90ab9af7))
* the tempo lands on the timeline: count-in, ghost dock, settle ([#498](https://github.com/DSestu/sestudio/issues/498)) ([c56da41](https://github.com/DSestu/sestudio/commit/c56da417b3cea0a70835cb2d0acbb32c0f67d551))
* the watch page below the player: one line, a Playback row, About beside the cast ([#516](https://github.com/DSestu/sestudio/issues/516)) ([582b60c](https://github.com/DSestu/sestudio/commit/582b60c3d7f3109081ab6cc945b90f45804115c9))


### Bug fixes

* a flow made in the lanes editor wants each join to match the key ([#499](https://github.com/DSestu/sestudio/issues/499)) ([361ee3a](https://github.com/DSestu/sestudio/commit/361ee3a2c5a13391f6884718183152ddd740d986))
* a transposed join reads "Up 2 · Lift" in the popover and dialog, and a held row's panel stands alone ([#520](https://github.com/DSestu/sestudio/issues/520)) ([c612285](https://github.com/DSestu/sestudio/commit/c6122859558e5e44b064e631f18373e5cee34705))
* Add to queue lists the tracks of your music folders, not only the downloads ([#468](https://github.com/DSestu/sestudio/issues/468)) ([580b97b](https://github.com/DSestu/sestudio/commit/580b97b9ae98c5767ef8bae092c0bc34fe91cf63))
* bound what the Android app keeps on disk: one uv install, capped video cache ([#494](https://github.com/DSestu/sestudio/issues/494)) ([42c3aa5](https://github.com/DSestu/sestudio/commit/42c3aa5b840aad818a313b91ea162c6eb84a072d))
* Fits next opened from a track while a playlist is open shows as a dialog instead of a second side panel, the clash sheet has Next clash, and the playlist row menu says Fits next ([#477](https://github.com/DSestu/sestudio/issues/477)) ([c944d3e](https://github.com/DSestu/sestudio/commit/c944d3e55e0af33963fcad913c353db630c00693))
* fits next tracks drag onto the queue like library tracks ([#502](https://github.com/DSestu/sestudio/issues/502)) ([add1c21](https://github.com/DSestu/sestudio/commit/add1c21913e276b8cdd3f0da2006b493e233aa48))
* give the music title room on tablet before the queue grows ([#482](https://github.com/DSestu/sestudio/issues/482)) ([0392060](https://github.com/DSestu/sestudio/commit/03920602cceb7fda3715b94d557d3850ff9643df))
* the music bar's aura moves like the timeline EQ: same live bands, gate, auto level and energy-driven release ([#495](https://github.com/DSestu/sestudio/issues/495)) ([61c4215](https://github.com/DSestu/sestudio/commit/61c42159516bd6ccd4320ccc38472b2e397f5319))
* the Music page no longer goes black once a smart list exists, and git ignores the local Chrome profile and agent worktrees ([#466](https://github.com/DSestu/sestudio/issues/466)) ([1ff7e75](https://github.com/DSestu/sestudio/commit/1ff7e75b6d03e74ba7888079cffe4116deb70734))
* the playlist shaper no longer picks the same song twice in a row when it is in two libraries or folders ([#479](https://github.com/DSestu/sestudio/issues/479)) ([bc6ad55](https://github.com/DSestu/sestudio/commit/bc6ad5555f2b84c48b55035ea9c7a80ddad7e243))
* track sections start on the music's phrases, one name per section ([#512](https://github.com/DSestu/sestudio/issues/512)) ([3bfc9ca](https://github.com/DSestu/sestudio/commit/3bfc9caa6e68983e2f3bbe0f43f01bfee71f5350))


### Documentation

* music flows spec, the spirit of music in sestudio ([#483](https://github.com/DSestu/sestudio/issues/483)) ([436a4de](https://github.com/DSestu/sestudio/commit/436a4dedbe5e83b2ead794b862b99ab1399e24c9))
* music flows UI board and the 13-PR implementation plan ([#485](https://github.com/DSestu/sestudio/issues/485)) ([bd1a0c2](https://github.com/DSestu/sestudio/commit/bd1a0c2ca0300f227f979ada86c6b8d01e8cfa51))


### Performance improvements

* music analysis decodes each file once instead of three times ([#508](https://github.com/DSestu/sestudio/issues/508)) ([9877e13](https://github.com/DSestu/sestudio/commit/9877e13d1d89d7c185179835d05ea8d9f5070f1e))
* music analysis runs in worker processes instead of threads ([#506](https://github.com/DSestu/sestudio/issues/506)) ([60e6dcd](https://github.com/DSestu/sestudio/commit/60e6dcd66e93d6e8ac2914078b8e16fc0f6a68f4))
* music analysis runs the key network in float32 and the notes pass once ([#505](https://github.com/DSestu/sestudio/issues/505)) ([38caf41](https://github.com/DSestu/sestudio/commit/38caf4112598cd964fad9e63c10c7a34d2b85938))
* music analysis uses up to 6 workers instead of 4 ([#514](https://github.com/DSestu/sestudio/issues/514)) ([b70667a](https://github.com/DSestu/sestudio/commit/b70667a77d85098364e30d8205a03a2f3c9724b4))
* tempo search reads each lag once and builds its frames in chunks ([#507](https://github.com/DSestu/sestudio/issues/507)) ([47b69b0](https://github.com/DSestu/sestudio/commit/47b69b0a4f58255dd38fc95092f7aff2a82137a1))
* the genre model reads its windows from the analysis' decode ([#517](https://github.com/DSestu/sestudio/issues/517)) ([b5cc209](https://github.com/DSestu/sestudio/commit/b5cc209662a4b118f1bd796531e088a90c465d2d))
* the intro and outro readings reuse the track's passes ([#518](https://github.com/DSestu/sestudio/issues/518)) ([690859c](https://github.com/DSestu/sestudio/commit/690859c65a986e207c0e381eebb5cdee86d7e557))
* the key network runs in ONNX Runtime when it is installed ([#515](https://github.com/DSestu/sestudio/issues/515)) ([095f117](https://github.com/DSestu/sestudio/commit/095f117ada9b3cd3fa107bc1974485916af6673c))
* the notes pass takes its sustained median with a partition ([#513](https://github.com/DSestu/sestudio/issues/513)) ([becb9b4](https://github.com/DSestu/sestudio/commit/becb9b4419eda60396841dc9de6be3f1b39149d5))

## [1.11.0](https://github.com/DSestu/sestudio/compare/v1.10.0...v1.11.0) (2026-11-05)


### New features

* a clash in a set opens a one-step fix: up to 3 bridge tracks, the best swap and move with the clash count before and after, or keep the join, and + puts a track between any two ([#440](https://github.com/DSestu/sestudio/issues/440)) ([e685f62](https://github.com/DSestu/sestudio/commit/e685f621bbcf5d8ce478456a9ce46ee3230adc1b))
* a dot on the Explore map opens a card with its key and energy, green lines to what fits after it, and play, queue, fits after, mix, playlist and key card actions ([#448](https://github.com/DSestu/sestudio/issues/448)) ([da074b0](https://github.com/DSestu/sestudio/commit/da074b0cc8dec49ded01807ef25f06c12db3c17b))
* a Fits next panel beside the set (a sheet on phone) lists tracks that fit after the selected row, with a + that inserts one ([#453](https://github.com/DSestu/sestudio/issues/453)) ([60b07a8](https://github.com/DSestu/sestudio/commit/60b07a808c07fed7861339bcf7f0c00367c59d6e))
* a Harmony basics guide explains scales, modes and mixing in eight steps, opened from Music and Settings ([#409](https://github.com/DSestu/sestudio/issues/409)) ([d7be2d0](https://github.com/DSestu/sestudio/commit/d7be2d016eb01e15fd14772a99174b5f07ba952a))
* a lab script reads each track's tonic and mode (Dorian, Phrygian, harmonic minor...) and writes a page to judge them by ear ([#340](https://github.com/DSestu/sestudio/issues/340)) ([c740f6c](https://github.com/DSestu/sestudio/commit/c740f6c54173eb8518147e7091921c05ce284d21))
* a Mix builder flow saves as a set and opens it, a branch saving the set so far plus the branch ([#445](https://github.com/DSestu/sestudio/issues/445)) ([d0f6013](https://github.com/DSestu/sestudio/commit/d0f6013644e21e0f0c7f643f91e27d60e4fea3dc))
* a Mix builder opens from Music, the Mixes list or a set, with a picker beside side-by-side mixes or branches ([#425](https://github.com/DSestu/sestudio/issues/425)) ([5c1de8d](https://github.com/DSestu/sestudio/commit/5c1de8deccd65e76edf1ac18111cc542a5a20a13))
* a music track that is not analysed yet fills the timeline left to right as the server analyses it, its curves lit at the front ([#327](https://github.com/DSestu/sestudio/issues/327)) ([44a055f](https://github.com/DSestu/sestudio/commit/44a055faa7ca8c59e4415fe3c784f8b6bdf640a4))
* a music track's "play next" and "add last" buttons open like a drawer from its right edge on hover ([#320](https://github.com/DSestu/sestudio/issues/320)) ([ad1e0de](https://github.com/DSestu/sestudio/commit/ad1e0de51f3ec451e1a6b2c49dbaeb6b075f4c23))
* a track still being analysed shows a spinner and Analysing… instead of a missing key, and fills in live when the analysis finishes ([#412](https://github.com/DSestu/sestudio/issues/412)) ([80ab83a](https://github.com/DSestu/sestudio/commit/80ab83ab1854f2e8aa0f0dc30f8c7ea645ad8a31))
* a track whose mode is unsure shows a ? that opens a dialog to hear both candidate scales and settle it by ear ([#417](https://github.com/DSestu/sestudio/issues/417)) ([19a3425](https://github.com/DSestu/sestudio/commit/19a3425c6a8456c09ad11cb26c00928c4440d826))
* a track's key card opens from its label or row menu and shows its mood, keyboard, same-notes family, mood ladder and energy across the track ([#462](https://github.com/DSestu/sestudio/issues/462)) ([f71706e](https://github.com/DSestu/sestudio/commit/f71706e54684348f521b9b859612fe96c62816d1))
* a track's tonic and mode can be settled by ear and survive re-analysis, and the API lists the tracks whose mode is unsure ([#342](https://github.com/DSestu/sestudio/issues/342)) ([833c536](https://github.com/DSestu/sestudio/commit/833c5364965a4ef454e502f47ccef3c834ffbe80))
* adding music is a crate under the timeline, a library column when expanded, and swipes on every row ([#315](https://github.com/DSestu/sestudio/issues/315)) ([60a6055](https://github.com/DSestu/sestudio/commit/60a60551440619a9560f58febd1523138940678f))
* Auto-order has a Harmonic path that keeps the first track and chains the best next join, and a toast reports the clashes left ([#457](https://github.com/DSestu/sestudio/issues/457)) ([8f9c9fa](https://github.com/DSestu/sestudio/commit/8f9c9faee9c070eae8539f44b8efcf10de589814))
* Autopilot in the queue header keeps the queue filled along an arc preset, showing the next tracks as ghost rows ([#452](https://github.com/DSestu/sestudio/issues/452)) ([087e832](https://github.com/DSestu/sestudio/commit/087e832a52a019390332a53744d7271ac8ef4b61))
* Bridge two tracks finds the smoothest path between a From and a To track with 1 to 3 tracks between, or says no safe path exists ([#442](https://github.com/DSestu/sestudio/issues/442)) ([651b4d5](https://github.com/DSestu/sestudio/commit/651b4d58d07f5bc9e345e7750773349a43fd3a57))
* Build a set can follow drawn energy, mood and genre arcs from a seed track, and Try another gives a different valid set ([#415](https://github.com/DSestu/sestudio/issues/415)) ([2ed17e2](https://github.com/DSestu/sestudio/commit/2ed17e28defba20addfb6ceca51bfc4501111d27))
* Build a set from a track grows a 30, 45 or 60 minute set in a chosen shape, with each join and the clash and tempo-jump counts ([#423](https://github.com/DSestu/sestudio/issues/423)) ([84fd173](https://github.com/DSestu/sestudio/commit/84fd1732a69d8bc2717f490d74d5e171d259d6e1))
* Build a set opens from the Music menu and a set's header with four ways in, replacing Fill from library ([#421](https://github.com/DSestu/sestudio/issues/421)) ([938fb69](https://github.com/DSestu/sestudio/commit/938fb6993e6da1793f6664596c036d768e48e702))
* draft mixes and branches built in the mix builder are saved on the server and can become a set with one call ([#407](https://github.com/DSestu/sestudio/issues/407)) ([dc15587](https://github.com/DSestu/sestudio/commit/dc155879b4d20f98541244c4396f17d46f705465))
* Draw the arcs lets you drag an energy line, a mood line and genre blocks with movable change bars, add or remove points and genre changes, and builds the set from them ([#429](https://github.com/DSestu/sestudio/issues/429)) ([e05175e](https://github.com/DSestu/sestudio/commit/e05175ecd37e2ba16088fc52bf9b3ed2b652f78c))
* Draw the arcs rebuilds the set as you drag and draws each built track's energy, mood and genre inside the lanes under your lines ([#439](https://github.com/DSestu/sestudio/issues/439)) ([3190baa](https://github.com/DSestu/sestudio/commit/3190baa83a420d3ddd3954b7328630abc82c86b4))
* Draw the arcs starts from ready-made shapes (warm-up and peak, slow burn, dubstep interlude, flat out) that set all three lanes, and any edit switches to Custom ([#434](https://github.com/DSestu/sestudio/issues/434)) ([9fcc765](https://github.com/DSestu/sestudio/commit/9fcc765df9cec770cf0409766c102f54da4762cd))
* each Fits after result says why it fits, with the join kind, energy step, any tempo jump, and 6 of 7 notes shared on hover ([#437](https://github.com/DSestu/sestudio/issues/437)) ([4e7b484](https://github.com/DSestu/sestudio/commit/4e7b4849dbb813ebb8e55ba1ac3d4f0475b340b5))
* each Mix builder flow ends with a dashed Best next row that adds the best fitting track in one tap and then suggests the next ([#459](https://github.com/DSestu/sestudio/issues/459)) ([7a33af6](https://github.com/DSestu/sestudio/commit/7a33af6d39394525be7f3952c7ad485dcba931af))
* each Mix builder flow header opens Draw the arcs for that flow and Fill replaces its tracks, and a built set can be sent to a new flow ([#463](https://github.com/DSestu/sestudio/issues/463)) ([cb72c62](https://github.com/DSestu/sestudio/commit/cb72c62bedb5eb8340f025dd5bb4594d3a7567e0))
* each Mix builder flow header shows its track count, time, clashes and tempo jumps over an energy strip coloured by mood ([#435](https://github.com/DSestu/sestudio/issues/435)) ([93634a8](https://github.com/DSestu/sestudio/commit/93634a85681a529f379dac40563cd57fd6cc6345))
* each Mix builder picker result shows one numbered square per flow, green for flows well, blue for next door, amber outline for a clash, with the active flow outlined ([#455](https://github.com/DSestu/sestudio/issues/455)) ([dea44f1](https://github.com/DSestu/sestudio/commit/dea44f1a24b5f9fcfa568cfcf7ff5414a104a2e8))
* each music row shows a four-step energy meter (Calm, Steady, Driving, Intense) that names its level on hover ([#420](https://github.com/DSestu/sestudio/issues/420)) ([8c74ff3](https://github.com/DSestu/sestudio/commit/8c74ff321393214c754f3a3fb0d7e318287c5ff4))
* each music row shows its genre as a short chip in the genre's colour, on phones in the subtitle ([#411](https://github.com/DSestu/sestudio/issues/411)) ([ef570b9](https://github.com/DSestu/sestudio/commit/ef570b94b1e3b1a2de4baa0b4da401c817bc5794))
* each music track gets an energy level (Calm, Steady, Driving, Intense) and intro and outro energies ranked against the whole library ([#343](https://github.com/DSestu/sestudio/issues/343)) ([7fe9603](https://github.com/DSestu/sestudio/commit/7fe96030de44dd492a469749f5e02e3643c409f0))
* every music mode reads as a mood word (Floating to Unstable, Exotic for harmonic minor) with its own colour, shown as a dot on track rows ([#414](https://github.com/DSestu/sestudio/issues/414)) ([ac47b2e](https://github.com/DSestu/sestudio/commit/ac47b2e557fbf520823c4d89ed94b7241517914e))
* every music row, the player, the set editor and the picker show a track's key at the chosen theory level (mood word and colour, or key name) ([#458](https://github.com/DSestu/sestudio/issues/458)) ([0bf23a3](https://github.com/DSestu/sestudio/commit/0bf23a331a262b4abe81c1852edef30f1e3e57ea))
* every music track gets its tonic and mode (whole track, intro and outro), and Settings › Music shows the pass's progress ([#341](https://github.com/DSestu/sestudio/issues/341)) ([80e281b](https://github.com/DSestu/sestudio/commit/80e281b9127130f8d3bd6f5cc8e2bc7ba399f0a1))
* every pair of tracks in a set shows how it joins (key move, energy step, genre change, tempo jump), clashes in amber with a Fix button, and the header counts them ([#422](https://github.com/DSestu/sestudio/issues/422)) ([2cdd91e](https://github.com/DSestu/sestudio/commit/2cdd91e0655a40f1243cc5ceb564bf5fa4dd5f3f))
* Fill a gap lists the clashing joins of the open set and inserts 1 to 3 tracks that fit both sides ([#446](https://github.com/DSestu/sestudio/issues/446)) ([26c0d89](https://github.com/DSestu/sestudio/commit/26c0d89f8f6bae1700fe2d4ba9c9cbcbb1ad61da))
* Fits after mode has Harmony, Mood, Energy, Genre and Tempo filters for the kind of move, starting from the harmony rule in settings ([#436](https://github.com/DSestu/sestudio/issues/436)) ([db344ba](https://github.com/DSestu/sestudio/commit/db344ba8e4b9616516f16042a4546aa750b0176a))
* Fits after mode ranks the listed tracks by shared notes, then tempo, genre and energy, and the search text still narrows them ([#433](https://github.com/DSestu/sestudio/issues/433)) ([a437b45](https://github.com/DSestu/sestudio/commit/a437b45481475a48d512228ba93187a515eeb8fa))
* Mix builder branches start from the last track of a set, each first join is checked against it, Keep adds a branch to the set and moves the fork on ([#438](https://github.com/DSestu/sestudio/issues/438)) ([e3c4194](https://github.com/DSestu/sestudio/commit/e3c4194de357a5e3c6d41cb56f959163ff222f39))
* Music has an Explore tab that maps the library by mood across and energy up, with the genre chips filtering it ([#443](https://github.com/DSestu/sestudio/issues/443)) ([372b3b4](https://github.com/DSestu/sestudio/commit/372b3b489fb1ee107652b692a391504785a0a1ec))
* music queue rows carry an energy thread, and the seek bar shows the playing track's sections and runs into the next track ([#325](https://github.com/DSestu/sestudio/issues/325)) ([db70976](https://github.com/DSestu/sestudio/commit/db70976c296ffbec929505af11d0eb3b30dc455e))
* music search understands key, mode, mood, energy, genre and tempo words like dark, dorian, intense, dubstep 150 or G minor ([#416](https://github.com/DSestu/sestudio/issues/416)) ([4d0d973](https://github.com/DSestu/sestudio/commit/4d0d97382560491a645f3e147d933e414d73c646))
* on a phone the Mix builder switches between one roomy flow and narrow flows side by side, adds from the search sheet with an Adding to chip that cycles the flow, and confirms each add ([#461](https://github.com/DSestu/sestudio/issues/461)) ([ec733f9](https://github.com/DSestu/sestudio/commit/ec733f9a4850fa8eaf8a2fb8b9215e8284c31367))
* on desktop, drag the music player between immersive and expanded; expanded shows the rail and the Music search ([#307](https://github.com/DSestu/sestudio/issues/307)) ([c252692](https://github.com/DSestu/sestudio/commit/c252692bef3d206ffccb8c298e742ace2c74f445))
* Settings › Music › Harmony sets how much theory keys show, the default harmony rule, mood words and the Autopilot arc ([#408](https://github.com/DSestu/sestudio/issues/408)) ([8b96412](https://github.com/DSestu/sestudio/commit/8b9641221a6d69108d6a5b707d792f0651b35b79))
* Settings › Music can reanalyse one library or all of them ([#297](https://github.com/DSestu/sestudio/issues/297)) ([2c69fd2](https://github.com/DSestu/sestudio/commit/2c69fd276915c5d4b93f8f74dde091e785486014))
* smart lists can filter by mood (this or darker, this or brighter) and energy (at least Steady, Driving or Intense), so Dark and driving is one list ([#447](https://github.com/DSestu/sestudio/issues/447)) ([261c289](https://github.com/DSestu/sestudio/commit/261c289b7118e16b7ea101963b0dbe066103f0bf))
* tapping a join in a set opens its details: the two keyboards merged with the changing notes, mood, energy across the join, genre and tempo, and Hear A then B ([#431](https://github.com/DSestu/sestudio/issues/431)) ([3498a98](https://github.com/DSestu/sestudio/commit/3498a98f528c8dfa6ac1304840a19e376330c346))
* the add-to-queue crate has a Fits next tab that ranks tracks after the queue's last one and shows how each joins ([#418](https://github.com/DSestu/sestudio/issues/418)) ([d84b9c7](https://github.com/DSestu/sestudio/commit/d84b9c7489e42c2a87faef2f77cb2eefc7d36a3a))
* the Explore map can draw a set's path as a dashed line through its tracks in order ([#451](https://github.com/DSestu/sestudio/issues/451)) ([2d28b6a](https://github.com/DSestu/sestudio/commit/2d28b6abb6aa70353c9bec4857ed61e9bc555b32))
* the first time a set has a clash a tip explains amber joins with Got it and Why?, and a join's details link to What is a mode? ([#454](https://github.com/DSestu/sestudio/issues/454)) ([ae1e2a5](https://github.com/DSestu/sestudio/commit/ae1e2a5243d9b6b9abbfbfa9b8b7e9b85848e4ca))
* the Harmony basics keyboards play their scale, A then B at a join, and each mode on G ([#413](https://github.com/DSestu/sestudio/issues/413)) ([c299b55](https://github.com/DSestu/sestudio/commit/c299b55078f56b60cb70c467098a16f6d7761198))
* the inspector's Notes tab shows the selected track's keyboard, mood, other centres on the same notes, and how many library tracks share 7 or 6 notes ([#456](https://github.com/DSestu/sestudio/issues/456)) ([f900124](https://github.com/DSestu/sestudio/commit/f900124be8498d2f700536db5c644aafc8ff98fa))
* the inspector's Vibe tab maps the set by mood and energy as a line, with the selection ringed and the tracks that fit faint ([#460](https://github.com/DSestu/sestudio/issues/460)) ([1cde476](https://github.com/DSestu/sestudio/commit/1cde476018b83b93965f10662cca83c35974f128))
* the mini-player shows the playing track's key and mood word next to artist and tempo, and tapping it opens the player ([#449](https://github.com/DSestu/sestudio/issues/449)) ([946c092](https://github.com/DSestu/sestudio/commit/946c092226284230fc26522dddcb8b5abce4a498))
* the Mix builder picker searches by word, filters by genre or what fits the active flow, sorts by best next, tempo or A to Z, and fades tracks already in a flow ([#450](https://github.com/DSestu/sestudio/issues/450)) ([4acf0f6](https://github.com/DSestu/sestudio/commit/4acf0f68c9dd3854d4d20bb779a043baf3d31d99))
* the music player bar glows with the track: an inner aura from its outline, and the whole track's shape on its edges with a now line ([#324](https://github.com/DSestu/sestudio/issues/324)) ([8f4f18c](https://github.com/DSestu/sestudio/commit/8f4f18c08f8af3d341d1b19b49c510a9b3f6e170))
* the music player's stage rises to uncover the add-to-queue crate, and on phones the player is one sheet with three heights ([#326](https://github.com/DSestu/sestudio/issues/326)) ([49dc7fa](https://github.com/DSestu/sestudio/commit/49dc7face8601de400a6c4e32d7d87c6736fd9e2))
* the queue's library searches YouTube Music, SoundCloud and YouTube too, opens on hover, and drops straight into the queue on phones ([#322](https://github.com/DSestu/sestudio/issues/322)) ([8930c50](https://github.com/DSestu/sestudio/commit/8930c502fba0f1c08decfa3bfcbf3e8cf1111eba))
* the set curve shows energy, mood and genre in three lanes, with amber ticks at clashes and tempo jumps ([#432](https://github.com/DSestu/sestudio/issues/432)) ([3e4b131](https://github.com/DSestu/sestudio/commit/3e4b1311220d0750726f1f00822b5508bff363e7))
* the track menu has Fits after this, which opens Music Tracks in Fits after mode for that track ([#419](https://github.com/DSestu/sestudio/issues/419)) ([2231a7b](https://github.com/DSestu/sestudio/commit/2231a7bdbb699f7888dc70e631e5d0a134fa87ad))
* the transition popover tells how two tracks join (kind, shared notes, mood, energy, keyboard) with Use instead for smoother picks, and the timeline's join marks take the kind's colour ([#444](https://github.com/DSestu/sestudio/issues/444)) ([bffea21](https://github.com/DSestu/sestudio/commit/bffea21caf9848b2393758bdd9fc70dd2862cd78))
* tracks drag from the Mix builder picker into a flow, between flows and within one to reorder, or add with + and remove with the cross ([#430](https://github.com/DSestu/sestudio/issues/430)) ([67afb30](https://github.com/DSestu/sestudio/commit/67afb309e702901f89fabafe630f41dab98b2d7e))
* tracks that fit after another are ranked by shared notes, with each join explained (key move, mood, energy step, genre, tempo) ([#410](https://github.com/DSestu/sestudio/issues/410)) ([e668593](https://github.com/DSestu/sestudio/commit/e66859301256cc33251dedc3159dee8913b64962))
* when nothing fits after a track, the empty state offers one button per active filter to loosen it, and Clear filters ([#441](https://github.com/DSestu/sestudio/issues/441)) ([263f856](https://github.com/DSestu/sestudio/commit/263f8561cf32aea42483a883a6513662a27438fc))


### Bug fixes

* a beat-synced mix plays the track almost to its end, not out at 1:00 ([#306](https://github.com/DSestu/sestudio/issues/306)) ([70521ae](https://github.com/DSestu/sestudio/commit/70521ae8f22096e3ebecfb19862e08ecd977ad46))
* Build a set and its ways ship with the app (the build folder was ignored by git), and a built set can be added after, replace the open set or start a new playlist ([#427](https://github.com/DSestu/sestudio/issues/427)) ([b3ebe3e](https://github.com/DSestu/sestudio/commit/b3ebe3e42d5d4bebe18c45894e46de5a0a1aa38b))
* dragging the mouse across the music player no longer selects its title and other text ([#316](https://github.com/DSestu/sestudio/issues/316)) ([ad4be4a](https://github.com/DSestu/sestudio/commit/ad4be4ab077f50de066bd17681dfb900a68c44d5))
* music casting works on Chromecast and DLNA, in 1080p, with the equaliser and a timeline that keeps moving ([#304](https://github.com/DSestu/sestudio/issues/304)) ([77721d8](https://github.com/DSestu/sestudio/commit/77721d85b3ce27a615cd7223f1942ddf2b053e25))
* music genres group regardless of case ([#305](https://github.com/DSestu/sestudio/issues/305)) ([fac4366](https://github.com/DSestu/sestudio/commit/fac4366bde48ce6053162e58c7da6f4899c9cd5d))
* music genres group whatever their case, spaces or punctuation ([#310](https://github.com/DSestu/sestudio/issues/310)) ([6328f8d](https://github.com/DSestu/sestudio/commit/6328f8d21bcbde8c701dc60e72ee0a60262f5e55))
* music keys show their name next to the Camelot code, "F min (4A)", so minor keys no longer all read as A ([#313](https://github.com/DSestu/sestudio/issues/313)) ([a781027](https://github.com/DSestu/sestudio/commit/a781027e5e9b2554918a82b4b0fea465e66e63d6))
* online results in the desktop Add to queue panel no longer overlap the next card ([#467](https://github.com/DSestu/sestudio/issues/467)) ([43d63ce](https://github.com/DSestu/sestudio/commit/43d63cec3f1ef1e04f219d5434743db2f4313f74))
* Settings › Music shows a library's status before its path, so a phone keeps the progress in view ([#300](https://github.com/DSestu/sestudio/issues/300)) ([3b8f15c](https://github.com/DSestu/sestudio/commit/3b8f15c347e0581ccdfa734113f027c025c65a29))
* the Android app can cast music to a TV: Playwright installs with sestudio and the app's Linux gets Chromium ([#312](https://github.com/DSestu/sestudio/issues/312)) ([5908192](https://github.com/DSestu/sestudio/commit/5908192c64c91e6474e7b1e523e7dcb18b9fdecf))
* the app serves the new harmony and mix screens, and Fits after this switches to the Tracks tab without an extra render ([#464](https://github.com/DSestu/sestudio/issues/464)) ([ae7ae1e](https://github.com/DSestu/sestudio/commit/ae7ae1e28a1163f9ae80a9a10958dde6606deb84))
* the frontend builds on Windows again: the aura drawing code is renamed to barAuraDraw.ts so it no longer collides with BarAura.tsx ([#330](https://github.com/DSestu/sestudio/issues/330)) ([8594982](https://github.com/DSestu/sestudio/commit/85949826db9789d6df1729636961a474ca0f032d))
* the music add panel fits a phone on its side and lists every library's tracks ([#309](https://github.com/DSestu/sestudio/issues/309)) ([1e0b3cf](https://github.com/DSestu/sestudio/commit/1e0b3cfedf446748ea4baa67e35f0cd59c8558f6))
* the music bar shows only while music is in play, and joins the phone dock like the video mini-player ([#308](https://github.com/DSestu/sestudio/issues/308)) ([ccabfe0](https://github.com/DSestu/sestudio/commit/ccabfe08e443a27ce5aa3a43dc82d140900461cc))
* the music player fits a phone on its side: title, timeline and one row of controls beside the queue ([#303](https://github.com/DSestu/sestudio/issues/303)) ([6cfc437](https://github.com/DSestu/sestudio/commit/6cfc4372edd58e06f3fdde1aa32249e3991fdbf6))
* the music player's timeline and light draw in WebGL, so the immersive view stops dropping frames ([#328](https://github.com/DSestu/sestudio/issues/328)) ([cdbb40b](https://github.com/DSestu/sestudio/commit/cdbb40ba981cc85490f272b8255b8a676fb5d369))
* the music queue's rows reach its right edge, a row is removed by dragging it out (desktop) or swiping it left (phone), and the immersive queue is 1.5 times wider on desktop ([#321](https://github.com/DSestu/sestudio/issues/321)) ([5b2b546](https://github.com/DSestu/sestudio/commit/5b2b5462663498dded72a9e1d73bea237d81dc2c))
* the music timeline jumps on a double tap, and a single tap on a track label opens its transition ([#319](https://github.com/DSestu/sestudio/issues/319)) ([29aa0ec](https://github.com/DSestu/sestudio/commit/29aa0ec39ed5d539218d1e87ead02fafb1772ff2))
* the music timeline marks a transition with a thin line at the middle of the mix, and its light fades ahead of the playhead instead of cutting between tracks ([#323](https://github.com/DSestu/sestudio/issues/323)) ([6575b48](https://github.com/DSestu/sestudio/commit/6575b48899f928f31873b54f3d36cc8009841f14))
* the music timeline no longer shows dark bands through the waveform when the playing track started minutes ago ([#318](https://github.com/DSestu/sestudio/issues/318)) ([cc97d1d](https://github.com/DSestu/sestudio/commit/cc97d1d90e811362b19d6932559376fdd8275879))
* the music timeline no longer shows thin dark lines at track changes ([#311](https://github.com/DSestu/sestudio/issues/311)) ([ab3ca07](https://github.com/DSestu/sestudio/commit/ab3ca0700cf31b01a2508f51081ae00e8ffb0f20))
* the music timeline's text is sharp on phones instead of blurry ([#301](https://github.com/DSestu/sestudio/issues/301)) ([6424320](https://github.com/DSestu/sestudio/commit/64243204464098bab80cec74641efdab54361eff))
* the phone player gives its top space to the waveform, with the title moved down by the controls ([#302](https://github.com/DSestu/sestudio/issues/302)) ([14f83b1](https://github.com/DSestu/sestudio/commit/14f83b14ac044a923091379e0b0784c431f975bf))
* the Share settings page fits a phone screen instead of spilling off the right edge ([#299](https://github.com/DSestu/sestudio/issues/299)) ([f4449ee](https://github.com/DSestu/sestudio/commit/f4449ee8f4b7f247a98dd42b4c58cdf51ece4e7d))
* the transition popover opens above the music queue instead of under its rows and "Add to queue" bar ([#317](https://github.com/DSestu/sestudio/issues/317)) ([662fb9e](https://github.com/DSestu/sestudio/commit/662fb9e60baf327bb7c0ed52b8a90eeeb765f757))


### Code refactoring

* the Mix builder is gone; its mixes become playlists the first time the server starts ([#469](https://github.com/DSestu/sestudio/issues/469)) ([4ff2e64](https://github.com/DSestu/sestudio/commit/4ff2e6481cd018d09fa504e86298541294c8f16c))


### Documentation

* harmony and mixes master plan: an interactive desktop and phone mockup with 60 user stories, a story map, navigation flows and an issue export ([#331](https://github.com/DSestu/sestudio/issues/331)) ([c147a0a](https://github.com/DSestu/sestudio/commit/c147a0ae8b0099c6e07b4151ed04de0d8c25abfc))


### Performance improvements

* the music player stays smooth with a long queue, and switches between immersive and expanded without stalling ([#465](https://github.com/DSestu/sestudio/issues/465)) ([e3a14c0](https://github.com/DSestu/sestudio/commit/e3a14c01e56405ff1bf9ea6c0b5182eddd1e169b))

## [1.10.0](https://github.com/DSestu/sestudio/compare/v1.9.0...v1.10.0) (2026-11-04)


### New features

* **android:** the app updates itself from GitHub Releases ([#293](https://github.com/DSestu/sestudio/issues/293)) ([3805a25](https://github.com/DSestu/sestudio/commit/3805a25865a2b684a73ddb7dcc03ee1906b21eb6))


### Bug fixes

* music key detection uses Deezer's S-KEY network (64 % exact on GiantSteps, was 13 %) ([#291](https://github.com/DSestu/sestudio/issues/291)) ([9680dee](https://github.com/DSestu/sestudio/commit/9680dee1aaece802339795817bac0d06374b8db1))
* the music light leads the sound by 200 ms by default (220 was too early) ([#296](https://github.com/DSestu/sestudio/issues/296)) ([035a98c](https://github.com/DSestu/sestudio/commit/035a98ca4c702dabcaed29e97c2ea191888d41c1))
* the music light peaks on the hit instead of trailing it ([#294](https://github.com/DSestu/sestudio/issues/294)) ([06f2362](https://github.com/DSestu/sestudio/commit/06f23627d27da32158da66eeeaeadf2fb52e677d))
* the music sound delay holds still while it plays, so no more warbles or replays ([#295](https://github.com/DSestu/sestudio/issues/295)) ([6e3d3d8](https://github.com/DSestu/sestudio/commit/6e3d3d88517d77ed87df0880d0bbcaf0cb2d3014))

## [1.9.0](https://github.com/DSestu/sestudio/compare/v1.8.0...v1.9.0) (2026-11-04)


### New features

* a lab flag and an empty music lab page for building the music player ([#249](https://github.com/DSestu/sestudio/issues/249)) ([dffe971](https://github.com/DSestu/sestudio/commit/dffe971431c5bd569b741af11c5e4179c4aac967))
* a station spike renders the music player headless at 1080p and encodes it, with measured CPU and frame rate ([#267](https://github.com/DSestu/sestudio/issues/267)) ([2309f51](https://github.com/DSestu/sestudio/commit/2309f51671785140d99240d7315daf594f1b1d2b))
* audio files in the downloads folder show up as music tracks with titles, artists and stable ids ([#250](https://github.com/DSestu/sestudio/issues/250)) ([0225782](https://github.com/DSestu/sestudio/commit/02257826b849bcb4c470d94cbc18aeb7ef4a853f))
* behind the music timeline, a blurred live spectrum glows in the Abyss palette, brighter on the drops (lab) ([#260](https://github.com/DSestu/sestudio/issues/260)) ([2b9bb4e](https://github.com/DSestu/sestudio/commit/2b9bb4ee21ba0a8f6b49123ee449d6e00ffdefda))
* casting music sends one continuous stream mixed on the server, with the player's picture rendered for the TV ([#269](https://github.com/DSestu/sestudio/issues/269)) ([cd727b2](https://github.com/DSestu/sestudio/commit/cd727b2e05cd5f1b6f20e7d71894ee72bcb48817))
* Downloads and Music settings become grouped rows; ranked chips are numbered pills ([#282](https://github.com/DSestu/sestudio/issues/282)) ([2becf38](https://github.com/DSestu/sestudio/commit/2becf38f1906fb8a14756d6cf410fcbbeeb26ba9))
* every music track is analysed once in the background for its bands, loudness, colour and tempo ([#253](https://github.com/DSestu/sestudio/issues/253)) ([092daa7](https://github.com/DSestu/sestudio/commit/092daa72789c016cfdd4d1d9815220201dc717ff))
* music analysis also finds each track's key, genre, energy and structure (intro, buildup, drop, breakdown, outro) ([#258](https://github.com/DSestu/sestudio/issues/258)) ([177634a](https://github.com/DSestu/sestudio/commit/177634a839e130d5eeb10c11db2c50b3e2f2e8ec))
* music can come from several libraries, including other folders, another sestudio server and a YouTube Music account ([#262](https://github.com/DSestu/sestudio/issues/262)) ([832a688](https://github.com/DSestu/sestudio/commit/832a6884173fe9fe6395e993daeb56a0c225f64b))
* music casts to Chromecast and DLNA as one continuous stream, with TV volume control from the player ([#270](https://github.com/DSestu/sestudio/issues/270)) ([74fbe02](https://github.com/DSestu/sestudio/commit/74fbe02230cedba5f892cf1ba36f58d1d35c2b91))
* music genres come from file tags and source metadata, then an offline Discogs model, before the old rules ([#274](https://github.com/DSestu/sestudio/issues/274)) ([d2254e7](https://github.com/DSestu/sestudio/commit/d2254e78ae7e69c75d5a9eb89b0acfd680f12828))
* music libraries are picked from a folder browser, and the Android app adds the phone's Music and Download folders by itself ([#268](https://github.com/DSestu/sestudio/issues/268)) ([15cf9ab](https://github.com/DSestu/sestudio/commit/15cf9ab4eb0a64ce5c127827d5b0d7c05726cb41))
* music playlists live in folders, can be split into parts as DJ sets, and smart lists fill themselves by genre and tempo ([#259](https://github.com/DSestu/sestudio/issues/259)) ([86fbd9d](https://github.com/DSestu/sestudio/commit/86fbd9d5da6aa5bdc42d1797227c579cdc620a55))
* music plays in a full-screen player layer with a player bar on every page (lab) ([#255](https://github.com/DSestu/sestudio/issues/255)) ([3631590](https://github.com/DSestu/sestudio/commit/3631590383676121ba0885c9a7ddfa3e34598a88))
* music search shows each source's results as soon as it answers ([#285](https://github.com/DSestu/sestudio/issues/285)) ([37e4d11](https://github.com/DSestu/sestudio/commit/37e4d1184036c2c21eaedaa102e9e5656b552e80))
* music transitions can mix on the beat with tempo match and bass swap, and the Music tab is out of the lab ([#261](https://github.com/DSestu/sestudio/issues/261)) ([cb5c55a](https://github.com/DSestu/sestudio/commit/cb5c55a4227fef53674e4c2c40f4fda17a9f604b))
* Playback and Subtitles settings become grouped rows with one line of help each ([#280](https://github.com/DSestu/sestudio/issues/280)) ([8cdff17](https://github.com/DSestu/sestudio/commit/8cdff178c1f0ad98d05a3bff7a42565df685d23f))
* playlists open as DJ sets with a tempo and energy curve, auto-ordering, filling from the library, and mixes that avoid drops ([#265](https://github.com/DSestu/sestudio/issues/265)) ([4e25d3f](https://github.com/DSestu/sestudio/commit/4e25d3fd6d723942e00d636f7edc948187183041))
* Server and Share settings become grouped rows ([#283](https://github.com/DSestu/sestudio/issues/283)) ([ffb672a](https://github.com/DSestu/sestudio/commit/ffb672a0fb28401861d62ee8ebcad4407d360dad))
* Settings opens on a list of categories, each its own page; desktop lists them beside the page ([#279](https://github.com/DSestu/sestudio/issues/279)) ([320afc6](https://github.com/DSestu/sestudio/commit/320afc68ece8f4d7709cae37752e462a519fd868))
* Settings' list says what each category is set to, and flags what needs fixing ([#284](https://github.com/DSestu/sestudio/issues/284)) ([4ab765b](https://github.com/DSestu/sestudio/commit/4ab765b5c2b823943d305bba3731856cdad62fa4))
* Sources & search and Notifications settings become grouped rows ([#281](https://github.com/DSestu/sestudio/issues/281)) ([82d7fde](https://github.com/DSestu/sestudio/commit/82d7fde92fcb88fbe8e8e0384a1ce56873e73cbe))
* the lab Music tab lists albums, artists and tracks from the library and plays them into the queue ([#254](https://github.com/DSestu/sestudio/issues/254)) ([4ed51fa](https://github.com/DSestu/sestudio/commit/4ed51faa91ef4d77e0dec84eb781723c95e16e3e))
* the music background follows the track's energy (the Drive look, now the default) ([#287](https://github.com/DSestu/sestudio/issues/287)) ([0762ac2](https://github.com/DSestu/sestudio/commit/0762ac29a9431e7150d34831e986903d3c1ec957))
* the music player draws the whole queue as one continuous bass, mids and highs timeline (lab) ([#257](https://github.com/DSestu/sestudio/issues/257)) ([337a0c1](https://github.com/DSestu/sestudio/commit/337a0c1c70e283d914134ed347e58262e85f1cc3))
* the music player pins its queue into an expanded stage view with one continuous 620 ms motion ([#266](https://github.com/DSestu/sestudio/issues/266)) ([8a2d95d](https://github.com/DSestu/sestudio/commit/8a2d95d75099755bd1067f485f2f9e30febcbab5))
* the music queue lives on the server and pushes every change to all screens ([#252](https://github.com/DSestu/sestudio/issues/252)) ([90598e2](https://github.com/DSestu/sestudio/commit/90598e2997266e4fe77688757d10727d54f08c1d))
* the music search looks through your library, YouTube Music, YouTube and SoundCloud at once, or one source at a time ([#264](https://github.com/DSestu/sestudio/issues/264)) ([1c9e1f3](https://github.com/DSestu/sestudio/commit/1c9e1f301eb2d4fda08f0b70abe2b874eb97f022))
* the music timeline glides when a transition changes and follows the seek bar, and the player gets a volume slider ([#290](https://github.com/DSestu/sestudio/issues/290)) ([91463c8](https://github.com/DSestu/sestudio/commit/91463c8f348124449e52b5c2309145943422f859))
* the music timeline scrubs and glides, the queue animates every add, remove and reorder, and an add panel finds tracks ([#263](https://github.com/DSestu/sestudio/issues/263)) ([b43d744](https://github.com/DSestu/sestudio/commit/b43d744928eec9a67a4899641a0329e0796ac3c5))
* with the lab flag on, the nav gains a Music tab and Activity moves to a bell in the top card ([#251](https://github.com/DSestu/sestudio/issues/251)) ([a45a423](https://github.com/DSestu/sestudio/commit/a45a423059f3c7c0d56ab839e62459f8c2394b13))
* YouTube and YouTube Music links play as music, download as audio only, and playlists fill the queue ([#256](https://github.com/DSestu/sestudio/issues/256)) ([c57194a](https://github.com/DSestu/sestudio/commit/c57194a2c82bc82a7cb6fd82498da60ea5f96312))


### Bug fixes

* a video that cannot be looked up is asked for once, not on every route and retry ([#242](https://github.com/DSestu/sestudio/issues/242)) ([8c612d6](https://github.com/DSestu/sestudio/commit/8c612d670f3227c21e80640048ce8e545c3d42bf))
* **android:** setup requires notifications and all files access, so the server sees the phone's real folders ([#289](https://github.com/DSestu/sestudio/issues/289)) ([423830e](https://github.com/DSestu/sestudio/commit/423830eb28adbee37846036d215fe00d87a3cd43))
* on phones the search header leaves with the top card when scrolling down, instead of leaving a gap above it ([#244](https://github.com/DSestu/sestudio/issues/244)) ([db2aa42](https://github.com/DSestu/sestudio/commit/db2aa4233cfb7130b098af8237d41e56b5e00551))
* the bass under the timeline is a sharp spline like the mids and highs, with no blur pass ([#277](https://github.com/DSestu/sestudio/issues/277)) ([635ff39](https://github.com/DSestu/sestudio/commit/635ff397c27ea1d36868acb4ad7a4208572bd120))
* the bass under the timeline is blurred smooth again instead of drawn in 4 px steps ([#276](https://github.com/DSestu/sestudio/issues/276)) ([4d7162b](https://github.com/DSestu/sestudio/commit/4d7162b8ce98b0d67f8fc27e4649dac535978f9e))
* the built app carries the genre tooltips and the Settings toggle of the genre model ([#275](https://github.com/DSestu/sestudio/issues/275)) ([f124a70](https://github.com/DSestu/sestudio/commit/f124a709e6dfa5c2d72acf636da5ff6179e33401))
* the music background follows every display frame again, so hits land with the punch it was tuned for ([#273](https://github.com/DSestu/sestudio/issues/273)) ([3d558ae](https://github.com/DSestu/sestudio/commit/3d558ae36c917076f40f2d0c2570f9fa48ff5a3e))
* the music page keeps you where you are: Back closes the player, a tap plays without taking over, albums and artists get their own pages ([#286](https://github.com/DSestu/sestudio/issues/286)) ([bab2142](https://github.com/DSestu/sestudio/commit/bab21429fdc32d3ee34606bacb8712d2f0fdf83c))
* the music player matches the prototype again and draws with far less CPU ([#272](https://github.com/DSestu/sestudio/issues/272)) ([c3be89f](https://github.com/DSestu/sestudio/commit/c3be89f5513fe15b01649b2bbe0071c67b5441cd))


### Miscellaneous Chores

* the start scripts rebuild the frontend before serving ([#278](https://github.com/DSestu/sestudio/issues/278)) ([6df1fa5](https://github.com/DSestu/sestudio/commit/6df1fa5dfcddbbd1c523cffab0b3a0e072a3054f))


### Documentation

* spec for music as a media kind, with the stage, the queue and a TV station that crossfades tracks in one stream ([#245](https://github.com/DSestu/sestudio/issues/245)) ([5726532](https://github.com/DSestu/sestudio/commit/5726532549dbaabea7e5ead9efca1762742f5b50))
* the music audio prototype and its data scripts live in docs/proto/music ([#248](https://github.com/DSestu/sestudio/issues/248)) ([fe8b11f](https://github.com/DSestu/sestudio/commit/fe8b11f1249ff9dc1dfeff9a5e18c3d36f88e34c))
* the music player spec now matches the audio prototype, with a 22-PR implementation plan ([#247](https://github.com/DSestu/sestudio/issues/247)) ([8db4453](https://github.com/DSestu/sestudio/commit/8db4453be806a7d967a732436d22fabaa8671c79))


### Performance improvements

* music analysis decodes each file once for its 8 bands (about 5x faster) ([#288](https://github.com/DSestu/sestudio/issues/288)) ([4278878](https://github.com/DSestu/sestudio/commit/427887801dd96e863170e265701a78cb90e9320b))


### Test improvements

* the station test probes its captured stream from a file and says why when ffmpeg finds no streams ([#271](https://github.com/DSestu/sestudio/issues/271)) ([6d58b77](https://github.com/DSestu/sestudio/commit/6d58b772207dd7cbda0f6e1ac567cc377902957f))

## [1.8.0](https://github.com/DSestu/sestudio/compare/v1.7.0...v1.8.0) (2026-11-02)


### New features

* new sestudio logo, an S and a D drawn from two stacked circles, on the favicon, sidebar, web app and Android icons ([#241](https://github.com/DSestu/sestudio/issues/241)) ([6b64215](https://github.com/DSestu/sestudio/commit/6b642159f3443475051024439e3c4e6974d5ff02))
* warn when the firewall keeps phones and TVs out, and keep casting working across network changes ([#239](https://github.com/DSestu/sestudio/issues/239)) ([77ddc49](https://github.com/DSestu/sestudio/commit/77ddc49b492d0386dc2e57b50808efd04b7825ee))


### Bug fixes

* a player error reloads the source, then resolves it again, before the source counts as dead ([#234](https://github.com/DSestu/sestudio/issues/234)) ([d141c04](https://github.com/DSestu/sestudio/commit/d141c04b8bab709b67351aaad58f137f6f053d04))
* a Twitch live stream casts to a DLNA TV ([#228](https://github.com/DSestu/sestudio/issues/228)) ([2a7f342](https://github.com/DSestu/sestudio/commit/2a7f342fed215c602c05b1c170d6cf25d8a01a9c))
* navigating fast no longer hangs the server until it is restarted ([#240](https://github.com/DSestu/sestudio/issues/240)) ([05acce7](https://github.com/DSestu/sestudio/commit/05acce7f6117da7da5a85ac49b508736d39f1daf))
* on phones a carousel's right-edge fade is 2.5rem, not a third of the screen ([#238](https://github.com/DSestu/sestudio/issues/238)) ([c259a4e](https://github.com/DSestu/sestudio/commit/c259a4ef7ae00cdc10bd9540a41fa83d1327be32))
* on phones Continue watching grows with its content, while desktop keeps widgets side by side the same height ([#236](https://github.com/DSestu/sestudio/issues/236)) ([10934ad](https://github.com/DSestu/sestudio/commit/10934ad73c7211c18ca87c45f00fd86beea258aa))
* on phones Continue watching is as short as the titles it holds ([#231](https://github.com/DSestu/sestudio/issues/231)) ([547e521](https://github.com/DSestu/sestudio/commit/547e52103ec6c8182fd68fa81eb62256c2d8b101))
* on phones the cast bar, its controls, the Discover menu and the dock join into one rounded shape, squared where they meet ([#237](https://github.com/DSestu/sestudio/issues/237)) ([0961d09](https://github.com/DSestu/sestudio/commit/0961d092672eff5b3270c251943a9933faadba0e))
* the Android app waits for the HTTPS port before opening sestudio, and a terminal launch opens the browser once the server is ready ([#233](https://github.com/DSestu/sestudio/issues/233)) ([df97c41](https://github.com/DSestu/sestudio/commit/df97c4172266f68e4b97ed44203f11069edc239a))
* the Android notification's Stop kills the server, so the next start runs its latest version ([#230](https://github.com/DSestu/sestudio/issues/230)) ([059e290](https://github.com/DSestu/sestudio/commit/059e290d806432802b01624dbdec43ed8ad76934))
* the cast controls rise out of the Now Casting bar instead of wiping down from their top ([#229](https://github.com/DSestu/sestudio/issues/229)) ([6c4e30b](https://github.com/DSestu/sestudio/commit/6c4e30b8acf40ce6d0460eb113372673c4a46b67))
* the cast controls stay on the Now Casting bar while they open, instead of floating above it and dropping into place ([#235](https://github.com/DSestu/sestudio/issues/235)) ([55ab044](https://github.com/DSestu/sestudio/commit/55ab0444df0717bddf1183a9ab79930d105f846b))
* the rail's Discover flyout stays open when a finger taps into it ([#227](https://github.com/DSestu/sestudio/issues/227)) ([d69e2f8](https://github.com/DSestu/sestudio/commit/d69e2f83c1f72da62d4bd4ab508b8a9d177b037b))
* the watch page's playlist column is pinned to the viewport below the header card, so the two always move together ([#232](https://github.com/DSestu/sestudio/issues/232)) ([8a49462](https://github.com/DSestu/sestudio/commit/8a4946229685ba1cc97a5609f3d3defb61e0ddc6))
* the watch page's playlist column sticks below the header card instead of sliding under it ([#225](https://github.com/DSestu/sestudio/issues/225)) ([4a0f592](https://github.com/DSestu/sestudio/commit/4a0f5928b42cac6374e3e72d0fe9e8531273cea6))

## [1.7.0](https://github.com/DSestu/sestudio/compare/v1.6.0...v1.7.0) (2026-11-02)


### New features

* a film or a video on the watch page drops the one-row playlist: similar titles or more from its channel on the right, Download beside the controls ([#223](https://github.com/DSestu/sestudio/issues/223)) ([d45a383](https://github.com/DSestu/sestudio/commit/d45a383ec1c3329226476ace79b2ec41dee4550a))
* a Nightly switch in the Android app's Settings runs the server on GitHub's main instead of the latest release ([#219](https://github.com/DSestu/sestudio/issues/219)) ([beba4dc](https://github.com/DSestu/sestudio/commit/beba4dcdb8f55dacc2b3334bb7fdd095dd9aca6e))
* the watch playlist starts folded into its rail, and every season's episodes are loaded in the background so their counts show ([#224](https://github.com/DSestu/sestudio/issues/224)) ([1846854](https://github.com/DSestu/sestudio/commit/1846854de636a6c889d2dfa5e21210d0538f21f6))

## [1.6.0](https://github.com/DSestu/sestudio/compare/v1.5.0...v1.6.0) (2026-11-02)


### New features

* an empty Home opens on a welcome lit by trending posters, with two tiles that show what is still to come ([#212](https://github.com/DSestu/sestudio/issues/212)) ([681e70a](https://github.com/DSestu/sestudio/commit/681e70af32232512e55ea349c10f069216cb84ea))
* Home lists your series' episodes airing this week, with a button to be told when the VF lands ([#208](https://github.com/DSestu/sestudio/issues/208)) ([8b4d940](https://github.com/DSestu/sestudio/commit/8b4d94033553fb9894081f08b330a1f2bbb01f67))
* Home shows a health widget only when something is wrong, and a quiet All good line otherwise ([#209](https://github.com/DSestu/sestudio/issues/209)) ([dd21e7c](https://github.com/DSestu/sestudio/commit/dd21e7c31ead2247067a0ca8bd840e78b53509cf))
* Home shows the download queue filling its frame, and what is saved on this device ([#213](https://github.com/DSestu/sestudio/issues/213)) ([8f94db0](https://github.com/DSestu/sestudio/commit/8f94db0ad1eecb9599994681f8d5a6b0689f03c2))
* Home shows the latest videos from your channels, marked when they are new since your last visit ([#210](https://github.com/DSestu/sestudio/issues/210)) ([6c87812](https://github.com/DSestu/sestudio/commit/6c8781260359ac166e247430e4a24f9fab071a10))
* Home suggests titles like one you watched, lit by the top pick's own poster ([#207](https://github.com/DSestu/sestudio/issues/207)) ([ec2b310](https://github.com/DSestu/sestudio/commit/ec2b310c3c911a8da640214775b8e50f0430a52a))
* Home's live channels and new episodes become half-width widgets instead of a full-width feed ([#205](https://github.com/DSestu/sestudio/issues/205)) ([e4a37b6](https://github.com/DSestu/sestudio/commit/e4a37b6fcd66ab59f0e306d276265451b1be4b34))
* playing an episode from another season of the watch playlist keeps the page and the player in place instead of reloading it ([#218](https://github.com/DSestu/sestudio/issues/218)) ([b6a704a](https://github.com/DSestu/sestudio/commit/b6a704a65ab6c82bf51c92bc93a2e04d24a8a296))
* the Android app installs on 32-bit ARM, x86_64 and 16 KB-page phones, and on kernels where proot's seccomp mode fails ([#217](https://github.com/DSestu/sestudio/issues/217)) ([49ae00d](https://github.com/DSestu/sestudio/commit/49ae00d4a577a5844cd28c956ca79453ae29c4a5))
* the collapsed watch playlist is a glass rail that opens over the player on hover, with a pin and a click on its header to keep it open ([#221](https://github.com/DSestu/sestudio/issues/221)) ([948b6e9](https://github.com/DSestu/sestudio/commit/948b6e9d5e2c25f1386faa88e25949e1cd9ba913))
* the watch page joins the glass header: title, status and a ⋯ menu, sliding-pill tabs on phones ([#214](https://github.com/DSestu/sestudio/issues/214)) ([56b8e42](https://github.com/DSestu/sestudio/commit/56b8e42f5ad22069c5e4f13880c9500456582172))
* the watch playlist lists every season in one accordion that opens in place, with pills that scroll to a season on the first click ([#216](https://github.com/DSestu/sestudio/issues/216)) ([3ead933](https://github.com/DSestu/sestudio/commit/3ead93388d4559ffe2d55fe923ae26c95dba4073))


### Bug fixes

* HTML entities in episode titles, even encoded twice, show as the characters they stand for ([#220](https://github.com/DSestu/sestudio/issues/220)) ([f87cb73](https://github.com/DSestu/sestudio/commit/f87cb735333148c67451aaf4d7f6bf1ae850ee8b))
* the phone top card slides away while the search sheet is full screen, so it no longer covers the search field ([#215](https://github.com/DSestu/sestudio/issues/215)) ([6be859e](https://github.com/DSestu/sestudio/commit/6be859ead0e1dbc96e0fb63d20fb2b2004fcd811))

## [1.5.0](https://github.com/DSestu/sestudio/compare/v1.4.0...v1.5.0) (2026-11-01)


### New features

* a "glass" style for the coming nav redesign, and its spec ([#182](https://github.com/DSestu/sestudio/issues/182)) ([04c2741](https://github.com/DSestu/sestudio/commit/04c27410ed58b1e042120a1d7b85f495fc31d9c8))
* a glass top card on phones that carries each page's name, status, actions and tabs, in a flatter look ([#189](https://github.com/DSestu/sestudio/issues/189)) ([9f1cf7b](https://github.com/DSestu/sestudio/commit/9f1cf7b63fb15e390344e564e70ee5e7997ad82a))
* Activity, YouTube & Twitch, channels and people get the phone top card too ([#192](https://github.com/DSestu/sestudio/issues/192)) ([5991828](https://github.com/DSestu/sestudio/commit/599182818e8c0c30e1a3b54e1ba0798bc07d45dc))
* desktop gets a slim glass rail with Search on top and Discover opening beside it ([#195](https://github.com/DSestu/sestudio/issues/195)) ([e82ed0d](https://github.com/DSestu/sestudio/commit/e82ed0dd12b130d390faa129283a324cbe0b3b65))
* desktop's mini-player and casting bar become floating glass docks, and the phone Search sheet unblurs as it opens ([#197](https://github.com/DSestu/sestudio/issues/197)) ([a1f5097](https://github.com/DSestu/sestudio/commit/a1f50977dc9f4befc2e47cfa17c0c099995919c5))
* Downloaded and Downloads become one Media destination, with Collection and Queue tabs ([#179](https://github.com/DSestu/sestudio/issues/179)) ([1519165](https://github.com/DSestu/sestudio/commit/151916539d6b20dad8932aebbe2b24ef2cbb6cf0))
* Home becomes a grid of widgets, led by Continue watching with its progress on the frame ([#190](https://github.com/DSestu/sestudio/issues/190)) ([1c785d2](https://github.com/DSestu/sestudio/commit/1c785d2f701c71c6b769d296e9673a18ad0c12cc))
* Home opens on a strip of what needs you now: live channels, today's episodes, finished downloads and problems ([#202](https://github.com/DSestu/sestudio/issues/202)) ([95053d2](https://github.com/DSestu/sestudio/commit/95053d2b2358af93fb90394c7ccf30fa134eedb7))
* on desktop the search moves into each page's glass card, which slides away while scrolling ([#196](https://github.com/DSestu/sestudio/issues/196)) ([d0340df](https://github.com/DSestu/sestudio/commit/d0340df6476f23996f1aa1e6338947fcd5009724))
* on phones the mini-player and the casting bar join the dock as one glass object ([#185](https://github.com/DSestu/sestudio/issues/185)) ([e80e378](https://github.com/DSestu/sestudio/commit/e80e37849feb60284de53aa1ebc09a9f67dd46e0))
* on phones the top card and the dock slide away while scrolling down ([#194](https://github.com/DSestu/sestudio/issues/194)) ([fd76d3c](https://github.com/DSestu/sestudio/commit/fd76d3cef4c6c1380e3791d0f42bbaac8c1c902d))
* Search and Discover open more softly, the dock always meets the mini-player, and the top card stays off the playing video ([#203](https://github.com/DSestu/sestudio/issues/203)) ([1707081](https://github.com/DSestu/sestudio/commit/170708120fe2eba5708d18929608d2320d663a58))
* the desktop search's results panel slides open and closed instead of popping ([#204](https://github.com/DSestu/sestudio/issues/204)) ([b24656a](https://github.com/DSestu/sestudio/commit/b24656a2993b1529e8be763f723650d3220e4fd5))
* the phone's tab bar becomes a floating glass dock, with Search in the middle ([#184](https://github.com/DSestu/sestudio/issues/184)) ([157fee5](https://github.com/DSestu/sestudio/commit/157fee5d1eb1a8afb7aa689f28e5185bc8e01809))
* the server lists followed series' episodes airing in the next 7 days, for Home's Upcoming widget ([#187](https://github.com/DSestu/sestudio/issues/187)) ([d9df3d2](https://github.com/DSestu/sestudio/commit/d9df3d276d1ecca2ad4aa2d3fc3fae3b5198c75c))
* the server recommends titles like the last five you watched, kept only when a site carries them ([#188](https://github.com/DSestu/sestudio/issues/188)) ([8d3b9f0](https://github.com/DSestu/sestudio/commit/8d3b9f083c72a069ce0d7db8f2c55d5e447d7b7f))
* the server reports site reachability, failing watchers and free disk in one health check ([#186](https://github.com/DSestu/sestudio/issues/186)) ([2b7cd51](https://github.com/DSestu/sestudio/commit/2b7cd51632cdfbf8fe5ca87330cd1385c026a3de))
* YouTube and Twitch play at their own qualities, fetching only the one picked ([#193](https://github.com/DSestu/sestudio/issues/193)) ([b5006b7](https://github.com/DSestu/sestudio/commit/b5006b75ad5ce67ce0658ebb684e38097a3b3d3e))


### Bug fixes

* a long title on the watch page wraps instead of ending in an ellipsis ([#206](https://github.com/DSestu/sestudio/issues/206)) ([5b88e00](https://github.com/DSestu/sestudio/commit/5b88e00263c37cd70b928cf112d50763069c6d5c))
* a long video title no longer makes the phone watch page wider than the screen ([#181](https://github.com/DSestu/sestudio/issues/181)) ([7a67a53](https://github.com/DSestu/sestudio/commit/7a67a538f8020c07b5854540982446e02bcf2fdf))
* DLNA casts of YouTube and Twitch play on LG TVs: the TV gets a short stream URL ([#191](https://github.com/DSestu/sestudio/issues/191)) ([8d1ccdf](https://github.com/DSestu/sestudio/commit/8d1ccdff0fc531b4f346bb6143948fb0e8fa6bdb))
* Home's widgets line up side by side, and a video in Continue watching shows its thumbnail ([#199](https://github.com/DSestu/sestudio/issues/199)) ([2c8c991](https://github.com/DSestu/sestudio/commit/2c8c991ba4a44c8e912e3f68114f776c2c5a23c9))
* on phones Continue watching is no taller than its content ([#201](https://github.com/DSestu/sestudio/issues/201)) ([de5bc93](https://github.com/DSestu/sestudio/commit/de5bc93630312996e9d89e84e747b1b43cb0c99c))
* YouTube and Twitch play on a Chromecast, and the Server log opens in the Android app ([#198](https://github.com/DSestu/sestudio/issues/198)) ([95e5b0d](https://github.com/DSestu/sestudio/commit/95e5b0d2e539fa9b621ecc5363b8334e3f19e5bb))


### Documentation

* Home's first run opens on a welcome hero and two ghost tiles ([#200](https://github.com/DSestu/sestudio/issues/200)) ([e2d5e99](https://github.com/DSestu/sestudio/commit/e2d5e996e7ed68c6bfd70570aa0c4c72412ba8af))
* spec and PR plan for the Home dashboard redesign ([#183](https://github.com/DSestu/sestudio/issues/183)) ([8952680](https://github.com/DSestu/sestudio/commit/8952680e9028f1cd56397c09bd9f047263eb1dc7))

## [1.4.0](https://github.com/DSestu/sestudio/compare/v1.3.0...v1.4.0) (2026-11-01)


### New features

* Chromecast from the Android app, Stop in its Server log, and a picture-in-picture video that fits ([#178](https://github.com/DSestu/sestudio/issues/178)) ([5b8a416](https://github.com/DSestu/sestudio/commit/5b8a416b4294210f4423cbdef4ad11c0e0e22150))
* picture-in-picture, background play and phone downloads in the Android app, and a sestudio-dev build beside it ([#176](https://github.com/DSestu/sestudio/issues/176)) ([0446537](https://github.com/DSestu/sestudio/commit/0446537ca3cee1fec11357624d9908c2d5eb591c))
* the Server log in Settings looks and works like a terminal: status, uptime, Copy, Restart, Stop ([#177](https://github.com/DSestu/sestudio/issues/177)) ([4eb6835](https://github.com/DSestu/sestudio/commit/4eb6835afde669f1d69273f99bb9c57435c90367))


### Bug fixes

* give the phone header room for the screen's safe area instead of squashing it ([#174](https://github.com/DSestu/sestudio/issues/174)) ([d9eee44](https://github.com/DSestu/sestudio/commit/d9eee44244eee4d0c59b9e5f538dd4bd3df4ddf8))

## [1.3.0](https://github.com/DSestu/sestudio/compare/v1.2.0...v1.3.0) (2026-11-01)


### New features

* an Android app QR code beside the Colab one in Settings → Share sestudio ([#172](https://github.com/DSestu/sestudio/issues/172)) ([36c2eca](https://github.com/DSestu/sestudio/commit/36c2eca427e9da5f80a6aefd2dbacfc0fc2dc4b4))
* attach the Android app to every release as sestudio.apk, signed with the release key ([#167](https://github.com/DSestu/sestudio/issues/167)) ([b154716](https://github.com/DSestu/sestudio/commit/b154716e14ff1d9d2ecb2c757400e87aaded7f8a))
* the Android app shows sestudio at the phone's Wi-Fi address over HTTPS, with fullscreen video ([#168](https://github.com/DSestu/sestudio/issues/168)) ([e65a0f0](https://github.com/DSestu/sestudio/commit/e65a0f078230ba338379435bc6a4f2f8efba0155))


### Bug fixes

* say why a Twitch broadcast will not play, and start YouTube videos on their original audio instead of an AI dub ([#170](https://github.com/DSestu/sestudio/issues/170)) ([b703b33](https://github.com/DSestu/sestudio/commit/b703b33fed1864c7422ca1031451b0d811a9d780))
* stop phone pages being 6 px wider than the screen, which let them slide up and down ([#173](https://github.com/DSestu/sestudio/issues/173)) ([df02015](https://github.com/DSestu/sestudio/commit/df020153d9bbe083ee33ce300dc998e31205e374))


### Documentation

* lead the README with the three ways to run sestudio, the Android app's QR code among them ([#171](https://github.com/DSestu/sestudio/issues/171)) ([e5ef410](https://github.com/DSestu/sestudio/commit/e5ef410d15071b9fba32aa1a3f7490fcff2b34d1))

## [1.2.0](https://github.com/DSestu/sestudio/compare/v1.1.1...v1.2.0) (2026-11-01)


### New features

* a Server log in Settings, showing what the server prints in its terminal ([#165](https://github.com/DSestu/sestudio/issues/165)) ([f7c3f3c](https://github.com/DSestu/sestudio/commit/f7c3f3c8c50b794f01dba171817610f6ce09c799))
* an Android app skeleton that shows sestudio full screen, built and linted in CI ([#160](https://github.com/DSestu/sestudio/issues/160)) ([4efe4fc](https://github.com/DSestu/sestudio/commit/4efe4fcad8c23c907b1945da610eca2590816e46))
* find and follow YouTube and Twitch channels from the YouTube & Twitch page, and fold its sidebar rows with Discover ([#164](https://github.com/DSestu/sestudio/issues/164)) ([e3af5a0](https://github.com/DSestu/sestudio/commit/e3af5a0e29b3ec4967e53792a073428cc6b785e5))
* follow a channel straight from a pasted link's card ([#156](https://github.com/DSestu/sestudio/issues/156)) ([244c8d8](https://github.com/DSestu/sestudio/commit/244c8d849a58d84e7b53d01f56cf8a22bf89e5e7))
* follow a YouTube or Twitch channel to hear about new videos and streams, and download them as they land ([#150](https://github.com/DSestu/sestudio/issues/150)) ([4894098](https://github.com/DSestu/sestudio/commit/4894098c4d8f39e17898269f9f7baefb72af392d))
* full-width pages, a clickable top match, a labelled Options button and clearer poster rows ([#138](https://github.com/DSestu/sestudio/issues/138)) ([89e85e6](https://github.com/DSestu/sestudio/commit/89e85e6c14c48feefb0aa56794198da2814d7e40))
* import YouTube subscriptions from Google Takeout and Twitch channels by name ([#152](https://github.com/DSestu/sestudio/issues/152)) ([03dcac9](https://github.com/DSestu/sestudio/commit/03dcac9968470f1cb324562f1d0bc85a9e8e8b11))
* open a YouTube or Twitch channel as a page of its latest videos ([#149](https://github.com/DSestu/sestudio/issues/149)) ([9fe84da](https://github.com/DSestu/sestudio/commit/9fe84dab8c018a9d8de18dfc6e9997dcc13f6c0b))
* paste a YouTube or Twitch link into search to play or download it ([#148](https://github.com/DSestu/sestudio/issues/148)) ([6d82eb1](https://github.com/DSestu/sestudio/commit/6d82eb18419888a217b45ac9a089ebdce7bbaea0))
* play and download YouTube and Twitch links through yt-dlp ([#145](https://github.com/DSestu/sestudio/issues/145)) ([41c875a](https://github.com/DSestu/sestudio/commit/41c875a2dc0b08e0fb8dd36edfc382e93e4db184))
* play YouTube in H.264 so Chromecast and TVs can decode it, and label YouTube and Twitch titles as videos ([#147](https://github.com/DSestu/sestudio/issues/147)) ([5441d5d](https://github.com/DSestu/sestudio/commit/5441d5dd149e770562d8a79a69f77f1724db27bc))
* put the player first in the Watch view, dock it on phones, add the search bar and a denser episode queue ([#142](https://github.com/DSestu/sestudio/issues/142)) ([df6f2b8](https://github.com/DSestu/sestudio/commit/df6f2b8e47d1a81e70190cec6fc726560f81820f))
* put YouTube and Twitch in Discover with a Creators page of who is live, who you follow and their latest videos ([#154](https://github.com/DSestu/sestudio/issues/154)) ([e888b90](https://github.com/DSestu/sestudio/commit/e888b906e08695444c017a14501d9c6df680baa3))
* run sestudio on an Android phone through Termux, and serve the built app's own files ([#166](https://github.com/DSestu/sestudio/issues/166)) ([1adf2f5](https://github.com/DSestu/sestudio/commit/1adf2f5591bd5f4e73e873765be954bf5df28c3b))
* run sestudio on Google Colab from a one-cell notebook, and share it from Settings ([#144](https://github.com/DSestu/sestudio/issues/144)) ([627348a](https://github.com/DSestu/sestudio/commit/627348a3e678bb738072bb9a36244286d151e407))
* run YouTube extraction on Node when Deno is missing, warn in Settings when neither is there, and bump yt-dlp ([#143](https://github.com/DSestu/sestudio/issues/143)) ([19e3d68](https://github.com/DSestu/sestudio/commit/19e3d68eab7fb9547b848b27d424b7da64293f83))
* search Twitch channels, keep YouTube and Twitch in view, and stop tripping YouTube's rate limit ([#161](https://github.com/DSestu/sestudio/issues/161)) ([b9e65d3](https://github.com/DSestu/sestudio/commit/b9e65d37b6581939797dfabe868be699d198a4bd))
* search YouTube from the search bar's new Videos kind ([#153](https://github.com/DSestu/sestudio/issues/153)) ([dc4aa43](https://github.com/DSestu/sestudio/commit/dc4aa436fb51ab547c7b74ad9a7754e91644184d))
* show a followed channel's videos as 16:9 thumbnails in New for you and Activity ([#155](https://github.com/DSestu/sestudio/issues/155)) ([ef27d0b](https://github.com/DSestu/sestudio/commit/ef27d0b712574a08cdf0d9baf0a104f62b8da493))
* show followed Twitch channels that are live on Home, and record a live stream from its channel page ([#151](https://github.com/DSestu/sestudio/issues/151)) ([c533c6c](https://github.com/DSestu/sestudio/commit/c533c6c2d8f0baf51e29d03ca47cfdb7db2e82b2))
* switch the search preview's kind with the arrow keys, and slide the blue between the chips ([#141](https://github.com/DSestu/sestudio/issues/141)) ([6f92393](https://github.com/DSestu/sestudio/commit/6f923935621966415415a85a6a17ed1f95189e86))
* tabs for a channel's past streams and highlights, and how often it posts ([#157](https://github.com/DSestu/sestudio/issues/157)) ([42d166e](https://github.com/DSestu/sestudio/commit/42d166e5453e95e25b4be2d2be9c1951ee8de06f))
* the Android app runs sestudio's server itself, in a foreground service with a Stop notification ([#163](https://github.com/DSestu/sestudio/issues/163)) ([9b0caa9](https://github.com/DSestu/sestudio/commit/9b0caa9ee025ea83ac21df46bd2f88118566047e))
* the Android app sets up its own Linux on first launch, with setup screens, and runs uv in it ([#162](https://github.com/DSestu/sestudio/issues/162)) ([3dcf8c6](https://github.com/DSestu/sestudio/commit/3dcf8c661d02550bd24425f117480787ca2e8ad1))


### Bug fixes

* draw AI frames on a Mac's GPU, through ncnn on Vulkan or CoreML as an ML program ([#140](https://github.com/DSestu/sestudio/issues/140)) ([cdfe954](https://github.com/DSestu/sestudio/commit/cdfe954c2ba0bd9d0aaaffb1e69db2d53d112bec))


### Documentation

* point to the Colab notebook from the README's header and Quick start ([#146](https://github.com/DSestu/sestudio/issues/146)) ([5c99178](https://github.com/DSestu/sestudio/commit/5c99178445a162bf48ea5f555d2a2fe205540476))


### Performance improvements

* cut another 1-2 s off opening a YouTube or Twitch video, and reuse the proxy's upstream connections ([#159](https://github.com/DSestu/sestudio/issues/159)) ([0b24c4e](https://github.com/DSestu/sestudio/commit/0b24c4eeb988344b6afec333e5f4cbf48bd9a952))
* start YouTube and Twitch streams in about 2 s instead of 13 by probing only a master's best variant ([#158](https://github.com/DSestu/sestudio/issues/158)) ([1d2c00b](https://github.com/DSestu/sestudio/commit/1d2c00bae0fd68a8194aaebe12565b87133d5699))

## [1.1.1](https://github.com/DSestu/sestudio/compare/v1.1.0...v1.1.1) (2026-10-26)


### Bug fixes

* stop the player going black over plain HTTP, where crypto.randomUUID does not exist ([#135](https://github.com/DSestu/sestudio/issues/135)) ([b5160dc](https://github.com/DSestu/sestudio/commit/b5160dcc9dbf27d93fa5c69c7e9a1e4364927ab3))

## [1.1.0](https://github.com/DSestu/sestudio/compare/v1.0.0...v1.1.0) (2026-10-26)


### New features

* add BFlix as a source, streaming films and series through vidnest ([#130](https://github.com/DSestu/sestudio/issues/130)) ([9fce680](https://github.com/DSestu/sestudio/commit/9fce6801f6ca2dc6b61cd31ff67b3015ef5c03d7))
* list BFlix in Discover, with TMDB's filters and cards that open on BFlix ([#133](https://github.com/DSestu/sestudio/issues/133)) ([df95e50](https://github.com/DSestu/sestudio/commit/df95e5061a652202b21fc8e207576dabee27123e))
* make People its own search kind, and fold people under Everything's titles ([#131](https://github.com/DSestu/sestudio/issues/131)) ([d6ffe7b](https://github.com/DSestu/sestudio/commit/d6ffe7b2f24d9d28d635adec7a9eff09cb277030))
* show BFlix's favicon in the source lists ([#134](https://github.com/DSestu/sestudio/issues/134)) ([74e026d](https://github.com/DSestu/sestudio/commit/74e026d92db5211da42db781275c05ae41791ceb))
* show each source's favicon in the Discover rail and phone menu ([#132](https://github.com/DSestu/sestudio/issues/132)) ([dab2649](https://github.com/DSestu/sestudio/commit/dab26491f2446408451543f6b623176b65f83d30))


### Bug fixes

* catch scene cuts by their jump, so RIFE stops morphing between similar shots ([#128](https://github.com/DSestu/sestudio/issues/128)) ([bcc27b8](https://github.com/DSestu/sestudio/commit/bcc27b80fa754fb0c51ad1ec8071ad31eade52cd))
* keep the bottom padding of modals on desktop, so the Filters sheet isn't cut off ([#124](https://github.com/DSestu/sestudio/issues/124)) ([e38d0ab](https://github.com/DSestu/sestudio/commit/e38d0abc254e2668b3207c86e962e6ba9f0da0bd))
* keep the Ctrl K hint on one line when the search bar is narrow ([#127](https://github.com/DSestu/sestudio/issues/127)) ([5a7e5e5](https://github.com/DSestu/sestudio/commit/5a7e5e5f4a7ed446a549be95fe95fd947c6733fb))
* list a site once in the sources panel when its pages come from two mirror hosts ([#129](https://github.com/DSestu/sestudio/issues/129)) ([c9e7131](https://github.com/DSestu/sestudio/commit/c9e7131e315fd7041fe4fa9cf797a25f1882729d))


### Miscellaneous Chores

* wait for CI and merge from a background shell command, not a subagent ([#126](https://github.com/DSestu/sestudio/issues/126)) ([40cf840](https://github.com/DSestu/sestudio/commit/40cf8409b56d2e6efc885bff2a57b31a44e508e4))

## [1.0.0](https://github.com/DSestu/sestudio/compare/v0.20.0...v1.0.0) (2026-10-25)


### ⚠ BREAKING CHANGES

* remove the senpai stream source; fstream is now the default site ([#98](https://github.com/DSestu/sestudio/issues/98))

### New features

* add KissKH as a source for Asian dramas, films and anime, with its own Home rows and French subtitles ([#99](https://github.com/DSestu/sestudio/issues/99)) ([b719f86](https://github.com/DSestu/sestudio/commit/b719f8614dbf6133714a62819bb28f6662ed81cb))
* add UniqueStream as a source, and browse every catalogue from a new Discover tab ([#100](https://github.com/DSestu/sestudio/issues/100)) ([611e858](https://github.com/DSestu/sestudio/commit/611e8582951611948f740f7a6ae646c26fa2d8f9))
* browse FStream, French-Manga and KissKH from Discover, and link each source to its site ([#102](https://github.com/DSestu/sestudio/issues/102)) ([c43b205](https://github.com/DSestu/sestudio/commit/c43b2055aba5f3c5e50afcd7226bca9c233f94fd))
* cast at another frame rate, and change quality or rate without a restart ([#78](https://github.com/DSestu/sestudio/issues/78)) ([92c8d98](https://github.com/DSestu/sestudio/commit/92c8d98dd9fd12edcb374957f1380df647f44aa1))
* change the browser player's frame rate in place, as a cast does ([#90](https://github.com/DSestu/sestudio/issues/90)) ([72d0fc8](https://github.com/DSestu/sestudio/commit/72d0fc81deaa4f7fd6e23dc8e66fabfbb84e343f))
* fetch the AI runtime on first use, uncap TVs, and move the rate picker ([#80](https://github.com/DSestu/sestudio/issues/80)) ([233a433](https://github.com/DSestu/sestudio/commit/233a433fb31c1f3771c873ed306a0139f73971c6))
* fold the search page's controls behind one Options button ([#114](https://github.com/DSestu/sestudio/issues/114)) ([053098c](https://github.com/DSestu/sestudio/commit/053098ccd41e90a2ec1b48620f54ec072faec9c2))
* give desktop Discover its rail and heading, and search one bar on every page ([#105](https://github.com/DSestu/sestudio/issues/105)) ([f849cf0](https://github.com/DSestu/sestudio/commit/f849cf0312b5e27dc6bda11aa5248287e1582eae))
* give every empty search page a way out, and suggest the title a typo meant ([#123](https://github.com/DSestu/sestudio/issues/123)) ([2e6c5f6](https://github.com/DSestu/sestudio/commit/2e6c5f6d4e33d52547dd8d2b9969806f7c94a868))
* give the phone search its own row and the kinds their own line, with counts ([#113](https://github.com/DSestu/sestudio/issues/113)) ([f712728](https://github.com/DSestu/sestudio/commit/f712728a10a140fc7725c7558794a71c950e3409))
* list a mixed search as one row per kind, each with See all ([#118](https://github.com/DSestu/sestudio/issues/118)) ([955a82f](https://github.com/DSestu/sestudio/commit/955a82f36933ff8a914fb3775f0eaee98f9d087e))
* list every search result in the phone Discover menu, under a frosted button that counts what's left ([#110](https://github.com/DSestu/sestudio/issues/110)) ([cc1c2b4](https://github.com/DSestu/sestudio/commit/cc1c2b48176f66a819d53093b8b0c3a540606236))
* list the episodes on disk whose title matches a search, by show ([#121](https://github.com/DSestu/sestudio/issues/121)) ([9361d19](https://github.com/DSestu/sestudio/commit/9361d19810532d78193f8287a65cae3bce27ec01))
* offer 90 fps, and trim the frame rate picker to numbers and a sparkle ([#83](https://github.com/DSestu/sestudio/issues/83)) ([6382c3a](https://github.com/DSestu/sestudio/commit/6382c3a5dd231040a268da1140e829ba7bd49f92))
* offer every cast quality up to the source's own, above 1080p too ([#75](https://github.com/DSestu/sestudio/issues/75)) ([5c9d409](https://github.com/DSestu/sestudio/commit/5c9d409647cdf7d09c84d8d94995305b3644d07f))
* offer only the frame rates this GPU can draw in time ([#79](https://github.com/DSestu/sestudio/issues/79)) ([3a6c745](https://github.com/DSestu/sestudio/commit/3a6c745392498103f93c2c09d7444a0250a7a115))
* open every source of a search as a histogram, in a side panel or a sheet ([#116](https://github.com/DSestu/sestudio/issues/116)) ([ae14bd9](https://github.com/DSestu/sestudio/commit/ae14bd9768650556ab1f9a9c34a527c05bbef588))
* pick a frame rate up to 144 fps, the frames in between drawn by AI ([#77](https://github.com/DSestu/sestudio/issues/77)) ([f4b2a53](https://github.com/DSestu/sestudio/commit/f4b2a533628e9fcc41352353d4937a1d4a326c85))
* pick the frame rate from a dropdown beside the cast button on a phone ([#84](https://github.com/DSestu/sestudio/issues/84)) ([047b5ad](https://github.com/DSestu/sestudio/commit/047b5ad9ad7066160a6d3ae421269eb1a35d27b1))
* play the source's rate until AI frames are ready, and swap to them as they are ([#91](https://github.com/DSestu/sestudio/issues/91)) ([0199ced](https://github.com/DSestu/sestudio/commit/0199ced97ee160aa27880fbbf885a064c6a3e495))
* put the results page first in every search preview, remember recent searches, and grow the phone menu to the top while searching ([#107](https://github.com/DSestu/sestudio/issues/107)) ([baece96](https://github.com/DSestu/sestudio/commit/baece9617e215adc795fd6c431635a5e77890c4b))
* quality, frame rate, voice and captions as dropdowns, Source by default, and a restart button ([#92](https://github.com/DSestu/sestudio/issues/92)) ([8ed7d80](https://github.com/DSestu/sestudio/commit/8ed7d80275e9258a5a355a80ddc545ec817b042d))
* rate every source's Discover cards by their TMDB match ([#103](https://github.com/DSestu/sestudio/issues/103)) ([b1b1ee9](https://github.com/DSestu/sestudio/commit/b1b1ee9f49cf91704fb7335d85554ee281c79ef6))
* remove the senpai stream source; fstream is now the default site ([#98](https://github.com/DSestu/sestudio/issues/98)) ([dfb57bc](https://github.com/DSestu/sestudio/commit/dfb57bc71b487684403f5013c8a428b505292978))
* report how each source fared in a search, and stop waiting on a slow one ([#111](https://github.com/DSestu/sestudio/issues/111)) ([ece34b0](https://github.com/DSestu/sestudio/commit/ece34b0e1d21f5eeb41bf73c2ab0d7e88e2f646d))
* save Discover cards to the watchlist and favourites again ([#106](https://github.com/DSestu/sestudio/issues/106)) ([2c88aaf](https://github.com/DSestu/sestudio/commit/2c88aafca94350e1978830be75f4cbdde9864b1a))
* show a searched-for person as the top match, and only people with a face ([#122](https://github.com/DSestu/sestudio/issues/122)) ([efddd6e](https://github.com/DSestu/sestudio/commit/efddd6ea0a126a7e60f57dd1fbd4e7e4e1afb661))
* show how many results each source found, and filter by clicking them ([#115](https://github.com/DSestu/sestudio/issues/115)) ([0eaaa9c](https://github.com/DSestu/sestudio/commit/0eaaa9ca9f79d738bb8e29ee6ce542fd9ce2ea5e))
* show live GPU, CPU, memory and buffer graphs while AI draws frames ([#87](https://github.com/DSestu/sestudio/issues/87)) ([f3b144a](https://github.com/DSestu/sestudio/commit/f3b144aaeca221fa16fce661c695a5f9d8a46e15))
* show the AI setup's progress, and run it again or turn it off from the settings ([#88](https://github.com/DSestu/sestudio/issues/88)) ([59e4aea](https://github.com/DSestu/sestudio/commit/59e4aeabf1b8381597f566d4d1b509117640126f))
* show the search's clear top match big, with Play next to it ([#117](https://github.com/DSestu/sestudio/issues/117)) ([7c7b5a8](https://github.com/DSestu/sestudio/commit/7c7b5a86d0f50ee2e3ea9cdd985887ad3aa4b2ac))
* smooth anime's held drawings with AI frames, up to a hold set in Settings and under the player ([#96](https://github.com/DSestu/sestudio/issues/96)) ([0314ec1](https://github.com/DSestu/sestudio/commit/0314ec13ed36cb50dc1f8181be27f17483dde1c7))
* switch Discover sources on phones from a menu that slides out of the tab bar ([#104](https://github.com/DSestu/sestudio/issues/104)) ([556b6ef](https://github.com/DSestu/sestudio/commit/556b6efb8923916e325bad2ab52c952fb32b6542))
* tell a search what's on disk as shows, and resume the top match from there ([#119](https://github.com/DSestu/sestudio/issues/119)) ([59d2579](https://github.com/DSestu/sestudio/commit/59d2579e9cac97b85b1273b2c1564e2d40606e68))
* walk a top match's seasons and episodes on disk from the search page ([#120](https://github.com/DSestu/sestudio/issues/120)) ([d356aa4](https://github.com/DSestu/sestudio/commit/d356aa4f0ca1e663f99223eb7bff1288290d8e97))


### Bug fixes

* call the player's buffer graph what it shows, seconds playable ahead ([#89](https://github.com/DSestu/sestudio/issues/89)) ([6ff7bdd](https://github.com/DSestu/sestudio/commit/6ff7bddb1caf18e0a22fe8fda03fcbddeffbf268))
* cap the player's buffer by size too while AI is on, and show LIVE for segments sent as AI ([#95](https://github.com/DSestu/sestudio/issues/95)) ([5078d94](https://github.com/DSestu/sestudio/commit/5078d945aacba3aee10fef4ab6d74bd81daf964c))
* draw AI frames in time for the player, play Source untouched, and restart with the launch command ([#93](https://github.com/DSestu/sestudio/issues/93)) ([302b0ff](https://github.com/DSestu/sestudio/commit/302b0ff7f3d7cd0e2dfd80414172489846fb24cc))
* keep the position when changing frame rate, and name the TV's rate ([#82](https://github.com/DSestu/sestudio/issues/82)) ([826efb6](https://github.com/DSestu/sestudio/commit/826efb6b7edd1fe0ffadf42f33f97e664b4d8b9e))
* let Discover switch catalogue instead of snapping back to the current one ([#101](https://github.com/DSestu/sestudio/issues/101)) ([840cc5a](https://github.com/DSestu/sestudio/commit/840cc5ab03e405d5863d3e0bb5c72e6a1c8f5032))
* let TensorRT draw frames for 144p pictures narrower than 256 pixels ([#85](https://github.com/DSestu/sestudio/issues/85)) ([6ad37cb](https://github.com/DSestu/sestudio/commit/6ad37cb15c856f3534c80359745611b3ad5a0c2c))
* show FStream titles with their quotes instead of backslashes ([#112](https://github.com/DSestu/sestudio/issues/112)) ([1504269](https://github.com/DSestu/sestudio/commit/15042696c1facb3f5fb9a6046b6c29090e027d6f))
* switch to another site when senpai's ad gate blocks a title, and stop logging players hanging up ([#97](https://github.com/DSestu/sestudio/issues/97)) ([785dcc8](https://github.com/DSestu/sestudio/commit/785dcc8288aaae6e34b5f67f5647e9cb1b9d3299))
* unlock vidzy streams past 90 s with its gate key, and stop hammering a refusing source ([#94](https://github.com/DSestu/sestudio/issues/94)) ([17281ad](https://github.com/DSestu/sestudio/commit/17281add6e77a6fb3b8487914e9cb25e67605c2f))


### Miscellaneous Chores

* add build.sh and build.bat to rebuild the frontend by hand ([#108](https://github.com/DSestu/sestudio/issues/108)) ([ddf4857](https://github.com/DSestu/sestudio/commit/ddf4857d965646e61ec45aff344724768e2b90d1))
* move Claude's repo memories into CLAUDE.md so they follow the repo ([#109](https://github.com/DSestu/sestudio/issues/109)) ([e6d5838](https://github.com/DSestu/sestudio/commit/e6d58387f0aad9074db423261cc2ba76f8e72e28))


### Performance improvements

* draw AI frames on TensorRT on NVIDIA, and convert them on the GPU ([#81](https://github.com/DSestu/sestudio/issues/81)) ([958f3ef](https://github.com/DSestu/sestudio/commit/958f3ef8ac4c1dc6ab462e5a0d9a0f989aebc364))
* stop building segments at a setting the player has left ([#86](https://github.com/DSestu/sestudio/issues/86)) ([10daff5](https://github.com/DSestu/sestudio/commit/10daff56e9be4ba98b0324decb9c79f4ab46cf23))

## [0.20.0](https://github.com/DSestu/sestudio/compare/v0.19.0...v0.20.0) (2026-10-23)


### New features

* encode live transcodes on the GPU when one is available ([#68](https://github.com/DSestu/sestudio/issues/68)) ([19e7187](https://github.com/DSestu/sestudio/commit/19e7187c83dd84d07b9433ad0394ec28b1d362b6))
* pick a quality for downloaded files, and let Auto drop it on a slow link ([#70](https://github.com/DSestu/sestudio/issues/70)) ([5f13245](https://github.com/DSestu/sestudio/commit/5f132450bbd1250150e112c69c5b8918b5ad9208))
* pick the quality a TV is sent, and change it while casting ([#71](https://github.com/DSestu/sestudio/issues/71)) ([1fd7b55](https://github.com/DSestu/sestudio/commit/1fd7b55e7317cf1eaa4f39e05eade26d964b972e))
* re-encode provider streams at every quality too, and send TVs one stream ([#74](https://github.com/DSestu/sestudio/issues/74)) ([563b3c4](https://github.com/DSestu/sestudio/commit/563b3c4d48d75091e861063e50f1b83e45b6805a))


### Bug fixes

* keep the cast quality selector after a page reload, and drop dead code ([#73](https://github.com/DSestu/sestudio/issues/73)) ([4b23ea0](https://github.com/DSestu/sestudio/commit/4b23ea021bd681405f28ddae69173db450c3b0e9))

## [0.19.0](https://github.com/DSestu/sestudio/compare/v0.18.0...v0.19.0) (2026-10-23)


### New features

* cast any downloaded file to a DLNA TV, re-encoded as it plays ([#67](https://github.com/DSestu/sestudio/issues/67)) ([0e8fc3f](https://github.com/DSestu/sestudio/commit/0e8fc3f782d4b2e0224e13d68ba5f4ca33ca753c))


### Bug fixes

* show the frame grab on Watching rows for unmatched downloads ([#65](https://github.com/DSestu/sestudio/issues/65)) ([40c54ef](https://github.com/DSestu/sestudio/commit/40c54ef2b95b700ac5fd851bc7e4683db7f8a005))

## [0.18.0](https://github.com/DSestu/sestudio/compare/v0.17.0...v0.18.0) (2026-10-19)


### New features

* allow deleting downloaded files only from a danger-zone setting ([#64](https://github.com/DSestu/sestudio/issues/64)) ([06c757c](https://github.com/DSestu/sestudio/commit/06c757c137061a36352f59233736542eae876929))
* explain what the player is waiting on when it stalls ([#59](https://github.com/DSestu/sestudio/issues/59)) ([1a85af8](https://github.com/DSestu/sestudio/commit/1a85af8a8eaabd9edfa3459148a1b33118ac0871))
* return to the same downloaded folder and filter when going back ([#63](https://github.com/DSestu/sestudio/issues/63)) ([cfec988](https://github.com/DSestu/sestudio/commit/cfec988f9653829ab8088bd385063d9b1a038030))
* show each step of a cast and why it failed ([#61](https://github.com/DSestu/sestudio/issues/61)) ([8bd16b2](https://github.com/DSestu/sestudio/commit/8bd16b2e8422b0949ed7d33ec0e0f88784d13dae))


### Bug fixes

* keep downloaded files playable when the media disk is asleep ([#57](https://github.com/DSestu/sestudio/issues/57)) ([25da0ab](https://github.com/DSestu/sestudio/commit/25da0ab2de7dea459c39b5ec79f42021108a07e7))
* keep the browser playing when casting to a TV fails ([#60](https://github.com/DSestu/sestudio/issues/60)) ([8da512b](https://github.com/DSestu/sestudio/commit/8da512b95792ce3ed36a0ea6fd66a0c0e45d747b))
* play a download with no language folder whatever site is open ([#62](https://github.com/DSestu/sestudio/issues/62)) ([bb187dd](https://github.com/DSestu/sestudio/commit/bb187dd9b7acc9275901288999d76deac00fe881))

## [0.17.0](https://github.com/DSestu/sestudio/compare/v0.16.3...v0.17.0) (2026-10-19)


### New features

* play files no browser opens by transcoding them as they are watched ([#55](https://github.com/DSestu/sestudio/issues/55)) ([f0f279c](https://github.com/DSestu/sestudio/commit/f0f279cf3ebb9c30bef48d2ecb9db486e7722e0f))


### Bug fixes

* keep downloaded playback working next to the explorer, and make AC-3 rips audible ([#53](https://github.com/DSestu/sestudio/issues/53)) ([3e0e291](https://github.com/DSestu/sestudio/commit/3e0e29121d2e903ffb2646bbf71f4e8179e49d89))
* restore vidzy and luluvid streams and downloads ([#56](https://github.com/DSestu/sestudio/issues/56)) ([168a0b6](https://github.com/DSestu/sestudio/commit/168a0b6ae1bdcb5bc2e33953898717134f4425d7))

## [0.16.3](https://github.com/DSestu/sestudio/compare/v0.16.2...v0.16.3) (2026-09-14)


### Bug fixes

* remount media provider on source-kind swap to unstick downloaded playback ([#51](https://github.com/DSestu/sestudio/issues/51)) ([93279c6](https://github.com/DSestu/sestudio/commit/93279c6372ea157f54b682aee8b8b7ef11211d7f))

## [0.16.2](https://github.com/DSestu/sestudio/compare/v0.16.1...v0.16.2) (2026-09-11)


### Bug fixes

* stop mobile layout scrolling horizontally ([bf8bcd5](https://github.com/DSestu/sestudio/commit/bf8bcd56ea1a50ecc9776f2c42ea5cb119ed258c))
* stop mobile layout scrolling horizontally ([#49](https://github.com/DSestu/sestudio/issues/49)) ([cc412e0](https://github.com/DSestu/sestudio/commit/cc412e004ab828051ebb278e6d3e113a1cfb839b))

## [0.16.1](https://github.com/DSestu/sestudio/compare/v0.16.0...v0.16.1) (2026-08-19)


### Bug fixes

* keep cast media on the page origin when serving HTTPS-only ([c4b3533](https://github.com/DSestu/sestudio/commit/c4b35335b569861f9cd58acf63e2e2d3de8c4225))

## [0.16.0](https://github.com/DSestu/sestudio/compare/v0.15.0...v0.16.0) (2026-08-18)


### New features

* add notifications & watch list ([9d2a75c](https://github.com/DSestu/sestudio/commit/9d2a75c17f1bef9b9da6f8c81e2545a8c54c9bcd))

## [0.15.0](https://github.com/DSestu/sestudio/compare/v0.14.0...v0.15.0) (2026-08-18)


### New features

* add local files in search ([bf3aea7](https://github.com/DSestu/sestudio/commit/bf3aea72dbd2e66a9e5de281c384c148d1fed99e))

## [0.14.0](https://github.com/DSestu/sestudio/compare/v0.13.1...v0.14.0) (2026-08-17)


### New features

* Add local folder and local playing ([7a4560a](https://github.com/DSestu/sestudio/commit/7a4560ac5ba564b9099aef41e84c50f2e0a2fa58))


### Bug fixes

* make senpai's non-faststart mp4s playable over DLNA ([#44](https://github.com/DSestu/sestudio/issues/44)) ([2c7f672](https://github.com/DSestu/sestudio/commit/2c7f6725825682bdfe43ea187aaee7868a0581ef))

## [0.13.1](https://github.com/DSestu/sestudio/compare/v0.13.0...v0.13.1) (2026-08-14)


### Bug fixes

* support vidzy's unpacked embed format and flexible src: spacing ([9c7ce8f](https://github.com/DSestu/sestudio/commit/9c7ce8fbd488db217a5ed68f0b4cd484fb2ded5a))

## [0.13.0](https://github.com/DSestu/sestudio/compare/v0.12.0...v0.13.0) (2026-08-07)


### New features

* dynamic resolving ([103c585](https://github.com/DSestu/sestudio/commit/103c5850e8f7a11c1c76493f17f02a113fee9250))

## [0.12.0](https://github.com/DSestu/sestudio/compare/v0.11.0...v0.12.0) (2026-08-06)


### New features

* abstract the stream site ([d856fa5](https://github.com/DSestu/sestudio/commit/d856fa524630298bc401acc586c7714e69c5b446))
* add new vidzy deobfuscation ([f8b9cab](https://github.com/DSestu/sestudio/commit/f8b9cab2a9c957fde9f1b0095a13c49c76ac84d7))
* multiple searches, added people search, added a provider ([44dcb1a](https://github.com/DSestu/sestudio/commit/44dcb1ac11753f561792077884bbbadac40e79b6))


### Miscellaneous Chores

* add tailscale doc ([f27a367](https://github.com/DSestu/sestudio/commit/f27a3670ec41fa886f59b077142037c47343a131))

## [0.11.0](https://github.com/DSestu/sestudio/compare/v0.10.1...v0.11.0) (2026-08-05)


### New features

* trigger release please ([fbc0397](https://github.com/DSestu/sestudio/commit/fbc039734e20a8ece19d9b05acb03df806642053))

## [0.10.1](https://github.com/DSestu/sestudio/compare/v0.10.0...v0.10.1) (2026-08-05)


### Code refactoring

* improve library ([bea0da2](https://github.com/DSestu/sestudio/commit/bea0da2a8bb89a4b1a3ac1c6993dd312e1b1e266))

## [0.10.0](https://github.com/DSestu/sestudio/compare/v0.9.0...v0.10.0) (2026-08-05)


### New features

* detailed view in search ([0226a99](https://github.com/DSestu/sestudio/commit/0226a99085f92489c8b912ccd379d1772a6be478))
* voe filmoon providers ([#38](https://github.com/DSestu/sestudio/issues/38)) ([4ce9ba5](https://github.com/DSestu/sestudio/commit/4ce9ba52937369c9ce2315a915db913070b40afa))


### Bug fixes

* **vidzy:** execute embeds' inline decoder instead of modelling it ([e51b4f9](https://github.com/DSestu/sestudio/commit/e51b4f9495346548f4f9a5032c2376ecbc2b0abb))

## [0.9.0](https://github.com/DSestu/sestudio/compare/v0.8.0...v0.9.0) (2026-08-04)


### New features

* Improve TMDB experience ([#36](https://github.com/DSestu/sestudio/issues/36)) ([2162e22](https://github.com/DSestu/sestudio/commit/2162e22aee77f4937d3b506e0c92b60adbaf082b))
* settings page and TMDB key ([5d4176a](https://github.com/DSestu/sestudio/commit/5d4176aeee04042bfac167dbe14cd31c8fe29278))


### Bug fixes

* search duplicates ([#35](https://github.com/DSestu/sestudio/issues/35)) ([98f16b5](https://github.com/DSestu/sestudio/commit/98f16b53baf62f0798c975e29369a4d6c8694cba))


### Code refactoring

* Add select all button in favorites ([#33](https://github.com/DSestu/sestudio/issues/33)) ([1f7fc27](https://github.com/DSestu/sestudio/commit/1f7fc27936f6e04c28e1382c937da642b87cbbb6))
* layout of tmdb ([2f93c6e](https://github.com/DSestu/sestudio/commit/2f93c6e9f2bde0f3669c4dc2b8219d5ffa280b9b))

## [0.8.0](https://github.com/DSestu/sestudio/compare/v0.7.1...v0.8.0) (2026-08-04)


### New features

* Improve watching lists ([#30](https://github.com/DSestu/sestudio/issues/30)) ([8c26c8d](https://github.com/DSestu/sestudio/commit/8c26c8d49f42e150aef1643feca2f338f4e6d7cb))


### Bug fixes

* Decode Vidzy embeds across rotating obfuscation schemes ([#32](https://github.com/DSestu/sestudio/issues/32)) ([767496b](https://github.com/DSestu/sestudio/commit/767496b33fc6c80551e26b88dcd9dd3d3e6add86))

## [0.7.1](https://github.com/DSestu/sestudio/compare/v0.7.0...v0.7.1) (2026-08-03)


### Code refactoring

* Put all user data server-side ([#27](https://github.com/DSestu/sestudio/issues/27)) ([b087d63](https://github.com/DSestu/sestudio/commit/b087d6331d1e2c7ccae7f954b02e1ddce7eb2f45))

## [0.7.0](https://github.com/DSestu/sestudio/compare/v0.6.2...v0.7.0) (2026-08-03)


### New features

* Add miniplayer ([#25](https://github.com/DSestu/sestudio/issues/25)) ([5058194](https://github.com/DSestu/sestudio/commit/505819446081c76e5fc5412a136248b5cee0f090))
* Improve casting interface ([#22](https://github.com/DSestu/sestudio/issues/22)) ([4493f67](https://github.com/DSestu/sestudio/commit/4493f67c3554c9e4ffb3de28d8af68e8d18aac5a))

## [0.6.2](https://github.com/DSestu/sestudio/compare/v0.6.1...v0.6.2) (2026-08-02)


### Bug fixes

* Launching command ([3d4667d](https://github.com/DSestu/sestudio/commit/3d4667da397abd78d08e3e9cc6bd49a23a390249))

## [0.6.1](https://github.com/DSestu/sestudio/compare/v0.6.0...v0.6.1) (2026-08-02)


### Code refactoring

* set serve as default command ([6ba60bf](https://github.com/DSestu/sestudio/commit/6ba60bf837b850f327679937492963465d45acff))

## [0.6.0](https://github.com/DSestu/sestudio/compare/v0.5.0...v0.6.0) (2026-08-02)


### New features

* Refactor app layout ([#16](https://github.com/DSestu/sestudio/issues/16)) ([b0cfceb](https://github.com/DSestu/sestudio/commit/b0cfceb0b84fbf1e78c0edb2ac53d27cc0dbb029))

## [0.5.0](https://github.com/DSestu/sestudio/compare/v0.4.1...v0.5.0) (2026-08-01)


### New features

* start both an HTTP and an HTTPS server by default ([81d12d7](https://github.com/DSestu/sestudio/commit/81d12d755b426fe935779e7feb9c61c0639bd1a5))

## [0.4.1](https://github.com/DSestu/sestudio/compare/v0.4.0...v0.4.1) (2026-08-01)


### Bug fixes

* bypass fstream's new JS anti-bot challenge in the scraper ([079e697](https://github.com/DSestu/sestudio/commit/079e6975fa6bc36bd9b2853fee431eea19575b0c))
* run a plain-HTTP server alongside HTTPS for cast media (DLNA/Chromecast) ([e338269](https://github.com/DSestu/sestudio/commit/e338269e21151c0b9fec297011b51ad4ea350a30))

## [0.4.0](https://github.com/DSestu/sestudio/compare/v0.3.0...v0.4.0) (2026-08-01)


### New features

* cast controls, provider probing, autoplay, back-button, and fixes ([cb2e838](https://github.com/DSestu/sestudio/commit/cb2e838c8b4cf93bff395e6d185e3343b29f95f8))
* Chromecast controls, session persistence, and media CORS ([9f4e7d3](https://github.com/DSestu/sestudio/commit/9f4e7d33f570fe450246258eaa62efb007f63aa4))
* fix uqload provider and add premium (fsvid.lol) provider ([0d2a581](https://github.com/DSestu/sestudio/commit/0d2a5811d1ef81d5a9b3abb38dcee7290e49a024))
* organise downloads into per-language subfolders (VF/VOSTFR/VO) ([3e0206d](https://github.com/DSestu/sestudio/commit/3e0206db669c187aeb6e20c72e08d5ff5dc9272d))
* **packaging:** bundle ffmpeg via imageio-ffmpeg (Phase 2) ([89f6d5c](https://github.com/DSestu/sestudio/commit/89f6d5ced88e447cccabfb19cbf18d7da79317ef))
* **packaging:** HTTPS by default + release plumbing (Phase 4) ([2b7a38e](https://github.com/DSestu/sestudio/commit/2b7a38eeac9dc5a2cadd5640aec502ba43d5731b))
* **packaging:** make the installed package self-contained (Phase 1) ([244d102](https://github.com/DSestu/sestudio/commit/244d1025258e6764c163f1bf0094d7eb88e8dbe9))
* **packaging:** self-contained HTTPS for casting (Phase 3) ([79cedd3](https://github.com/DSestu/sestudio/commit/79cedd3a259a7fcb42104064011b5f832f4f9679))
* show video providers and test sources in player and cast ([798bd49](https://github.com/DSestu/sestudio/commit/798bd491f40df353939513f039b58c12a6b232b1))


### Bug fixes

* keep the Casting pill above all other overlays ([3c895d0](https://github.com/DSestu/sestudio/commit/3c895d041a826ba013577333e75b8d5b94cbe6e6))
* unblock CI — bump uv, scope pre-commit, format + lint ([ba8eaae](https://github.com/DSestu/sestudio/commit/ba8eaaed052b6e985920b14a30198584415fa83e))


### Code refactoring

* rename package fstream-dl → sestudio ([f7ef7c7](https://github.com/DSestu/sestudio/commit/f7ef7c740a17e0b3b34cdc78c915dec444b443fb))


### CI configuration

* publish to PyPI via OIDC trusted publishing ([6ef3d3c](https://github.com/DSestu/sestudio/commit/6ef3d3c4642b72577a2659bacffcb78cacf8eebf))

## [0.3.0](https://github.com/DSestu/fstream-downloader/compare/v0.2.1...v0.3.0) (2026-07-30)


### New features

* in-browser player and cast-to-device (DLNA + Chromecast) ([6682c4d](https://github.com/DSestu/fstream-downloader/commit/6682c4d1e9c391368e0dd7dce6472796b536f9dd))

## [0.2.1](https://github.com/DSestu/fstream-downloader/compare/v0.2.0...v0.2.1) (2026-07-30)


### Bug fixes

* decode obfuscated Vidzy m3u8 source ([a704528](https://github.com/DSestu/fstream-downloader/commit/a704528745c641e55f28b4a7a564875a4eead850))

## [0.2.0](https://github.com/DSestu/fstream-downloader/compare/v0.1.1...v0.2.0) (2026-07-30)


### New features

* integrate DaisyUI for improved UI components and theming ([b9ee4fb](https://github.com/DSestu/fstream-downloader/commit/b9ee4fb5fc847ab2626aeb1934073a17abc8e1f1))
* update environment configuration and enhance frontend components ([ec43ad5](https://github.com/DSestu/fstream-downloader/commit/ec43ad573cb0f5f0ae3354cfe4ff7149e4232556))


### Bug fixes

* disable TLS verification for scraper HTTP clients ([d35700f](https://github.com/DSestu/fstream-downloader/commit/d35700f321f32d3b2268a4a93ef30c43e73c9033))

## [0.1.1](https://github.com/DSestu/fstream-downloader/compare/0.1.0...v0.1.1) (2026-05-18)


### Miscellaneous Chores

* update bootstrap SHA in release configuration ([b752634](https://github.com/DSestu/fstream-downloader/commit/b752634d30da119fcf7fb17e89ecb420c85e8701))
