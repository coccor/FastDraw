//! runs.ts: words inside one text drawn in another style, and chips (badges) that size themselves to their text.
//!
//!   "Rejected {muted:· invalid, with reason}"    the part in braces in the look's muted colour
//!   "{badge: 9} Rejected"                        a chip: the text style `badge` has chip=, so it draws a box
//!   "The **Web app** sends *async* `POST /x`"     Markdown: bold, italic and code (mono) runs (md_spans)
//!
//! The name before the colon is a text style of the look, a colour of the look (muted and soft are also regular
//! weight), or bold, mono, sans or serif. One space after the colon is not part of the run. Any other name is not
//! a run: the braces stay as written. A doubled opening brace writes a run's shape as plain text:
//! "{{bold: true}" draws {bold: true}. Each run is placed at its measured width, as the TypeScript places it.

use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;

use regex::Regex;

use crate::js::{max, num_str, r2};
use crate::look::{Kind, Look, Props, color, font_family};
use crate::render::esc;
use crate::scene::{measure_text, num};

/// One stretch of a text: plain words (p is None) or a run with the properties its name stands for.
#[derive(Debug, Clone)]
pub struct Run {
    pub t: String,
    pub p: Option<Props>,
    /// an escaped run, drawn as plain text
    pub esc: bool,
}

/// What the text around the runs is drawn in.
#[derive(Debug, Clone)]
pub struct RunBase {
    pub font: String,
    pub size: f64,
    pub weight: f64,
    pub color: String,
    pub spacing: f64,
    pub italic: bool,
}

fn run_re() -> &'static Regex {
    static R: OnceLock<Regex> = OnceLock::new();
    // JavaScript's \w is ASCII only
    R.get_or_init(|| Regex::new(r"\{([A-Za-z][A-Za-z0-9_-]*): ?([^{}]*)\}").unwrap())
}

fn props(kv: &[(&str, &str)]) -> Props {
    kv.iter()
        .map(|(k, v)| (k.to_string(), v.to_string()))
        .collect()
}

/// The properties a run name stands for, or None when the name is not one a run can have. A name all in capitals
/// ({MUTED: …}, which caps= makes of {muted: …}) is read as the look's lower-case name when it has no name of its own;
/// a name in mixed case ({Card: 4242}, a payload's key) is not, so it stays as written (runProps).
pub fn run_props(look: &Look, name: &str) -> Option<Props> {
    props_of(look, name).or_else(|| {
        let lower = name.to_lowercase();
        if lower != name && name == name.to_uppercase() {
            props_of(look, &lower)
        } else {
            None
        }
    })
}

fn props_of(look: &Look, name: &str) -> Option<Props> {
    if let Some(st) = look.styles.get(name)
        && st.kind == Kind::Text
    {
        // a text style is a whole look of its own: what it leaves out is the plain text's, not the words around it
        let mut p = props(&[("weight", "400"), ("spacing", "0")]);
        for (k, v) in &st.props {
            p.insert(k.clone(), v.clone());
        }
        return Some(p);
    }
    // paper and card are what pages and boxes are filled with: words in them would vanish, so they are no run name
    if look.colors.contains_key(name) && name != "paper" && name != "card" {
        return Some(if name == "muted" || name == "soft" {
            props(&[("color", name), ("weight", "400")])
        } else {
            props(&[("color", name)])
        });
    }
    match name {
        "bold" => Some(props(&[("weight", "600")])),
        "mono" | "sans" | "serif" => Some(props(&[("font", name)])),
        _ => None,
    }
}

// ---- Markdown: **bold**, *italic*, ***bold italic*** and `code` (runs.ts) ----------------------------------------
// Marks work in the plain words of a text and inside a run's braces, never across a brace or a line, and they do not
// nest. A star opens before a word and closes after one; a star with punctuation on both sides does neither. So
// 0..*, src/*.ts, lib/*.js, a * b, 2*3*4, COUNT(*), f(**kwargs) and **(beta)**, stay as they are. A backslash before
// * or ` keeps it as written, and is dropped only where that mark would otherwise have paired. Positions count chars, as the
// TypeScript counts code points.

