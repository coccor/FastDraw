# FastDraw guide

FastDraw draws diagrams from a small text file (`.fdraw`). You place every element yourself, at exact coordinates or a set distance under what is written above it. A separate look file (`.look`) decides how each named style is drawn. A person may later edit the same file in a visual editor, so keep it tidy.

## How to work

This guide is the language: how to write a `.fdraw` file, check it and render it. What to draw, how to lay it out, how big to make it and how to review it are in FastDraw's skill, which is diagram-design by Cathryn Lavery with FastDraw as its output. If it is not installed, do not install it yourself: tell the person, who can add it in Claude Code with `/plugin install fastdraw --marketplace coccor/fastdraw`, for other agents with `npx skills add coccor/fastdraw` (in this repository; add `-g` for every repository), or committed to the repo with `npx fastdraw@latest setup claude` (`setup agents` only adds a section to `AGENTS.md` that points to it). Meanwhile read its `SKILL.md` and the references it points to at https://github.com/coccor/FastDraw/tree/main/plugins/fastdraw/skills/fastdraw and follow them.

1. To create or change a look (how styles are drawn), run `fastdraw guide look` instead of the steps below.
2. Run `fastdraw sizes <look file>` to see the styles you can use, their default sizes, and the look's own guidance. A diagram with no `look` line uses the built-in look, diagram-design's: run `fastdraw sizes` with no file to see it.
3. Write the file. A new diagram goes in `docs/diagrams/` (create the folder) unless the person names another place or the repo already keeps its `.fdraw` files somewhere. Never put it at the top of the repo.
4. Run `fastdraw check <file>`. Fix every error and warning. Read the hints and fix the ones that are real.
5. Run `fastdraw render <file>` and **look at the PNG**. Fix what looks wrong. Repeat from 4 until it is clean and looks good.
6. When the diagram is done, tell the person where the file is and **ask what they want to do next**, with these three choices (use your tool for asking a question if you have one). Always ask; do not stop without it.
   - **Open in the editor**: run `fastdraw open <file>` in the background. It opens the editor at the diagram, with its look, and saves their edits into the same file. Read its output and give the person the link it prints, in case no browser window appeared. Read the file again before you change it after that. The first time, `fastdraw open` may stop and print a question instead: which editor to use, the one at fastdraw.dev (hosted) or a smaller local one. Then ask the person with your tool for asking a question, hosted first as the recommended option, each with what the output says about it, and run it again with `--editor hosted` or `--editor local`; the answer is remembered.
   - **Preview as PNG**: open the PNG from `fastdraw render` in their image viewer (`xdg-open <file.png>` on Linux, `wslview` or `explorer.exe` under WSL, `open` on macOS, `start ""` on Windows).
   - **Nothing**: stop there.

   Do not open anything before they choose.

When the person asks for a written explanation of how something works (a code base or a part of it, a feature they plan to build, a flow across several parts) rather than one picture, write it as one page: a title, then one section per question on its own sheet, each with paragraphs and a small diagram, and tables or lists at the end, all in one `.fdraw` file, as the skill's "Explaining how something works" says. Every y after the first line follows what is above it ("Placing from what is above"), so a paragraph can grow without moving anything by hand. The page goes through steps 4 and 5 like any diagram. A request to draw something stays one diagram.

When you change an existing diagram: do not move, resize or restyle anything that is already there unless asked. Place only what you add, in free space.

