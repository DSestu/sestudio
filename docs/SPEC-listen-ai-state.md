# Spec delta: the AI state on the listening page

Status: implemented (design B, "On the dock", picked 2026-12-27 over A,
"In the words", and C, "Over the words"). The mockup is
`.impeccable/mocks/listen-ai/index.html`.

Changes §5 (the dock, the large text, the states) and §6 (the panel) of
[SPEC-media-listen.md](SPEC-media-listen.md). What isn't named here stays as it says.

## Objective

The dub's state was one line inside a closed panel. The page showed French, and its
button said "French AI", while the original played. Now:

1. I pick French and see when it will start.
2. I always know whether I hear the AI or the original.
3. When French falls behind or stops, I see why, and can fix it in one tap.
4. In a dim room I get all this without opening a panel.

## The dock

While a dub or a balance is asked, the dock holds two things above its buttons: the
Playback panel's headline, and its pills for the next 30 seconds. They are always open,
at one height, so no state moves the buttons.

| State | Headline | Under it | Button |
|---|---|---|---|
| On its way | French voices start soon / The AI voices are loading | Original voices until then. | |
| A time is known | French voices start in 8 s | Original voices until then. | |
| Playing | French voices | Made 95 s ahead. / Made up to 14:20. / Ready to the end. | |
| Fell behind | French voices fell behind | Original voices until they catch up. | *Use 1×*, only above 1×, and not on a TV |
| Stopped | French voices stopped | You hear the original. | *Try again* |
| Being installed, or could not be | As in the Playback panel | | *Try again* where it failed |

- The countdown runs with the sound, at its speed, and stands still on pause.
- A pill is a line: grey for the original, outlined once made, filled once in the browser.
- Screen readers are told of each change of state, not of the seconds.
- With nothing asked of AI but the words, the dock is as it was.
- What stopped is said here, not on a message over the words too.

**The Voices button** says what is heard, and under it why: "French / by AI",
"French / in 8 s", "Original / French late", "Original / AI stopped". A speed other than
1× is on it too, on a phone only while the voices are heard. It takes AI's violet only while AI is heard.

## The words

The large text of each line is what is, or will be, heard: the original until French
starts, and again from where French fell behind. The other language is beside it, as before.
A line already heard stays as it was heard. A tap on the smaller text plays that line in the
other language, whichever that is.

So the server also says which lines it sent without the dub, for a sound file as for a video.

## The panel

Built as the Playback panel's *Sound* face: the headline, the original beside *Dubbed by AI*,
*Written by AI* over what is read, the balance, the speed. Below, once a dub or a balance is asked:
the AI voices' speed against the one listened at, and how much is made.

## Also fixed on the page

- **Prepare** is a button at the top of the page, not an entry under "…". Its sheet asks *This file* or
  *The whole folder* when there are several files. In a folder on a phone, *Prepare 6 files* is above
  the list.
- **Keys:** left and right move by 5 s, as on the seek bar; `<` and `>` change the speed, except on a
  TV. The line buttons' tooltips show their key, and *Speed* shows its two on a computer.
- **Lines:** each line and each translation answers a tap over 44 px on a phone. A translation sits 6 px lower for it.
- **Tab** stays on the page and, on a computer, the rail. The bars the page covers cannot be reached.
  *Search* on the rail opens the search page, as its field is covered here.