/// A marked span: where its opening mark starts, where its closing mark starts, the mark's length, and whether it is code.
#[derive(Debug, Clone, Copy)]
pub struct MdSpan {
    pub open: usize,
    pub close: usize,
    pub n: usize,
    pub code: bool,
}

fn is_word_char(c: Option<char>) -> bool {
    c.is_some_and(char::is_alphanumeric)
}

fn is_space(c: Option<char>) -> bool {
    matches!(c, Some(' ' | '\t'))
}

fn is_punct(c: Option<char>) -> bool {
    c.is_some() && !is_space(c) && !is_word_char(c)
}

/// A mark, and its backslash when it is written with one (mdToks).
struct MdTok {
    at: usize,
    n: usize,
    tick: bool,
    open: bool,
    close: bool,
    bs: Option<usize>,
}

// The marks of c[from, to). An escaped mark (\* or \`) is one too, seen as if its backslash were not there.
fn md_toks(c: &[char], from: usize, to: usize) -> Vec<MdTok> {
    let mut toks = Vec::new();
    let mut i = from;
    while i < to {
        let bs = (c[i] == '\\' && i + 1 < to && (c[i + 1] == '*' || c[i + 1] == '`')).then_some(i);
        let at = if bs.is_some() { i + 1 } else { i };
        if c[at] == '`' {
            toks.push(MdTok {
                at,
                n: 1,
                tick: true,
                open: true,
                close: true,
                bs,
            });
            i = at + 1;
            continue;
        }
        if c[at] == '*' {
            // an escaped star is one star; the ones after it are a mark of their own
            let mut k = at + 1;
            if bs.is_none() {
                while k < to && c[k] == '*' {
                    k += 1;
                }
            }
            let n = k - at;
            let start = bs.unwrap_or(at);
            let before = if start > from {
                Some(c[start - 1])
            } else {
                None
            };
            let after = if k < to { Some(c[k]) } else { None };
            // between two punctuation marks a star stays a star: COUNT(*), .*/, app-[0-9]*.log
            let both = is_punct(before) && is_punct(after);
            toks.push(MdTok {
                at,
                n,
                tick: false,
                open: n <= 3
                    && !both
                    && !is_word_char(before)
                    && after.is_some()
                    && !is_space(after),
                close: n <= 3
                    && !both
                    && before.is_some()
                    && !is_space(before)
                    && before != Some('/')
                    && !is_word_char(after),
                bs,
            });
            i = k;
            continue;
        }
        i += 1;
    }
    toks
}

// Pairs the marks in order: each opening mark with the first later mark of its kind that can close it (mdPair).
fn md_pair(toks: &[&MdTok]) -> Vec<(usize, usize)> {
    let mut next = vec![usize::MAX; toks.len()];
    let mut last: HashMap<(bool, usize), usize> = HashMap::new();
    for j in (0..toks.len()).rev() {
        let key = (toks[j].tick, if toks[j].tick { 1 } else { toks[j].n });
        next[j] = last.get(&key).copied().unwrap_or(usize::MAX);
        if toks[j].close {
            last.insert(key, j);
        }
    }
    let mut out = Vec::new();
    let mut j = 0;
    while j < toks.len() {
        let t = toks[j];
        let k = next[j];
        if !t.open || k == usize::MAX {
            j += 1;
            continue;
        }
        // an empty pair (`` or ****) is drawn as written
        if toks[k].at != t.at + t.n {
            out.push((j, k));
        }
        j = k + 1;
    }
    out
}

/// Where c[from, to) has an escaped pair, from its first backslash to the end of its last mark: a wrapped line does
/// not break there (mdEscapedPairs).
pub fn md_escaped_pairs(c: &[char], from: usize, to: usize) -> Vec<(usize, usize)> {
    let toks = md_toks(c, from, to);
    md_escapes(&toks)
        .0
        .into_iter()
        .map(|(a, b)| (a.bs.unwrap_or(a.at), b.at + b.n))
        .collect()
}

