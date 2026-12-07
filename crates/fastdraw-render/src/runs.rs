//! runs.ts: words inside one text drawn in another style, and chips (badges) that size themselves to their text.
//!
//!   "Rejected {muted:· invalid, with reason}"    the part in braces in the look's muted colour
//!   "{badge: 9} Rejected"                        a chip: the text style `badge` has chip=, so it draws a box
//!
//! The name before the colon is a text style of the look, a colour of the look (muted and soft are also regular
//! weight), or bold, mono, sans or serif. One space after the colon is not part of the run. Any other name is not
//! a run: the braces stay as written. A doubled opening brace writes a run's shape as plain text:
//! "{{bold: true}" draws {bold: true}. Each run is placed at its measured width, as the TypeScript places it.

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

/// The styles for a whole text, new in 0.10, are no run names: a brace with one written before draws as it did (runs.ts).
pub const WHOLE_TEXT_STYLES: [&str; 5] = ["h2", "h3", "h4", "paragraph", "pullquote"];

fn props_of(look: &Look, name: &str) -> Option<Props> {
    if !WHOLE_TEXT_STYLES.contains(&name)
        && let Some(st) = look.styles.get(name)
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

/// The text split into its runs: plain stretches have no p.
pub fn split_runs(look: &Look, text: &str) -> Vec<Run> {
    let mut out = Vec::new();
    let mut last = 0;
    for m in run_re().captures_iter(text) {
        let Some(p) = run_props(look, &m[1]) else {
            continue;
        };
        let whole = m.get(0).unwrap();
        if whole.start() > 0 && text.as_bytes()[whole.start() - 1] == b'{' {
            // {{name: words}: the doubled brace is the escape, and the run's shape is drawn as written with one brace
            out.push(Run {
                t: format!("{}{}", &text[last..whole.start() - 1], whole.as_str()),
                p: None,
                esc: true,
            });
            last = whole.end();
            continue;
        }
        if whole.start() > last {
            out.push(Run {
                t: text[last..whole.start()].to_string(),
                p: None,
                esc: false,
            });
        }
        out.push(Run {
            t: m[2].to_string(),
            p: Some(p),
            esc: false,
        });
        last = whole.end();
    }
    if last < text.len() {
        out.push(Run {
            t: text[last..].to_string(),
            p: None,
            esc: false,
        });
    }
    out
}

fn caps_of(p: Option<&Props>) -> bool {
    p.and_then(|p| p.get("caps")).map(String::as_str) == Some("1")
}

/// The words as a reader sees them: the runs' text without the braces and names.
pub fn plain_text(look: &Look, text: &str) -> String {
    if !text.contains('{') {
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
    text.contains('{')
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
