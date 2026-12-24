# Profile design options — Captain and Player

Three static mockups of the same two screens, using one made-up scenario (Arjun Mehra, captain of Noida Knights; Kabir Singh, fast bowler) so they can be compared like for like. These are pictures for choosing a direction, not app code.

| Option | Captain | Player |
|---|---|---|
| A — Premium Classic | `option-a-captain.png` | `option-a-player.png` |
| B — Modern Athletic | `option-b-captain.png` | `option-b-player.png` |
| C — Premium Player Card | `option-c-captain.png` | `option-c-player.png` |

Sources are in `src/` (`build.mjs` writes the HTML, `render.mjs` turns it into PNGs, `icons.png` shows the icon set).

## A — Premium Classic

Follows the owner's reference closely: a landscape cover photo, a round avatar overlapping its lower-left edge, the bronze "CAPTAIN / PLAYER" label with a rule, the name in large serif, then one row (team or role), one card (next match or availability) and the bronze button. It reads top to bottom in the order a visitor asks questions: who, where, which team or role, when, then act. The one addition to the reference is the player's rating on the right of the role row, labelled "Self-assessed".

Weak points: without a real portrait the initials disc is plainer than the photo in the reference, and the cover is a match scene with other people in it because the repo has no calm empty-ground photo.

## B — Modern Athletic

A tall full-bleed action photo with the name in bold sans-serif over a dark fade, then a three-box facts strip (Role / Rating / Available for a player; Players / Format / Next match for a captain) that answers the key questions before any scrolling. Squad progress is a slim bar with "1 spot left" called out, and "Need 1 fast bowler" sits in a tinted banner inside the match card. It is the most energetic and the quickest to scan.

Weak points: it moves furthest from the current serif look of the app; the hero depends entirely on having a good photo (a poor or missing one leaves a large dark block); some facts appear twice (date in the strip and in the card; status in the pill and the strip); white text over photos needs the dark fade to stay readable on every image.

## C — Premium Player Card

The hero is an original portrait card: fine bronze double border, an arched photo window, a large avatar, the name in serif small capitals, role and style lines, a rating medallion (player) or team crest (captain), and "ONESHORT" micro-lettering. Below it sits one card and the button. It is the most distinctive and the most shareable — the card is already the picture you would send on WhatsApp.

Weak points: the card uses more than half the screen before the practical match details start, so it is slower for the "can I invite this person" decision; initials look weakest here because the avatar is largest; small capitals and tiny letter-spaced text are the hardest to read; it has the most custom pieces to build.

## Scores (1 = weak, 5 = strong)

| | A | B | C |
|---|:-:|:-:|:-:|
| Brand consistency | 5 | 3 | 4 |
| Visual quality | 4 | 4 | 4 |
| Readability | 5 | 4 | 3 |
| Ease of use | 5 | 4 | 4 |
| Information hierarchy | 4 | 5 | 3 |
| Matchmaking conversion | 4 | 5 | 3 |
| Accessibility | 5 | 3 | 3 |
| Mobile responsiveness | 5 | 4 | 3 |
| Implementation complexity (5 = simplest) | 5 | 4 | 3 |
| Performance | 5 | 4 | 4 |
| **Total (of 50)** | **47** | **40** | **34** |

These scores are a designer's judgement from the mockups, not test results.

## Recommendation

Build **Option A** as the profile screen. It matches the owner's reference and the existing bronze-and-ivory serif style, is the easiest to read and to build, and still works when a user has no photo.

Worth borrowing from the others:

- **From B:** the "1 spot left" call-out next to the squad bar, and the tinted "Need 1 fast bowler" banner — both make the open place more obvious than A's plain line. The three-box facts strip is a good fit for search-result cards and lists, where a captain compares several players quickly.
- **From C:** use the card as the **share image** ("Share player card"), not as the profile itself. The rating medallion on the avatar is also a neat, compact way to show the rating in lists.

## Honest limitations of these mockups

- **No portraits.** There are no licensed photos of people to use as profile pictures, so every avatar is an initials disc. Real photos will change how all three look, most of all A and C.
- **Cover photos.** Only the five photos already in the repo were used. None is an empty ground, so A's cover shows a match in progress with identifiable players and a visible bat brand; B's player hero is a bowler seen from behind. In the real app the cover should be the player's or team's own photo with a plain default.
- **One phone size.** Everything is drawn at 390 × 844. Small phones (360 px wide), long names, long ground names and large-text settings have not been checked.
- **Rating.** 7.4 / 10 is always labelled "Self-assessed"; nothing here suggests it is verified.
- **Status bar and home bar** are drawn for realism and are not part of the design.