// The escaped marks paired with each other, and the backslashes to drop: both of each such pair, and a lone escaped
// mark's where it would have paired with a mark that is not escaped (mdEscapes).
#[allow(clippy::type_complexity)]
fn md_escapes(toks: &[MdTok]) -> (Vec<(&MdTok, &MdTok)>, HashSet<usize>) {
    let esc: Vec<&MdTok> = toks.iter().filter(|t| t.bs.is_some()).collect();
    let mut drops = HashSet::new();
    if esc.is_empty() {
        return (Vec::new(), drops);
    }
    let pairs: Vec<(&MdTok, &MdTok)> = md_pair(&esc)
        .into_iter()
        .map(|(a, b)| (esc[a], esc[b]))
        .collect();
    let mut paired = HashSet::new();
    for (a, b) in &pairs {
        paired.insert(a.at);
        paired.insert(b.at);
        drops.extend(a.bs);
        drops.extend(b.bs);
    }
    let rest: Vec<&MdTok> = toks
        .iter()
        .filter(|t| t.bs.is_none() || !paired.contains(&t.at))
        .collect();
    for (a, b) in md_pair(&rest) {
        for t in [rest[a], rest[b]] {
            drops.extend(t.bs);
        }
    }
    (pairs, drops)
}

/// The marked spans of c[from, to), in order (mdSpans).
pub fn md_spans(c: &[char], from: usize, to: usize) -> Vec<MdSpan> {
    md_marks(c, from, to).0
}

// The spans, and the backslashes to drop: those whose mark would have paired (mdMarks).
fn md_marks(c: &[char], from: usize, to: usize) -> (Vec<MdSpan>, HashSet<usize>) {
    let toks = md_toks(c, from, to);
    let unescaped: Vec<&MdTok> = toks.iter().filter(|t| t.bs.is_none()).collect();
    let spans = md_pair(&unescaped)
        .into_iter()
        .map(|(a, b)| MdSpan {
            open: unescaped[a].at,
            close: unescaped[b].at,
            n: unescaped[a].n,
            code: unescaped[a].tick,
        })
        .collect();
    (spans, md_escapes(&toks).1)
}

// A stretch with its Markdown marks made into runs. base: the run's own properties, under the marks' (mdRuns).
fn md_runs(s: &str, base: Option<&Props>) -> Vec<Run> {
    if !s.contains(['*', '`']) {
        return vec![Run {
            t: s.to_string(),
            p: base.cloned(),
            esc: false,
        }];
    }
    let c: Vec<char> = s.chars().collect();
    let (spans, drops) = md_marks(&c, 0, c.len());
    let text = |a: usize, b: usize| -> String {
        (a..b)
            .filter(|k| !drops.contains(k))
            .map(|k| c[k])
            .collect()
    };
    let mut out = Vec::new();
    let plain = |out: &mut Vec<Run>, a: usize, b: usize| {
        if b <= a {
            return;
        }
        let t = text(a, b);
        let esc = base.is_none() && t.chars().count() != b - a;
        out.push(Run {
            t,
            p: base.cloned(),
            esc,
        });
    };
    let mut last = 0;
    for span in spans {
        plain(&mut out, last, span.open);
        let mut p = base.cloned().unwrap_or_default();
        let marks: &[(&str, &str)] = if span.code {
            &[("font", "mono")]
        } else {
            match span.n {
                1 => &[("italic", "1")],
                2 => &[("weight", "600")],
                _ => &[("weight", "600"), ("italic", "1")],
            }
        };
        for (k, v) in marks {
            p.insert(k.to_string(), v.to_string());
        }
        out.push(Run {
            t: if span.code {
                c[span.open + span.n..span.close].iter().collect()
            } else {
                text(span.open + span.n, span.close)
            },
            p: Some(p),
            esc: false,
        });
        last = span.close + span.n;
    }
    plain(&mut out, last, c.len());
    out
}

