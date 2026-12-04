# Guide patterns: decisions

How the kind guides change is in `CONTRIBUTING.md` § Kind guides. Each change to a kind or to the
general guide's way of choosing what to draw is recorded here, newest first, with the reason. So is
a proposal turned down.

## 2026-12-04 · The frame's width is fixed; the height grows

The owner observed that diagram-design grows a drawing's height when the content is too much, not its
width: its platform drawing is 1280×852 and its lane drawing 1280×1032, both on the 1280-wide `doc-wide`
preset. Its output spec gives the reason: a page scrolls down, and a drawing wider than the column scrolls
sideways or shrinks. FastDraw's frame treated both directions alike, and one state-flow run grew sideways
to 1896pt to fit its lookup tables.

Changed: `guide/guide.md` § The frame keeps the width and lets the height grow up to about square, with
what does not fit across placed underneath; past that, lower the detail level or split. Slides keep both.
Step 8 flags a drawing wider than its frame or taller than it is wide.

## 2026-12-03 · State changes across projects; a lookup table beside the diagram

A test modelled on an owner's project: four projects writing one database through stored procedures, a
request moving through twelve numbered states. diagram-design made up a grid of states against projects in
one run and added a "who sets each StatusId" table in the other; all three FastDraw runs drew lanes. Both
were allowed but nothing prompted them.

Added to "What it does, then how it looks": many places moving one thing through numbered states (lanes,
or a grid of states against who moves them), and readers who will look something up (a small table beside
the diagram). The table rule now says to draw both when the diagram shows order and readers also look up.

## 2026-12-03 · Fixes from the code review

- `fastdraw render` prints the size in points with its margins, not at 2x: step 8 no longer says to halve it.
- The looks' guidance ("primary: at most two") is followed except where a guide says the accent runs along
  the whole path the diagram is about.
- Margin notes use the look's `note` style: the built-in look ships no italic, so `font=serif italic=1`
  came out upright.
- Step 8 changes only what the agent drew; a diagram the person has, or a Mermaid import, keeps every part.
  A store goes inside its part only in a picture of parts.
- A small diagram need not fill a frame; a kind's fixed shape (a single row, a timeline) keeps its shape.
- An arrow budget again: about a third more arrows than boxes at most.
- Architecture: lines from a wide bar or bus each get their own point (plain connectors spread evenly and
  bend); a nested store is written after its part, 136pt tall, same `group=`; a boundary-crossing step of
  the highlighted path stays primary; a fourth group goes in its own band, not a swimlane.
- The skill and the AGENTS snippet are pointers again: they reach users from `main` but run against the
  guide npm serves, so they no longer name guide sections, levels or frame sizes a released guide may lack.

## 2026-12-03 · Consolidation after the rewrites

A review of the guide after the changes below found rules that now disagreed, and settled each:

- "One focus: the accent on one or two things" against the architecture guide's accent on every step of
  the path: the accent goes on the one thing the diagram is about, one or two boxes or the one path.
- "Nine boxes or fewer" against the Balanced level of about twelve: stay within the detail level.
- The frame's "main path across it the long way" against top-to-bottom bands, the layout that read best:
  dropped; the groups divide the frame.
- "No vague boxes such as Services" against cut step 3's `Core services`: the merged box names its members.
- `CONTRIBUTING.md` sent a harmful rule to a guide's anti-patterns section: it becomes a bullet under the
  `## Traps` heading five guides already use.

## 2026-12-03 · A frame before the first box

The owner noticed diagram-design's drawing fit the screen and FastDraw's did not. diagram-design names a
size preset in its plan and lays out inside it; when the content does not fit it drops a detail level
rather than growing the canvas. FastDraw's guide had no frame, so a drawing grew until the last box fit:
six runs of the same 16-part prompt came out between 1040 and 2008pt wide, from portrait to 2.1:1.

Changed: `guide/guide.md` § The frame (a docs page is landscape 16:10, about 1600×1000pt at Full detail;
slides 16:9; print A4 landscape), step 5 plans inside it, step 8 counts a drawing larger than its frame
or of another shape as a defect, and the agree step names it. With it, three runs came out 1544–1600pt
wide at 1.57–1.72, and the empty corners mostly went.

Also turned down: installing diagram-design's skill beside FastDraw's. Three runs with both skills were no
better than three without (one good, one middling, one poor each), and the agent never opened
diagram-design's references.

## 2026-12-03 · Architecture: principles in place of the spine recipe

The kind guides were written on 2026-11-12 by redrawing diagram-design's example pictures side by side
(`tools/refrender.mjs`, `compare/kinds/`), so each guide described how to redraw one small example rather
than the reasons behind it. `architecture.md` said "lay the main path out left to right on one row… the
spine", and an agent drawing a 16-part platform followed it into a crowded row. diagram-design's own
architecture reference states the principle instead: group by tier or trust boundary, at most three
groups, one flow direction held throughout.

Changed: `guide/architecture.md` groups by tier or trust boundary, holds one direction, places parts
beside what they talk to, allows a wide bar for a part connecting many, puts a single-user store inside
its part, numbers every step of the path the diagram is about, and keeps the single-row spine as the
pattern for one request through a few parts. On the same 16-part prompt the agent then drew boundary
bands top to bottom, a wide gateway bar, numbered steps and role sublabels without any example.

## 2026-12-03 · Meaning first; kinds are patterns, not rules

The general guide, the Claude skill and the AGENTS snippet made every diagram one kind, and that kind's
guide won over everything. Agents drew a kind for its own sake. Compared against the diagram-design
skill on a 16-part platform, the owner picked diagram-design's drawing. What produced it was a way of
working, not looser rules: name what the system does before choosing a layout, pick a detail level and
cut in a fixed order, and after rendering name a defect and fix it by restructuring.

Changed: `guide/guide.md` § Choosing what to draw (what it does, then how it looks; how much to show),
step 8 (defect review and the remove test), and the agree step (detail level and cuts). The kinds are
patterns: agents follow a guide as far as it helps and report a rule they left out.

Turned down: a list of approved two-kind combinations ("two kinds in one picture"). The owner: "don't
try to create the exact type of diagram just for the sake of it"; a list of combinations is the same
fixed menu one step wider.
