use ink_core::{FixtureLine, SizeLevel};
use rand::{Rng, SeedableRng};
use rand_chacha::ChaCha8Rng;
use std::error::Error;
use std::f32::consts::TAU;
use std::fs;
use std::path::Path;

struct HersheyGlyph {
    left: f32,
    right: f32,
    min_x: f32,
    max_x: f32,
    strokes: Vec<Vec<(f32, f32)>>,
}

struct LineSpec {
    id: &'static str,
    text: &'static str,
    level: SizeLevel,
}

fn round2(value: f32) -> f32 {
    let rounded = (value * 100.0).round() / 100.0;
    if rounded == 0.0 {
        0.0
    } else {
        rounded
    }
}

fn parse_jhf_font(raw: &str) -> Result<Vec<HersheyGlyph>, Box<dyn Error>> {
    let mut glyphs = Vec::new();
    for line in raw.lines() {
        if line.trim().is_empty() {
            continue;
        }
        let bytes = line.as_bytes();
        if bytes.len() < 10 {
            return Err("invalid jhf line length".into());
        }
        let vertex_count: usize = line[5..8].trim().parse()?;
        let left = (i32::from(bytes[8]) - i32::from(b'R')) as f32;
        let right = (i32::from(bytes[9]) - i32::from(b'R')) as f32;

        let mut strokes: Vec<Vec<(f32, f32)>> = Vec::new();
        let mut current: Vec<(f32, f32)> = Vec::new();
        let mut min_x = f32::INFINITY;
        let mut max_x = f32::NEG_INFINITY;

        let (pairs, _) = bytes[10..].as_chunks::<2>();
        for pair in pairs.iter().take(vertex_count.saturating_sub(1)) {
            if pair == b" R" {
                if !current.is_empty() {
                    strokes.push(current);
                    current = Vec::new();
                }
            } else {
                let x = (i32::from(pair[0]) - i32::from(b'R')) as f32;
                let y = (i32::from(pair[1]) - i32::from(b'R')) as f32;
                min_x = min_x.min(x);
                max_x = max_x.max(x);
                current.push((x, y));
            }
        }
        if !current.is_empty() {
            strokes.push(current);
        }
        if !min_x.is_finite() {
            min_x = 0.0;
            max_x = 0.0;
        }
        glyphs.push(HersheyGlyph {
            left,
            right,
            min_x,
            max_x,
            strokes,
        });
    }
    if glyphs.len() < 95 {
        return Err("expected at least 95 ASCII glyphs in jhf font".into());
    }
    Ok(glyphs)
}

fn subdivide_polyline(points: &[(f32, f32)], max_step_units: f32) -> Vec<(f32, f32)> {
    let mut out = Vec::new();
    let Some(&first) = points.first() else {
        return out;
    };
    out.push(first);
    for window in points.windows(2) {
        let a = window[0];
        let b = window[1];
        let dist = (b.0 - a.0).hypot(b.1 - a.1);
        let steps = (dist / max_step_units).ceil().max(1.0) as usize;
        for step in 1..=steps {
            let t = (step as f32) / (steps as f32);
            out.push((a.0 + (b.0 - a.0) * t, a.1 + (b.1 - a.1) * t));
        }
    }
    out
}

fn render_line(
    spec: &LineSpec,
    glyphs: &[HersheyGlyph],
    rng: &mut ChaCha8Rng,
) -> Result<FixtureLine, Box<dyn Error>> {
    let scale: f32 = rng.gen_range(0.6..=2.0);
    let slant_deg: f32 = rng.gen_range(-12.0..=15.0);
    let slant_tan = slant_deg.to_radians().tan();
    let px_per_unit = 2.0 * scale;
    let baseline_y = 150.0f32;
    let wobble_amp = rng.gen_range(1.2..=3.8) * scale.sqrt();
    let wobble_freq = rng.gen_range(0.008..=0.022);
    let wobble_phase = rng.gen_range(0.0..=TAU);
    let speed_px_per_ms = rng.gen_range(0.35..=0.65);

    let start_x = 40.0f32;
    let mut x_cursor = start_x;
    let mut t_cursor = 0.0f32;
    let mut last_t = -1.0f32;
    let mut strokes: Vec<Vec<[f32; 3]>> = Vec::new();

    for ch in spec.text.chars() {
        if ch == ' ' {
            let gap_mult: f32 = rng.gen_range(0.5..=1.6);
            x_cursor += 22.0 * gap_mult * px_per_unit;
            t_cursor += rng.gen_range(160.0..=320.0);
            continue;
        }
        let code = ch as u32;
        if !(32..=126).contains(&code) {
            return Err(format!("unsupported character: {ch}").into());
        }
        let glyph = &glyphs[(code - 32) as usize];
        let glyph_origin_x = x_cursor - (glyph.left + 1.5) * px_per_unit;
        let span = glyph.max_x - glyph.min_x;
        let advance_units = (glyph.right - glyph.left - 3.0).max(span + 1.5);

        for raw_stroke in &glyph.strokes {
            let sampled = subdivide_polyline(raw_stroke, 2.5);
            let mut out_stroke: Vec<[f32; 3]> = Vec::with_capacity(sampled.len());
            let mut prev_px = 0.0f32;
            let mut prev_py = 0.0f32;
            for (pt_idx, &(gx, gy)) in sampled.iter().enumerate() {
                let gy_rel = gy - 9.0;
                let gx_slanted = gx - gy_rel * slant_tan;
                let base_px = glyph_origin_x + gx_slanted * px_per_unit;
                let wobble_y =
                    wobble_amp * ((base_px - start_x) * wobble_freq + wobble_phase).sin();
                let base_py = baseline_y + gy_rel * px_per_unit + wobble_y;
                let px = round2(base_px + rng.gen_range(-0.8..=0.8));
                let py = round2(base_py + rng.gen_range(-0.8..=0.8));

                if pt_idx == 0 {
                    if last_t >= 0.0 {
                        t_cursor += rng.gen_range(35.0..=85.0);
                    }
                } else {
                    let dist = (px - prev_px).hypot(py - prev_py);
                    t_cursor += (dist / speed_px_per_ms).max(2.0);
                }

                let t = if last_t < 0.0 {
                    0.0
                } else {
                    round2(t_cursor).max(round2(last_t + 0.01))
                };
                last_t = t;
                t_cursor = t;
                prev_px = px;
                prev_py = py;
                out_stroke.push([px, py, t]);
            }
            if !out_stroke.is_empty() {
                strokes.push(out_stroke);
            }
        }

        x_cursor += advance_units * px_per_unit;
        t_cursor += rng.gen_range(40.0..=95.0);
    }

    Ok(FixtureLine {
        id: spec.id.to_string(),
        text: spec.text.to_string(),
        level: spec.level,
        strokes,
    })
}

