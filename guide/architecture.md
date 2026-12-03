# Architecture diagrams

Shows the parts of one system and how a request or data moves between them.

## Composition

- Group the parts by what the reader needs to know about them: the tier (clients, services, data) or the trust boundary (the public internet, what you run, third parties). Draw each group as a zone behind its boxes, with 12pt of padding and extra room at the top for its name; write the zone statement before the boxes. At most three groups side by side in one band; a fourth goes in a band of its own above or below.
- Pick one direction for the main flow, left to right or top to bottom, and hold it everywhere. When the groups are tiers or boundaries, top to bottom often reads best: what calls in at the top, your system in the middle, what it calls out to at the bottom.
- Put each part next to what it talks to most, so lines are short and straight: an outside service directly below or beside the part that calls it, a job beside the stores it reads.
- A part that connects to many others (a gateway in front of several services, a bus between them) can be a wide bar across all of them, with a straight line to each. Give each line its own point on the bar, above or below the centre of the box it meets (`gw.bottom@232 -> cart`); a plain `gw -> cart` spreads the lines evenly along the bar and bends them.
- A store that only one part uses can sit inside that part as a smaller box along its bottom, instead of a separate box with a line to it. Make the outer box 136pt tall and put the inner box (about 32pt high) 8pt from its bottom, so the centred name and `sub=` stay clear above it. Write the inner box after its part, or the part is drawn over it, and give both the same `group=` so they move together in the editor.
- For one request through a few parts, a single row works well: the main path left to right on one row, vertically centred; what branches off (stores, side services) in a column beside the box that uses it, one above the row and one below, so the two arrows fan out symmetrically. Leave 52pt between the boxes on the row so a short label fits above each arrow.
- Box widths may differ a little by importance (128 for a minor actor, 144 normal, 160 for the focal box). Heights stay equal along a row.

## Arrows

- The path the diagram is about uses the look's primary arrow, on every step of it when the reader follows it end to end; otherwise once, on the step that matters most. Nothing else uses it.
- A request that crosses a network boundary uses the link arrow, if the look has one; a step of the highlighted path keeps the primary arrow where it crosses one.
- A response or async flow uses the dashed return arrow (on the highlighted path: `style=primary dash=4,3`). When a request and its response connect the same two boxes, write both; they are spread apart automatically. Put the response label under its line with `lside=below`.
- Parts that talk through a bus or queue each have their own line to the bus, at its own point (`kafka.bottom@560 -> pay.top`), labelled with the event; never a line between the parts themselves.
- An arrow into a box above or below its source enters through the top or bottom (`a -> b` does this by default when the boxes don't line up).
- If a label lands on a zone border or too close to an elbow, place it with `lpos=x,y` on the clear part of the line.

## Text

- Main text is the name of the thing. `sub=` says what it does ("creates orders") or its technology ("Postgres"), whichever the reader needs more. `tag=` is a short type marker.
- To number the steps of the path the diagram is about, put a small number in the top-right corner of each box on it (`text "3" at x,y anchor=middle color=accent size=13 weight=600`, 16pt in from the right edge and 22pt below the top; below a store's lid on a store), in the box's `group=`, or `ghost="01"` on two or three boxes for a short path.

## Legend

One `legend at 40,Y` statement, 24pt below the lowest element, with an entry for each box style and arrow style you used.