/// The text split into its runs: plain stretches have no p. A brace with a name that is no run stays as written, and
/// Markdown does not reach into it or across it.
pub fn split_runs(look: &Look, text: &str) -> Vec<Run> {
    let mut out: Vec<Run> = Vec::new();
    let mut last = 0;
    for m in run_re().captures_iter(text) {
        let whole = m.get(0).unwrap();
        let at = whole.start();
        let p = run_props(look, &m[1]);
        let plain = |out: &mut Vec<Run>, to: usize| {
            if to > last {
                out.extend(md_runs(&text[last..to], None));
            }
        };
        match p {
            Some(_) if at > 0 && text.as_bytes()[at - 1] == b'{' => {
                // {{name: words}: the doubled brace is the escape, and the run's shape is drawn as written with one brace
                plain(&mut out, at - 1);
                out.push(Run {
                    t: whole.as_str().to_string(),
                    p: None,
                    esc: true,
                });
            }
            Some(p) => {
                plain(&mut out, at);
                if chip_of(&p) {
                    out.push(Run {
                        t: m[2].to_string(),
                        p: Some(p),
                        esc: false,
                    });
                } else {
                    out.extend(md_runs(&m[2], Some(&p)));
                }
            }
            None => {
                plain(&mut out, at);
                out.push(Run {
                    t: whole.as_str().to_string(),
                    p: None,
                    esc: false,
                });
            }
        }
        last = whole.end();
    }
    if text.len() > last {
        out.extend(md_runs(&text[last..], None));
    }
    // plain stretches next to each other are one: the words before an escaped run join it, as they always have
    let mut merged: Vec<Run> = Vec::new();
    for r in out {
        if let Some(prev) = merged.last_mut()
            && prev.p.is_none()
            && r.p.is_none()
            && !prev.esc
        {
            prev.t.push_str(&r.t);
            prev.esc = r.esc;
            continue;
        }
        merged.push(r);
    }
    // a text of more runs than any line can show is drawn as written (MAX_RUNS)
    if merged.len() > MAX_RUNS {
        return vec![Run {
            t: text.to_string(),
            p: None,
            esc: false,
        }];
    }
    merged
}

/// The most runs one text is drawn with (runs.ts MAX_RUNS).
pub const MAX_RUNS: usize = 1000;

fn has_marks(text: &str) -> bool {
    text.contains(['{', '*', '`'])
}

fn caps_of(p: Option<&Props>) -> bool {
    p.and_then(|p| p.get("caps")).map(String::as_str) == Some("1")
}

/// The words as a reader sees them: the runs' text without the braces and names.
pub fn plain_text(look: &Look, text: &str) -> String {
    if !has_marks(text) {
        return text.to_string();
    }
    split_runs(look, text)
        .iter()
        .map(|r| {
            if caps_of(r.p.as_ref()) {
                r.t.to_uppercase()
            } else {
                r.t.clone()
            }
        })
        .collect()
}

fn chip_of(p: &Props) -> bool {
    p.get("chip").is_some_and(|c| !c.is_empty() && c != "none")
}

#[derive(Debug, Clone)]
struct Chip {
    x: f64,
    w: f64,
    h: f64,
    fill: String,
    border: String,
    sw: f64,
    rx: f64,
}

#[derive(Debug, Clone)]
struct Placed {
    t: String,
    x: f64,
    font: String,
    size: f64,
    weight: f64,
    color: String,
    spacing: f64,
    italic: bool,
    chip: Option<Chip>,
}

struct Styled {
    t: String,
    font: String,
    size: f64,
    weight: f64,
    color: String,
    spacing: f64,
    italic: bool,
    chip: Option<Props>,
}