fn line_specs() -> [LineSpec; 20] {
    [
        LineSpec {
            id: "line-01",
            text: "Quicksort Partition Invariant",
            level: SizeLevel::Heading,
        },
        LineSpec {
            id: "line-02",
            text: "Rust Ownership And Borrowing",
            level: SizeLevel::Heading,
        },
        LineSpec {
            id: "line-03",
            text: "Consistent Hashing Ring",
            level: SizeLevel::Heading,
        },
        LineSpec {
            id: "line-04",
            text: "Dynamic Programming Memoization",
            level: SizeLevel::Heading,
        },
        LineSpec {
            id: "line-05",
            text: "Lomuto vs Hoare partition",
            level: SizeLevel::SubHeading,
        },
        LineSpec {
            id: "line-06",
            text: "Send and Sync marker traits",
            level: SizeLevel::SubHeading,
        },
        LineSpec {
            id: "line-07",
            text: "Write ahead log recovery",
            level: SizeLevel::SubHeading,
        },
        LineSpec {
            id: "line-08",
            text: "Topological sort with Kahn",
            level: SizeLevel::SubHeading,
        },
        LineSpec {
            id: "line-09",
            text: "Pinning self referential futures",
            level: SizeLevel::SubHeading,
        },
        LineSpec {
            id: "line-10",
            text: "pivot goes to its final index",
            level: SizeLevel::Body,
        },
        LineSpec {
            id: "line-11",
            text: "two pointers converge from both ends",
            level: SizeLevel::Body,
        },
        LineSpec {
            id: "line-12",
            text: "only one mutable reference may exist",
            level: SizeLevel::Body,
        },
        LineSpec {
            id: "line-13",
            text: "virtual nodes reduce key skew",
            level: SizeLevel::Body,
        },
        LineSpec {
            id: "line-14",
            text: "amortized push takes constant time",
            level: SizeLevel::Body,
        },
        LineSpec {
            id: "line-15",
            text: "backpressure bounds queue memory",
            level: SizeLevel::Body,
        },
        LineSpec {
            id: "line-16",
            text: "binary search maintains closed bounds",
            level: SizeLevel::Body,
        },
        LineSpec {
            id: "line-17",
            text: "worst case quadratic when already sorted",
            level: SizeLevel::Small,
        },
        LineSpec {
            id: "line-18",
            text: "drop order follows reverse declaration",
            level: SizeLevel::Small,
        },
        LineSpec {
            id: "line-19",
            text: "quorum requires strict majority overlap",
            level: SizeLevel::Small,
        },
        LineSpec {
            id: "line-20",
            text: "path compression flattens find trees",
            level: SizeLevel::Small,
        },
    ]
}

fn main() -> Result<(), Box<dyn Error>> {
    let manifest_dir = Path::new(env!("CARGO_MANIFEST_DIR"));
    let font_path = manifest_dir.join("fixtures/fonts/hershey-simplex.jhf");
    let out_dir = manifest_dir.join("fixtures/synthetic");
    fs::create_dir_all(&out_dir)?;

    let raw_font = fs::read_to_string(&font_path)?;
    let glyphs = parse_jhf_font(&raw_font)?;
    let mut rng = ChaCha8Rng::seed_from_u64(42);

    for spec in line_specs() {
        let fixture = render_line(&spec, &glyphs, &mut rng)?;
        let out_path = out_dir.join(format!("{}.json", spec.id));
        let json = serde_json::to_string_pretty(&fixture)?;
        fs::write(out_path, format!("{json}\n"))?;
    }
    Ok(())
}
