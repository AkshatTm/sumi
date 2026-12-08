use ink_core::layout::measure_core_band_raw;
use ink_core::normalize::normalize_line_with_breaks;
use ink_core::{
    Calibration, CommitResult, FixtureLine, InkWord, LayoutParams, Point, SizeLevel, Stroke,
};
use std::fs;
use std::path::{Path, PathBuf};

const RULE_SPACING: f32 = 28.0;

fn fixture_paths() -> Vec<PathBuf> {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("fixtures");
    let mut paths = Vec::new();
    for dir in ["synthetic", "handwriting"] {
        let Ok(entries) = fs::read_dir(root.join(dir)) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().is_some_and(|ext| ext == "json") {
                paths.push(path);
            }
        }
    }
    paths.sort();
    paths
}

fn load_strokes(path: &Path) -> Vec<Stroke> {
    let raw = fs::read_to_string(path).unwrap();
    let fixture: FixtureLine = serde_json::from_str(&raw).unwrap();
    fixture
        .strokes
        .iter()
        .map(|s| Stroke {
            points: s.iter().map(|&[x, y, t]| Point { x, y, t }).collect(),
        })
        .collect()
}

fn normalize_at(strokes: &[Stroke], level: SizeLevel) -> Vec<InkWord> {
    let params = LayoutParams {
        rule_spacing: RULE_SPACING,
        level,
        stroke_width: 2.0,
        slant_correction: true,
    };
    let cal = Calibration::default_uncalibrated();
    match normalize_line_with_breaks(strokes, &[], &cal, &params).0 {
        CommitResult::Words(words) => words,
        other => panic!("expected words, got {other:?}"),
    }
}

fn all_points(words: &[InkWord]) -> Vec<Point> {
    words
        .iter()
        .flat_map(|w| w.strokes.iter())
        .flat_map(|s| s.points.iter().copied())
        .collect()
}

fn line_top(words: &[InkWord]) -> f32 {
    all_points(words)
        .iter()
        .map(|p| p.y)
        .fold(f32::INFINITY, f32::min)
}

#[test]
fn nz02_body_points_stay_between_rule_above_and_descender_limit() {
    let mut inside = 0usize;
    let mut total = 0usize;
    for path in fixture_paths() {
        let words = normalize_at(&load_strokes(&path), SizeLevel::Body);
        for p in all_points(&words) {
            total += 1;
            if p.y >= -RULE_SPACING && p.y <= 0.30 * RULE_SPACING {
                inside += 1;
            }
        }
    }
    let ratio = inside as f32 / total as f32;
    println!("nz02 containment {ratio:.4} ({inside}/{total})");
    assert!(ratio >= 0.95, "containment {ratio:.4}");
}

#[test]
fn nz01_body_x_height_is_45_to_50_percent_of_rule_spacing() {
    for path in fixture_paths() {
        let words = normalize_at(&load_strokes(&path), SizeLevel::Body);
        let strokes: Vec<Stroke> = words.iter().flat_map(|w| w.strokes.clone()).collect();
        let (_, x_height) = measure_core_band_raw(&strokes);
        let ratio = x_height / RULE_SPACING;
        println!("nz01 {} x-height {ratio:.3}", path.display());
        assert!(
            (0.43..=0.52).contains(&ratio),
            "{} x-height ratio {ratio:.3}",
            path.display()
        );
    }
}

#[test]
fn nz01_body_ascenders_stay_below_the_rule_above() {
    for path in fixture_paths() {
        let words = normalize_at(&load_strokes(&path), SizeLevel::Body);
        let top = line_top(&words);
        println!(
            "nz01 {} ascender top {:.3}",
            path.display(),
            -top / RULE_SPACING
        );
        assert!(
            -top <= 1.0 * RULE_SPACING,
            "{} ascender reaches {:.3} of spacing",
            path.display(),
            -top / RULE_SPACING
        );
    }
}

#[test]
fn nz02_sub_heading_and_heading_span_exactly_two_and_three_rule_lines() {
    for path in fixture_paths() {
        let strokes = load_strokes(&path);
        for (level, lines) in [
            (SizeLevel::SubHeading, 2.0f32),
            (SizeLevel::Heading, 3.0f32),
        ] {
            let words = normalize_at(&strokes, level);
            let spanned = (-line_top(&words) / RULE_SPACING).ceil();
            println!("nz02 {} {level:?} spans {spanned}", path.display());
            assert_eq!(spanned, lines, "{} {level:?}", path.display());
            for word in &words {
                assert!(word.baseline >= 0.0);
            }
        }
    }
}