// A run's own look, with the text around it filling in what the run leaves out.
fn styled(r: &Run, base: &RunBase) -> Styled {
    let empty = Props::new();
    let p = r.p.as_ref().unwrap_or(&empty);
    let get = |k: &str| p.get(k).map(String::as_str);
    let size = num(get("size"), base.size);
    Styled {
        t: if get("caps") == Some("1") {
            r.t.to_uppercase()
        } else {
            r.t.clone()
        },
        font: get("font").unwrap_or(&base.font).to_string(),
        size,
        weight: num(get("weight"), base.weight),
        color: get("color").unwrap_or(&base.color).to_string(),
        spacing: if get("spacing").is_some() {
            num(get("spacing"), 0.0)
        } else {
            base.spacing
        },
        italic: match get("italic") {
            Some(v) => v == "1",
            None => base.italic,
        },
        chip: if chip_of(p) { Some(p.clone()) } else { None },
    }
}

fn trim_start_spaces(s: &str) -> &str {
    s.trim_start_matches(' ')
}

fn trim_end_spaces(s: &str) -> &str {
    s.trim_end_matches(' ')
}

// Lays the runs out from x = 0: each run's start, a chip's box, and the total width.
fn layout_runs(look: &Look, runs: &[Run], base: &RunBase) -> (Vec<Placed>, f64) {
    let mut placed: Vec<Placed> = Vec::new();
    let mut x = 0.0;
    for (i, r) in runs.iter().enumerate() {
        let s = styled(r, base);
        if s.t.is_empty() && s.chip.is_none() {
            continue;
        }
        let tw = measure_text(look, &s.t, s.size, &s.font, s.weight, s.spacing);
        if let Some(c) = &s.chip {
            let get = |k: &str| c.get(k).map(String::as_str);
            let pad = num(get("chip.pad"), 4.0);
            let gap = num(get("chip.gap"), 6.0);
            let w = max(num(get("chip.min"), 0.0), (tw + pad * 2.0).ceil());
            let h = num(get("chip.h"), (s.size + 4.5).ceil());
            // a chip keeps a gap from the words before and after it; spaces at its edge in the text are part of that gap
            // (after another chip, that chip's gap is already there)
            if i > 0 && placed.last().is_some_and(|q| q.chip.is_none()) {
                x += gap;
            }
            placed.push(Placed {
                t: s.t.clone(),
                x: r2(x + (w - tw) / 2.0),
                font: s.font.clone(),
                size: s.size,
                weight: s.weight,
                color: s.color.clone(),
                spacing: s.spacing,
                italic: s.italic,
                chip: Some(Chip {
                    x: r2(x),
                    w,
                    h,
                    fill: get("chip").unwrap_or("").to_string(),
                    border: get("chip.border").unwrap_or("none").to_string(),
                    sw: num(get("chip.sw"), 0.8),
                    rx: num(get("chip.radius"), 2.0),
                }),
            });
            x += w;
            if i < runs.len() - 1 {
                x += gap;
            }
            continue;
        }
        // spaces next to a chip are its gap, so they are not measured twice
        let mut t: &str = &s.t;
        let prev_chip = placed.last().is_some_and(|q| q.chip.is_some());
        let next_chip = runs
            .get(i + 1)
            .and_then(|n| n.p.as_ref())
            .is_some_and(chip_of);
        if prev_chip {
            t = trim_start_spaces(t);
        }
        if next_chip {
            t = trim_end_spaces(t);
        }
        if t.is_empty() {
            continue;
        }
        let w = measure_text(look, t, s.size, &s.font, s.weight, s.spacing);
        placed.push(Placed {
            t: t.to_string(),
            x: r2(x),
            font: s.font,
            size: s.size,
            weight: s.weight,
            color: s.color,
            spacing: s.spacing,
            italic: s.italic,
            chip: None,
        });
        x += w;
    }
    (placed, r2(x))
}

/// Whether a line of text needs the run drawing: it has a run, or its own style is a chip.
pub fn needs_runs(look: &Look, text: &str, own: Option<&Props>) -> bool {
    if own.is_some_and(chip_of) {
        return true;
    }
    has_marks(text)
        && split_runs(look, text)
            .iter()
            .any(|r| r.p.is_some() || r.esc)
}

