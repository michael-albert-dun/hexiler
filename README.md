# Hexiler

Hexiler is a hex-grid numeric tiling prototype in the Digitiler family. It uses
the radius-2 hex board and tiling data from TileHexicon, but replaces words with
Digitiler-style numeric rules.

## Run Locally

From this directory:

```sh
python3 -m http.server 4174 --bind 127.0.0.1
```

Then open:

```text
http://127.0.0.1:4174/
```

The app is plain HTML, CSS, and JavaScript. There is no build step.

## Current Shape

- The board is the TileHexicon radius-2 hex board.
- Puzzles use four pieces, each of size four or five.
- The checked-in tiling files are copied from TileHexicon:
  - four tetrahexes with three holes
  - three tetrahexes plus one penthex with two holes
  - two tetrahexes plus two penthexes with one hole
  - one tetrahex plus three penthexes with no holes
- Generation rejects puzzles with more than two valid solutions when it finds
  one quickly enough. This threshold is provisional and needs experiments.

## Rules

The first rule set is adapted from Digitiler:

- `Making progress`: values are nondecreasing along a Hamilton path.
- `Final total`: values along a Hamilton path have the final value equal to the
  sum of the previous values.
- `Some total`: one value is the sum of all the other values.
- `Middling middle`: along a Hamilton path, the middle values lie strictly
  between the endpoint values.
- `That's just mean`: a piece contains its exact arithmetic mean.

For directional rules (`Making progress`, `Final total`, and `Middling middle`),
the piece shape must have at least one Hamilton path. The rule is satisfied if
some Hamilton path through the selected cells makes the digit sequence valid.
Target cells for directional rules are path endpoints: the final value for
`Final total`, and both endpoints for `Middling middle`.

Four-hex pieces are accepted with Enter. Five-hex pieces are accepted
automatically when the fifth hex is selected.

## URL Encoding

Puzzle URLs currently use compact query parameters:

- `m`: tiling mode index
- `r`: rule key
- `b`: board values, including `.` for holes
- `s`: obfuscated solution tiling

The solution encoding is deliberately lightweight obfuscation, not security. It
keeps shared URLs from spoiling the tiling at a glance.