When the diagram already exists as Mermaid (a `.mmd` file, or a ` ```mermaid ` block in a Markdown file) and the person wants it in FastDraw, start from `fastdraw import <file> --dir docs/diagrams` instead of redrawing it. It reads flowcharts, sequence, ER, state and class diagrams. The result has the look's styles and nothing overlapping, but its layout is worked out by rule, so treat it as a first draft: go on from step 4 (check, render, look at the PNG) and improve the composition. Mermaid's colours (`classDef`, `style`) are not carried over; give the one or two boxes that matter the accent style yourself.

## The file

Every position and size is in points (pt): `at 40,40` is 40pt in from the left and the top, and the editor shows one point as 1.67 screen pixels at 100%. One statement per line. An indented line continues the statement above it. `//` starts a comment; so does a line starting with `# `.

```
look "./team.look"          // path relative to this file; leave the line out to use the built-in look
                            // or a look that ships with FastDraw: look classic | shade | sketch | whiteboard
                            //   (each has a dark version, drawn in the dark theme and by render --dark; name the light one)
                            // or one on GitHub, by its address: look "https://raw.githubusercontent.com/coccor/fastdraw-looks/main/engraved.look"
                            //   (coccor/fastdraw-looks also has headline, keys, listing, offset and transit; azure, aws, gcp and kubernetes:
                            //   a cloud's colours, its own icons and its groups such as vpc and resource-group; and print, blueprint,
                            //   high-contrast and terminal)
                            // for a dark theme, keep the line and run  fastdraw render x.fdraw --dark  to get x-dark.png too
canvas paper=#ffffff dots=none dotgap=24   // optional: changes the look's background for this diagram only
                            // the page pattern can be dots=, grid=, lines= (ruled), cross= (small + marks), iso= (isometric dots),
                            //   bars= (stripes), diag= (45-degree lines), graph= (graph paper) or hex= (hexagons), each a colour such
                            //   as ink/0.08, with a gap key: dotgap= gridgap= linegap= crossgap= isogap= bargap= diaggap= graphgap= hexgap=

// shape:   id: style "text" at x,y WxH key=value ...
api: node "Orders API" sub="REST · :8080" tag="API" at 200,120
db:  store "Orders DB" at 440,120 160x64

// connector:   [id:] from -> to "label" key=value ...
api -> db "writes"

// free text:   [id:] text "words" at x,y style=name key=value ...
text "Legend" at 40,420 style=eyebrow
```

### Shapes

`id: style "text" at x,y WxH props`

- `id` is a short unique name followed by a colon. Give every box an id. Small decorative things (legend swatches) may omit it.
- `style` is a shape style from the look, or one of the plain built-ins `rect`, `ellipse`, `diamond`.
- `at x,y` is the **top-left corner**. No space after the comma.
- `WxH` is the size. Leave it out to get the style's default size.
- `"text"` is the main label and may be left out. Use `\n` for a line break. On a zone it is drawn as a small caption at the top.
- Use multiples of 4 for positions and sizes.

Text properties a shape understands (if the look's style supports them):

| Property | Meaning |
|---|---|
| `sub="..."` | a second, smaller line under the main text (`\n` for more lines) |
| `tag="API"` | a 3–4 letter marker in the top-left corner |
| `tag.tr="v2"` | another marker, top right; `tag.bl=` and `tag.br=` for the bottom corners |
| `tag.fill=accent tag.color=paper` | fills the markers, for a coloured type chip, with `tag.color=` for text that reads on the fill and `tag.border=` for the outline. One corner can have its own: `tag.tr.fill=`, `tag.tr.border=`, `tag.tr.color=` |
| `kicker="ValidationJob · every 5 min"` | a small caps line at the top left; the main text centres under it |
| `value="p95 2d"` | a figure or note at the right end of the main text's first line |
| `ghost="01"` | a large faint number in the bottom-right corner |
| `title.align=left` | text against the left edge instead of centred (`right` too). On a zone, the caption moves to that corner |

### A box that opens another diagram

`opens="./checkout.fdraw"` on a shape links it to a more detailed diagram, in its own file. The shape is drawn with two cards behind it. In the editor at fastdraw.dev a click on the cards goes to that diagram; on a docs page (`<fastdraw-diagram>`) a click anywhere on the box does; a path in the corner leads back.

```
checkout: node "Checkout" at 200,120 opens="./checkout.fdraw"
```

- The path is relative to this file and ends in `.fdraw`. Web addresses do not work. `check` reports a file that is not there.
- Leave 14pt clear below the shape for the cards.
- Split a system that needs more than one picture this way: an overview whose boxes are the parts, and one file per part, beside it. Each file is a complete diagram with its own title. A part can have parts of its own.
- It works on every closed shape, a zone, a table and an icon; not on a line, a text, a chart or a legend.

### Polygons and arcs

Two built-in shapes draw anything a box, ellipse or diamond cannot.

`polygon` takes exact corners, measured from its `at` position (so the top-left of the outline is `0,0`):

```
top:   polygon "Vision"   at 140,40  points=60,0;120,80;0,80          // a triangle
mid:   polygon "Strategy" at 100,128 points=40,0;160,0;200,80;0,80    // a trapezoid
trend: polygon at 60,330 points=0,40;80,10;160,30;240,0 open=1 stroke=accent sw=2
```

- `open=1` leaves the outline unclosed and unfilled: a line through the points, for a trend or a series.
- `smooth=1` rounds the outline into a curve that passes through every point.
- Give `WxH` only to stretch the outline to another size.
- `freehand` is what the editor's Draw tool writes when a person sketches with the pointer: `freehand at x,y points=...`, a smooth open line with round ends, 2pt wide, that lines and labels may cross. Leave such lines as they are when editing a file; do not write them yourself, a diagram written as text is made of boxes, lines and polygons.

`arc` is a slice of the circle (or ellipse) that fills its box. Angles are degrees, clockwise from the top:

```
won:  arc "42%" at 400,40 200x200 from=0   to=151 fill=accent
lost: arc "58%" at 400,40 200x200 from=151 to=360 fill=ink/0.1
ring: arc at 660,40 200x200 from=0 to=250 inner=0.7 fill=link stroke=none
```

- Slices of one circle all use the same `at` and `WxH`.
- `inner=0.7` cuts out the middle, leaving a ring segment (0.7 = the hole is 70% of the radius).
- `open=1` draws only the curved edge.
- Text sits in the middle of the slice.

Shapes that are meant to overlap (circles of a Venn diagram, faces of a 3D box) need `overlap=ok`, or `check` reports them. `overlap=ok` also works on text (a faint watermark behind labels).

A filled shape first paints a patch of paper colour under itself, so that lines behind it do not show through a tint. For see-through shapes that should blend where they overlap, add `mask=0`.

Text in a polygon is centred on the outline's area, so it sits in the wide part of a triangle.

### Charts

`chart` draws axes, tick labels and grid lines, and plots your numbers, so you never work out bar heights by hand. Its box (`at x,y WxH`) is the plot area. Tick labels are drawn outside it: leave about 56pt free on the left, 28pt below (44pt with `xtitle=`) and 40pt above.

```
rev: chart "Revenue by quarter" at 80,80 360x200 x="Q1,Q2,Q3,Q4" prefix="$" unit="k" labels=1
  | bars "2025" 42 61 75 93
  | line "Plan" 50 60 70 80 stroke=link dots=1
```

Each row is one series: `| kind "name" numbers... props`.

| Kind | Draws |
|---|---|
| `bars` | one bar per category. Several `bars` series stand side by side; `stack=1` on the chart stacks them. A pair `lo,hi` is a floating bar (a bridge step, a range) |
| `line` | a line through the values; `dots=1` marks each point, `dash=4,4` dashes it |
| `area` | a line with the space under it tinted. With categories, `stack=1` on an area row stacks it on the stacked areas before it (a gap counts as 0 there, with no value or dot), and `baseline=center` on the chart sets each category's stack about the middle, a streamgraph (with `yaxis=0 zero=0`, as its numbers no longer read from zero). `stack=1` on the chart stacks bars only |
| `dots` | points only. With a numeric x axis each point is `x,y` or `x,y,radius`; with categories a pair is `value,radius` (a bubble). `r=5` sets one radius for all, `opacity=0.6` thins them |

- `_` in place of a number leaves a gap.
- One bar or dot can take its own colour by its position from 1: `| bars "Sales" 72 88 110 fill=soft fill.3=accent`. `fill=` together with `stroke=` gives bars and dots an outline.
- A floating bar that does not start at zero is labelled as a change, with a plus sign on a rise.
- Colour a series with `fill=` or `stroke=` on its row. Without it the series take the accent first, then the link colour, then greys. Keep the accent for the series the chart is about.

Chart properties:

| Property | Meaning |
|---|---|
| `x="Q1,Q2,Q3"` | category names along the bottom |
| `x=0..100` | a numeric x axis instead (`xstep=20`, `xunit="s"`); series then give `x,y` points |
| `y=0..100` | the y range; left out, it runs from 0 to a round number above the largest value |
| `step=25` | distance between y ticks (worked out when left out) |
| `prefix="$"`, `unit="k"` | written around every y value |
| `labels=1` | write each value above its bar or point |
| `xtitle=`, `ytitle=` | axis titles |
| `grid=0`, `grid=both`, `grid=x` | no grid lines; vertical ones too; vertical ones only |
| `stroke=none` | no axis lines |
| `zero=0` | no line at zero when the y range runs from negative to positive |
| `key=0` | hide the series key (drawn top-right when there are two or more named series) |
| `yaxis=0` | hide the y tick labels (when `labels=1` already says it) |
| `bar.width=0.64` | share of each category's width that bars fill |

Anything the chart does not draw (a note, a threshold label, an arrow to one bar) you add as ordinary text and connectors at exact coordinates. The plot maps values linearly: value `v` is at `y + H - (v - ymin) / (ymax - ymin) * H`, and category `i` (from 0) is centred at `x + W * (i + 0.5) / n`.

### Tables

A table is a box with a header and rows, for entities, classes, database tables and grids of values. Write the box as usual, then one indented line per row, each starting with `|`:

```
users: table "users" at 40,100
  | id    "id"         "uuid"        "PK"
  | email "email"      "text"        "UK"
  |       "created_at" "timestamptz"
  | ---
  |       "note"       "soft-deleted rows stay"
```

- A row is `| id "cell" "cell" ...`: one quoted text per column. The row id is optional; give one to every row an arrow ends on. It cannot be `top`, `bottom`, `left` or `right`.
- `| ---` draws a full dividing line (between the attributes and the operations of a class, say).
- `|= "Role" "Read" "Write"` is a heading row, drawn bold on a tint. Use it for the column headings of a grid.
- The size works itself out: columns are as wide as their longest cell and the height follows the rows (32pt header, 24pt per row with the built-in look). To make a table wider, give a width: `at 40,100 240x0`. Spare width goes to the first column.
- A row can have its own tint: `| late "Shipping" "3 days" fill=accent/0.1`. One cell can too, by column number from 1: `| "Analyst" "read" "none" fill.2=accent/0.15 color.3=muted`. That is how a matrix or heatmap shows levels.
- A row with a single cell, in a table with more columns, runs across the full width (an index name, a note).
- The header text may have two lines (`"«interface»\nPaymentMethod"`); `title.align=left` puts it at the left. `kicker="Entity"` writes a small caps line above the name instead, as an ER entity or a UML stereotype is headed (the header grows 12pt), and `tag.tr="TABLE"` puts a type marker at the right end of the header; a table draws no other corner tag.
- Cells and the header take styled words and chips like any text: `| id "id {badge: PK}" "uuid"` puts a key chip after the column name, and the column widens to fit it.
- `align=center grid=1` on the table centres every column after the first and draws column lines, for a matrix.
- Rows come last in the statement. Properties of the table itself go on the first line.

### Cards

Rows under an ordinary box (not a table, a chart, a legend or an icon) make a card: the kicker, main text and second line sit at the top left and the rows run down under them, 12pt in from each side. They are laid out in the box's rectangle, so give a card a box style such as `node`; on a style the look draws as a diamond or a drum, `check` warns. A row takes a text style, not a chip style: write a badge inside the row's text (`| "{badge: 9} Rejected"`). A card shows what a component does, step by step: the procedures a job calls and the status each one sets. Under a diagram, cards are its summary: the path to follow, numbered; who owns what; how to read the drawing.

```
vj: node at 668,236 244x132 kicker="ValidationJob · every 5 min"
  | style=small "picks up 1 · usp_Request_GetSubmitted"
  | ---
  | style=code "usp_Request_Reject"
  | rej "{badge: 9} Rejected {muted:· invalid, with reason}"
  | ---
  | style=code "usp_Request_Validate"
  | val "{badge: 2} Validated {muted:· ≤ 500 EUR}"
```

- A row is `| id "text" "value"`: the text at the left, an optional value at the right end in the muted colour. The id is optional; give one to a row a line leaves from or ends on (`vj.rej -> approver`).
- `style=code`, `style=small` or any text style of the look sets a row's type; without one a row is sans 10. A line of a row is 1.4 times its text size tall.
- A row longer than the card wraps at its spaces, and the value stays at the right of its first line. A `{…}` run never breaks. Only a word too long for a line of its own runs past the side; `check` reports it.
- `list=num` makes a row a numbered item and `list=dot` a bullet; wrapped lines start under the text, not under the number. Numbers count on through the card, across dividers and other rows; `n=5` sets one. `list.color=accent` colours the number or bullet (muted by default).
- `| ---` is a hairline between groups of rows, 6pt tall.
- Write the size as `Wxauto` (`at 40,600 300xauto`) and the card's height follows its rows, ending 8pt under the last. With a number, the box keeps the size you give it and `check` says how tall the rows need it to be.

A summary card, under the legend:

```
steps: node "Checkout, step by step" kicker="The path people get wrong" at 40,760 420xauto
  | list=num list.color=accent "The **Web app** sends checkout to the **API Gateway**, never straight to Cart."
  | list=num list.color=accent "**Order** saves it in its Postgres and publishes {muted:order placed} to Kafka."
  | ---
  | style=code "From here on: Kafka events, not calls"
  | list=num list.color=accent "**Payment** picks up the event and charges through **Stripe**."
```

An arrow can end on a row: `orders.user_id -- users.id`. It attaches to the left or right edge of the table, level with that row, on the side facing the other end; `users.id.left` forces a side.

### Icons

`icon=name` puts a small icon in any box: `db: store "Orders DB" icon=database at 440,120`. `fastdraw sizes` lists the icons the look has (server, database, user, cloud, queue, lock, mail, function, ai and about 120 more with friendly names, plus every other Phosphor icon under its own name, about 1,500 in all). `fastdraw icons email` searches them by name or meaning: it finds `mail`, and `k8s` finds `pod`.

- The icon sits just left of the text and the pair is centred. `icon.pos=top` puts it above the text instead; the box then needs about 28pt more height. On a zone, `icon.pos=corner` draws the icon as a tab in its top-left corner with the zone's name beside it, as cloud providers draw a group's icon (`icon.size=` sets the tab, 24 by default).
- With no text, the icon fills the box.
- An icon on its own, with no box, is the `icon` style: `api: icon "Orders API" at 60,220 40x40 icon=server` (24x24 unless you give `WxH`). The icon is the shape, so `fill=`, `stroke=` and `sw=` style the icon itself (`fill=accent/0.2 stroke=accent sw=2`), and its text is a caption centred underneath. Lines attach to the icon and go around other icons' captions.
- `icon.size=20` and `icon.color=link` change it; by default it takes the colour of the box's text.
- `icon.fill=accent/0.2` lays a tint under the icon's main part for a two-tone look (none by default), and `icon.width=2` sets its line thickness in points; a built-in icon comes in four weights (thin, light, regular, bold), and the nearest is used. Both take look colours, tints or hex (`icon.fill=#ffd400`), and both work in a look's `style` lines so every box of a style gets the same.
- `icon.style=solid` draws a built-in icon filled in one colour, and `icon.style=duotone` draws its outline over a light tint of the same drawing (`icon=database icon.style=duotone`). They take `icon.color=` (on an `icon` shape, `stroke=`); a duotone's tint is `icon.fill=` when set, else a light shade of the icon's colour. Outline, solid and duotone are the same drawing; every built-in icon has all three, a look's own icons only the outline. Keep one style across a diagram.
- A look can bring its own colour icons (a cloud vendor's set, product logos), best by their web address from a recommended source (`fastdraw guide look`, Icons). Use them the same way: `icon=virtual-machine`. They keep their own colours. A set in a folder next to the look is listed by `fastdraw sizes <look>` and searched by `fastdraw icons <look> word`; for a set on the web, `fastdraw icons <look> word` searches it too. When `fastdraw sizes` says the look hides the built-in icons, use the look's own.
- Use icons to say what kind of thing a box is (a database, a queue, a service, a person), on every plain box of a row or on none (cards and tables take none), and keep one icon for one kind throughout the diagram.

A shape's text is styled with `title.size=`, `title.color=`, `title.weight=`, `title.font=` (and `sub.` the same for the second line).

Any appearance property can be overridden on one element: `fill=`, `stroke=`, `sw=` (stroke width), `dash=4,3`, `radius=`. `opacity=0.5` draws the whole element (box, line or text, with its text and arrowheads) see-through, from `0` to `1`. `rotate=30` turns a shape clockwise about its middle, by any angle in degrees (negative turns it the other way); its text, icon and caption turn with it, and lines attach to its turned sides. Lines themselves do not turn. Colours are `#hex`, a colour name from the look, or either followed by `/opacity` (`ink/0.3`). A name follows the look into its dark version (the editor's dark theme, `render --dark`) and a `#hex` does not, so a white box is `fill=card`, not `fill=#ffffff`. Prefer the look's styles; override only with a reason. For `sw=`, leave the style's width unless a line or outline must read heavier or lighter than its kind; then `sw=1` (thin), `sw=1.6` (medium) or `sw=2.4` (bold) are the widths a person can pick again in the editor, and any other width shows there as the nearest of them.

### Connectors

`from -> to "label" props`

| Operator | Draws |
|---|---|
| `->` | arrow with a head at `to` |
| `<->` | heads at both ends |
| `--` | plain line, no head |

`style=name` picks a line style from the look. Without it, `->` uses `arrow` and `--` uses `line`.

`head=` and `tail=` put a marker of your choice on the `to` end and the `from` end. They work with any operator; with `--` they are the only markers drawn.

`hop=1` makes a line bump over the lines it crosses at right angles, in an 8pt half circle, so both stay traceable. Put it on the less important of two crossing lines (the reply, the async one), never on both.

| Marker | Looks like | Usual meaning |
|---|---|---|
| `arrow` | filled arrowhead | the default head |
| `open` | two strokes, not filled | a dependency, an asynchronous message |
| `stealth` | filled arrowhead swept back to a notch | a sharper default head |
| `double` | two filled arrowheads in a row | a fast or repeated flow |
| `half` | one stroke on the left side, a harpoon | an asynchronous message, one half of a two-way pair |
| `triangle` | hollow triangle | inherits from / implements (points at the parent) |
| `diamond`, `diamond-solid` | hollow or filled diamond | aggregation, composition (sits on the owner) |
| `dot`, `circle` | filled or hollow circle | a start point, a provided interface |
| `square`, `square-solid` | hollow or filled square | a port, a stub end |
| `bar` | a short bar across the end | blocks, inhibits, a hard stop |
| `cross` | an X on the end | rejected, cancelled, destroyed |
| `stop` | a ring the line runs into | a station on a route (`stop.color=` colours the ring) |
| `one`, `only-one` | one bar, two bars | exactly one |
| `many`, `one-many` | crow's foot, crow's foot and bar | many, one or more |
| `zero-one`, `zero-many` | circle and bar, circle and crow's foot | optional one, optional many |
| `none` | nothing | removes a head the operator would draw |

Example: `orders.user_id -- users.id tail=many head=only-one` reads "many orders, exactly one user". A `--` that ends on a table row uses the built-in `relation` style (right-angled, no head) rather than a slanted line.

An end can be:

| Form | Meaning |
|---|---|
| `api` | the shape; FastDraw picks the side that faces the other end |
| `api.right` | a side: `top`, `bottom`, `left`, `right` |
| `api.right@0.25` | a point along that side, as a fraction (0 = top or left end) |
| `api.right@172` | a point along that side at absolute coordinate 172 (y for left/right, x for top/bottom) |
| `400,300` | a free point; either number may be negative (`-40,-20`) |
| `+0,260` | a point relative to the other end: one of the numbers carries a `+` (`+40,-20`, `-40,+0`); only one end may be relative |
| `users.email` | a row of a table: the edge of the table level with that row. `users.email.left` picks the side |
| `life1@176` | a point on another line: where line `life1` has coordinate 176 (y on a vertical line, x on a horizontal one); a value ≤ 1 is a fraction along it |

Routing: arrows turn at right angles with rounded corners, and go around a box that is in the way without being told. Two ends that line up give a straight line. Otherwise the arrow leaves the first shape sideways and enters the second from above or below, or uses a mid-way step. When several arrows share a side, they are spread along it automatically. Lay boxes out so the important arrows are straight; a detour is a fallback, not a design. To steer a route yourself:

- name the sides: `a.bottom -> b.left`
- add waypoints: `via=300,200` or `via=300,200;300,360`
- draw it as a smooth curve: `route=curve`. It leaves and arrives square to the sides it is attached to. `bend=40` instead bows it 40pt to the left of its direction of travel (negative: to the right), which is how to draw the arcs of a cycle. `via=x,y;x,y` makes the curve pass through those points. Curves do not avoid boxes; you place them. `route=straight` gives one straight line
- a line that is meant to run behind boxes (a grid line, a guide) takes `layer=back`, and `check` stops reporting the boxes it crosses. `layer=front` draws a line on top of the shapes instead (an edge on a face)
- several lines may share one trunk, as in a tree: give them the same start point (`root.bottom@0.5 -> a.top`, `root.bottom@0.5 -> b.top`) or the same end point. Lines that overlap anywhere else are reported
- for a loop back to the same side (`x.right@190 -> x.right@220`), `loop=36` sets how far it sticks out

Labels are drawn in small caps on a paper-coloured patch, above a horizontal line or to the right of a vertical one, at the middle of the longest segment. Keep them to about 14 characters. To move one: `lside=below` (or `left` for vertical lines), or `lpos=x,y` (centre x, text baseline y; the default baseline is 10pt above a horizontal line, or 18pt below it with `lside=below`). `label.caps=0` keeps the label's own letter case, for paths and header names.

`label.start="1"` and `label.end="N"` write a short text beside each end of a line, for a cardinality or a port number: above an end that runs level, to the right of one that runs upright, 8pt along from the end. `label.ends.side=below` (or `left`) puts both on the other side. They take the label's type and colour (`label.size=`, `label.caps=0`, `label.color=`), and the line's name moves to the other side of the line when they would cover it; on a short line, check says when they still meet.

### Text

`text "words" at x,y style=name` — `at` is the left end of the text baseline. `anchor=middle` or `anchor=end` changes that. `width=240` makes the text a box: `at` is the left end of its first line, the words wrap to the width, and `align=center` or `align=right` lines them up in it. `rotate=-90` turns the text to read upwards about its `at` point (`rotate=90`: downwards), for a label along a vertical axis; any other angle in degrees turns it that far clockwise. Overrides: `size=`, `color=`, `weight=`, `font=sans|mono|serif`, `italic=1` (only where the font has an italic face; the bundled sans and mono do not, the serif does).

Part of any text can have another look: write it in braces with a colour (not `paper` or `card`, the page's and the boxes' own) or text style of the look and a colon, `"Rejected {muted:· invalid, with reason}"`. This works in boxes, `sub=`, `text`, card rows and values, table cells and headers, not in a zone's caption; a text box never breaks a line inside the braces, and capitals (`caps=`) keep them working. `muted` and `soft` also make the words regular weight, for the quiet half of a line; `{accent: word}` colours a word, `{bold: word}`, `{mono: word}` change its type (the Markdown marks below are shorter for bold and code). One space after the colon is dropped. A brace with any other name is drawn as written (`check` gives a hint), and a doubled brace before a style or colour name writes the shape itself: `"Config {{bold: true}"` draws `Config {bold: true}` (before any other name both braces are drawn).

Markdown marks work in the same places: `**bold**`, `*italic*`, `***bold italic***` and `` `code` `` (in the look's mono); a line's labels, kickers, tags, zone captions and legend entries draw them as written. A mark sits right against the words it wraps, so a star after a letter, before a space or between two punctuation marks stays a star (`src/*.ts`, `a * b`, `COUNT(*)`, and `**(beta)**,`: write `(**beta**),`); a closing mark pairs with the nearest opening one before it, and code in backticks comes first, so put code such as `*args` in backticks, and an underscore is always a letter (`user_id`). A mark ends at its line: a `\n` between two marks leaves both as written. Marks do not nest and do not reach across braces or code: a code span or other marked words between two `**` leave both as written, so close the bold before the code, and write bold code as `` {bold: `code`} ``. A backtick next to a star counts as punctuation, so leave a space: `` **Note:** `id` ``. Marks work inside braces (`{muted: an *optional* step}`). A text box may break a line inside a mark. Outside backticks, a backslash before a star or backtick draws it as written and is itself dropped; inside backticks everything is drawn as written, backslashes too. Inside the quotes the backslash is written twice: `"\\*not italic\\*"`. To draw a backslash before a star, write two of them: `"C:\\logs\\\\*.log"`. The bundled serif has an italic face; the bundled sans and mono do not, so a browser slants `*words*` in them and the PNG draws them upright. `check` gives a hint when a `**` is never closed on its line or touches code, and when a line's label, a kicker or a tag has marks.

A chip is a small box that sizes itself to its text, for a status number or a count: `{badge: 9}` inline, or `text "9" at 40,96 style=badge` on its own. `badge-solid` is the filled one, for an end state. The words after a chip start 6pt after it.

Spaces inside the quotes are drawn as written, here and in every other text (labels, `sub=`, table cells): leading spaces indent, and a run of spaces stays a run. So indented code or lined-up columns can be one text per line at the same x, with `font=mono` for the columns to line up: `text "  orders:" at 40,58 font=mono`.

### Placing from what is above

A y can follow what is written above it in the file instead of being a number, so a page of text and pictures keeps its spacing when a paragraph grows. `at 80,below+24` puts the element 24pt under everything written above it (the lowest bottom so far), `at 80,intro.bottom+24` 24pt under the element `intro`, and `at 300,intro.top` level with its top. The number may be left out or be negative (`below-8`). Only elements written earlier in the file count; a line is not an element, and neither is a legend, which is sized after everything else, so place what goes under a legend with a number. An icon's caption and a turned shape's whole footprint count for `below`; `id.bottom` is the box's own edge. A chart counts by its plot box only: its axis labels and x title hang up to 40pt under it, and with a key or a y title its title sits 32pt above it, so leave 48pt above and under a chart. A line's point may also follow, by id, an element written after it. A bottom edge counted from is first moved down to the 4pt grid, so what follows a paragraph stays on it; a top edge is used as it is. For an upright text the number places the top of its box, not its baseline (a turned one is better given a number): `text "…" at 80,below+12 style=prose width=680` starts 12pt under the paragraph above.

A shape can end at what is above it: `bottom=below+40` puts its bottom edge 40pt under everything written above, with its size written `Wxauto` (on another shape it replaces the written height); on a `Wxauto` card with rows, a table, a legend or a polygon with no size, which take their height from what is in them, it is an error. So a sheet written after its contents wraps them, and grows with them: `sheet at 40,first.top-40 960xauto bottom=below+40`. A line's point takes the same forms: `80,below+10 -- 960,below+10 style=rule`. The editor keeps these when it moves or resizes an element, and changes only the number.

### Legend

One statement draws a whole legend: a rule line, a heading, and one entry per style, spaced and wrapped for you.

```
legend at 40,404 focal="The service this is about" store="Holds data" primary="Main path" return="Response"
```

- Each `style="what it means"` pair is an entry, in the order written. Use only the styles the diagram uses.
- It is as wide as the rest of the drawing: from its x to the right edge of everything else. Give `WxH` to set another width (the height is always worked out).
- The heading is "Legend". Name it for what it explains when the content gives it a name (`title="Reading the diagram"`, `title="Request states"`); `title=none` removes it.
- For a mark that is not a style of the look, write `swatch.COLOUR="meaning"` (a small filled square), `dot.COLOUR="meaning"` or `line.COLOUR="meaning"`, where COLOUR is a colour name from the look or a hex colour, optionally with a tint (`swatch.muted/0.2="Flow"`, `swatch.#4a7c59="Stream"`): `legend at 40,400 dot.accent="Shipped" swatch.muted="Planned" line.link="Depends on"`. `box.COLOUR=` and `ring.COLOUR=` draw the square and the dot as outlines, and `dash.COLOUR=` a dashed line.
- `like.ID="meaning"` draws the entry as the element with that id is drawn, with its colours, dash and arrowhead: `like.repl="Replication"` for a line `repl: a -> b style=primary dash=4,3`, or `like.admin="Admin only"` for a dashed zone. Use it when an element changes its style's look on the statement.
- Put it 24pt under the lowest element.

### Drawing what has no style

Some parts of a diagram have no style of their own. Draw them this way:

- **A lane, band, column or phase:** a `rect` with `radius=0 layer=back fill=ink/0.03 stroke=none`, or a `zone` with `title.align=left`; its dividers are `--` lines with `style=rule`, its name free text.
- **A zone caption set into the zone's border:** `title.dy=-8` on the zone, with `title.align=left` for the corner.
- **A tier or a group (public internet, our platform, third parties):** a `zone` around its boxes, its name in caps as the caption (`title.align=left title.caps=1`), 32pt from its top to the first box inside. Lines cross a zone's border freely.
- **A part inside another (a service's own database):** a smaller box drawn inside the bigger one, after it in the file; give the bigger one room for both. `check` treats a box wholly inside another as nested, not overlapping.
- **A paragraph beside the drawing:** a `text` with `width=` and `style=paragraph` (no style if your look has no `paragraph`), so its words wrap; `style=note` for an aside about one part, with a leader to it.
- **A sequence fragment (alt, opt, loop):** a `zone` for the frame, a 40x16 `rect` with `fill=paper title.font=mono title.size=8 title.weight=500` for the operator tab (56 wide for a word of six letters or more, such as `critical`), the guard as `small` text, and a `--` divider with `dash=4,3 layer=back`. Give the lifelines `layer=back` too, so `check` does not report them passing through the tab.
- **Start and end states:** a 12x12 `ellipse` with `fill=ink`; for the end, a 16x16 ring (`fill=none stroke=ink`) with a 10x10 dot in it, both `overlap=ok`.
- **Tree and org chart lines:** `parent.bottom@0.5 -- child.top route=ortho`, so the lines share a trunk instead of fanning out.
- **A Gantt bar:** a `rect` at x = axis start + time × pitch. `chart` bars stand upright only.
- **A plotted dot (Wardley, quadrant):** a 12x12 `ellipse` with no text, its label free text beside it.
- **A Sankey ribbon:** `a.right@y -- b.left@y route=curve sw=<thickness> stroke=muted/0.18`.
- **An arc diagram's arc:** `arc open=1 from=270 to=450 overlap=ok`, 2r wide, over the rail; the rail takes `layer=back`.
- **An exploded or axonometric drawing:** generate each face as a `polygon` with a script; file order is paint order, and each face takes `overlap=ok`.
- **A pill or step chip:** `text "STEP 1" style=badge chip=accent/0.15 chip.radius=8 chip.border=none`; an outlined chip is `chip=transparent chip.border=accent`.
- **A leader that crosses the parts it points at:** `layer=front`, since lines are drawn under shapes.
- **A y-axis title read upwards:** a `text` with `rotate=-90`; a chart's `ytitle=` is drawn flat above the plot.

### Groups

`group=name` on several elements makes the editor select and move them together. It does not change how they are drawn.

### Drawing order

Shapes whose style is marked "drawn under zones" (a page's sheets) come first, then those marked "drawn behind everything" (zones), then all connectors, then connector labels, then shapes, then free text. Within each group, file order.

### Title

A diagram that has a title puts it first: `title: text "What this shows" at 40,52 style=h1`, with an optional one-line dek under it: `text "One plain sentence saying what the diagram shows" at 40,80 style=dek` (`caption` if your look has no `dek`). A title with a dek reads like a magazine graphic. Everything else then starts at y=96 or lower. Headings further down are `h2` (a section), `h3` (a group, column or card) and `h4` (the smallest, over a list); running text is `paragraph` and a pull quote `pullquote`. A look of your own or from GitHub, and the built-in look of a fastdraw 0.9 or older, may lack these: `fastdraw sizes <look>` shows its styles, and a heading is then `h1` with `size=`, a paragraph a `text` with no style, a pull quote `note`. A document page has three more: `prose` for its running text, `figcaption` for the line under a figure, and `sheet` behind each section.

### Plain lines

A separator, an axis without a head, a grid line: write these with `--` between two points (`40,380 -- 960,380 style=rule`). `->` is for arrows.

## Margins and what check enforces

- There is no page: the picture is everything drawn plus a 40pt margin on every side, added for you. By convention start the drawing at 40,40 (the title's baseline at 40,52). `fastdraw render` prints the size in points, margins included. The skill decides how wide a diagram is (its size preset, 960 or 1280 for docs); keep to it and let the height grow rather than widening the drawing to fit more.
- `fastdraw check` reports overlapping boxes, an arrow through a box or on top of another, a label touching a box or another line, a label longer than its line, text that overflows its box or a kicker wider than it, a curve whose arrowhead meets a side almost along it (under the box), and a property that is one slip from a known one (`colour=` for `color=`). A polygon or an open arc counts as its outline, so text beside a slope is clear of it. Fix them by moving things, not by shrinking text.