fn lines_runs(look: &Look, text: &str, own: Option<&Props>) -> Vec<Run> {
    match own {
        Some(p) if chip_of(p) => vec![Run {
            t: text.to_string(),
            p: Some(p.clone()),
            esc: false,
        }],
        _ => split_runs(look, text),
    }
}

/// How wide a line is when drawn with its runs.
pub fn runs_width(look: &Look, text: &str, base: &RunBase, own: Option<&Props>) -> f64 {
    layout_runs(look, &lines_runs(look, text, own), base).1
}

fn n(x: f64) -> String {
    num_str(x)
}

/// One line drawn with its runs (runsSvg). anchor is where x is: the start, middle or end of the whole line.
/// multiply (a text's blend=multiply) goes into the one style attribute: a second style= would make the SVG invalid XML.
#[allow(clippy::too_many_arguments)]
pub fn runs_svg(
    look: &Look,
    text: &str,
    x: f64,
    y: f64,
    anchor: Option<&str>,
    base: &RunBase,
    multiply: bool,
    own: Option<&Props>,
) -> String {
    let (placed, w) = layout_runs(look, &lines_runs(look, text, own), base);
    let attrs = |r: &Placed| {
        let mut a = format!(
            "font-family=\"{}\" font-size=\"{}\" fill=\"{}\"",
            esc(&font_family(look, Some(&r.font))),
            n(r.size),
            esc(&color(look, Some(&r.color), None))
        );
        if r.weight != 400.0 {
            a += &format!(" font-weight=\"{}\"", n(r.weight));
        }
        if r.italic {
            a += " font-style=\"italic\"";
        }
        if r.spacing != 0.0 && !r.spacing.is_nan() {
            a += &format!(" letter-spacing=\"{}\"", n(r2(r.spacing * r.size)));
        }
        a
    };
    let open = if multiply {
        "<text xml:space=\"preserve\" style=\"white-space:pre;mix-blend-mode:multiply\""
    } else {
        "<text xml:space=\"preserve\" style=\"white-space:pre\""
    };
    if !placed.iter().any(|r| r.chip.is_some()) {
        let ta = match anchor {
            Some(a @ ("middle" | "end")) => format!(" text-anchor=\"{a}\""),
            _ => String::new(),
        };
        let spans: String = placed
            .iter()
            .map(|r| format!("<tspan {}>{}</tspan>", attrs(r), esc(&r.t)))
            .collect();
        return format!(
            "{open} x=\"{}\" y=\"{}\"{ta}>{spans}</text>",
            n(r2(x)),
            n(r2(y))
        );
    }
    let x0 = match anchor {
        Some("middle") => x - w / 2.0,
        Some("end") => x - w,
        _ => x,
    };
    let mut out: Vec<String> = Vec::new();
    for r in &placed {
        let Some(c) = &r.chip else { continue };
        let top = r2(y - r.size * 0.35 - c.h / 2.0);
        let border = if c.border != "none" {
            format!(
                " stroke=\"{}\" stroke-width=\"{}\"",
                esc(&color(look, Some(&c.border), None)),
                n(c.sw)
            )
        } else {
            String::new()
        };
        out.push(format!(
            "<rect x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\" rx=\"{}\" fill=\"{}\"{border}/>",
            n(r2(x0 + c.x)),
            n(top),
            n(c.w),
            n(c.h),
            n(c.rx),
            esc(&color(look, Some(&c.fill), None))
        ));
    }
    let spans: String = placed
        .iter()
        .enumerate()
        .map(|(i, r)| {
            let fixed = i == 0 || r.chip.is_some() || placed[i - 1].chip.is_some();
            let at = if fixed {
                format!(" x=\"{}\"", n(r2(x0 + r.x)))
            } else {
                String::new()
            };
            format!("<tspan{at} {}>{}</tspan>", attrs(r), esc(&r.t))
        })
        .collect();
    out.push(format!("{open} y=\"{}\">{spans}</text>", n(r2(y))));
    out.join("\n")
}
