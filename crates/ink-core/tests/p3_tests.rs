use ink_core::calibrate::{update_calibration, MeasuredLine};
use ink_core::codec::{decode_strokes, encode_strokes};
use ink_core::gesture::{detect_scratch_out, hit_test, lasso_select};
use ink_core::layout::{
    estimate_core_zone, estimate_slant_deg, measure_core_band_raw, shear_strokes, split_words,
};
use ink_core::normalize::{
    join_words, normalize_line, normalize_line_with_breaks, size_level_factor, split_word,
};
use ink_core::smooth::{smooth_stroke, smooth_strokes};
use ink_core::tessellate::{outline_path, tessellate};
use ink_core::{Calibration, CommitResult, FixtureLine, LayoutParams, Point, SizeLevel, Stroke};
use proptest::prelude::*;
use std::fs;
use std::path::Path;
use std::time::Instant;

fn pt(x: f32, y: f32, t: f32) -> Point {
    Point { x, y, t }
}

fn stroke(coords: &[(f32, f32, f32)]) -> Stroke {
    Stroke {
        points: coords.iter().map(|&(x, y, t)| pt(x, y, t)).collect(),
    }
}

fn load_fixture(idx: usize) -> (FixtureLine, Vec<Stroke>) {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("fixtures/synthetic")
        .join(format!("line-{idx:02}.json"));
    let raw = fs::read_to_string(path).unwrap();
    let fixture: FixtureLine = serde_json::from_str(&raw).unwrap();
    let strokes = fixture
        .strokes
        .iter()
        .map(|s| Stroke {
            points: s.iter().map(|&[x, y, t]| pt(x, y, t)).collect(),
        })
        .collect();
    (fixture, strokes)
}

fn parse_svg_vertices(d: &str) -> Vec<f32> {
    d.split_whitespace()
        .filter(|tok| !matches!(*tok, "M" | "L" | "Z"))
        .map(|tok| tok.parse::<f32>().unwrap())
        .collect()
}

fn perpendicular_thickness(verts: &[f32], p0: (f32, f32), p1: (f32, f32)) -> f32 {
    let dx = p1.0 - p0.0;
    let dy = p1.1 - p0.1;
    let len = dx.hypot(dy);
    let nx = -dy / len;
    let ny = dx / len;
    let mut min_proj = f32::INFINITY;
    let mut max_proj = f32::NEG_INFINITY;
    let (pairs, _) = verts.as_chunks::<2>();
    for pair in pairs {
        let proj = (pair[0] - p0.0) * nx + (pair[1] - p0.1) * ny;
        min_proj = min_proj.min(proj);
        max_proj = max_proj.max(proj);
    }
    max_proj - min_proj
}

fn make_box_letter(x: f32, y_top: f32, w: f32, h: f32, slant_deg: f32) -> Vec<Stroke> {
    let y_bot = y_top + h;
    let shift = h * slant_deg.to_radians().tan();
    vec![
        stroke(&[
            (x + shift, y_top, 0.0),
            (x, y_bot, 10.0),
            (x + w, y_bot, 20.0),
            (x + w + shift, y_top, 30.0),
            (x + shift, y_top, 40.0),
        ]),
        stroke(&[
            (x + w * 0.5 + shift * 0.8, y_top + 2.0, 50.0),
            (x + w * 0.5, y_bot, 60.0),
        ]),
    ]
}

#[test]
fn smooth_dedup_non_finite_endpoints_and_resampling() {
    assert!(smooth_stroke(&Stroke { points: Vec::new() })
        .points
        .is_empty());

    let single = stroke(&[(12.0, 34.0, 5.0)]);
    assert_eq!(smooth_stroke(&single).points, vec![pt(12.0, 34.0, 5.0)]);

    let messy = stroke(&[
        (f32::NAN, 10.0, 0.0),
        (0.0, 0.0, 1.0),
        (0.1, 0.1, 2.0),
        (0.2, 0.0, 3.0),
        (f32::INFINITY, 5.0, 4.0),
        (15.0, 0.0, 11.0),
        (30.0, 0.0, 21.0),
        (30.2, 0.0, 22.0),
    ]);
    let smoothed = smooth_stroke(&messy);
    assert!(smoothed.points.len() >= 18);
    let first = smoothed.points.first().unwrap();
    let last = smoothed.points.last().unwrap();
    assert!((first.x - 0.0).abs() < 1e-4 && (first.y - 0.0).abs() < 1e-4);
    assert!((first.t - 1.0).abs() < 1e-4);
    assert!((last.x - 30.2).abs() < 1e-4 && (last.y - 0.0).abs() < 1e-4);
    assert!((last.t - 22.0).abs() < 1e-4);

    for pair in smoothed.points.windows(2) {
        let d = (pair[1].x - pair[0].x).hypot(pair[1].y - pair[0].y);
        assert!((0.8..=2.2).contains(&d), "unexpected spacing {d}");
        assert!(pair[1].t >= pair[0].t);
        assert!(pair[0].x.is_finite() && pair[0].y.is_finite() && pair[0].t.is_finite());
    }

    let tight = stroke(&[(5.0, 5.0, 2.0), (5.2, 5.1, 8.0)]);
    let tight_s = smooth_stroke(&tight);
    assert_eq!(tight_s.points.first().unwrap().t, 2.0);
    assert_eq!(tight_s.points.last().unwrap().t, 8.0);
    assert!((tight_s.points.last().unwrap().x - 5.2).abs() < 1e-4);

    let batch = smooth_strokes(&[Stroke { points: Vec::new() }, single]);
    assert_eq!(batch.len(), 2);
    assert!(batch[0].points.is_empty());
    assert_eq!(batch[1].points.len(), 1);
}

#[test]
fn gesture_scratch_out_hit_test_and_lasso() {
    let x_h = 28.0;
    let scratch = vec![stroke(&[
        (10.0, 100.0, 0.0),
        (70.0, 104.0, 10.0),
        (12.0, 108.0, 20.0),
        (68.0, 112.0, 30.0),
        (14.0, 116.0, 40.0),
        (72.0, 120.0, 50.0),
    ])];
    let rect = detect_scratch_out(&scratch, x_h).unwrap();
    assert!((rect.x - 10.0).abs() < 1e-4);
    assert!((rect.y - 100.0).abs() < 1e-4);
    assert!((rect.w - 62.0).abs() < 1e-4);
    assert!((rect.h - 20.0).abs() < 1e-4);

    let cursive_m = vec![stroke(&[
        (10.0, 120.0, 0.0),
        (14.0, 100.0, 5.0),
        (18.0, 120.0, 10.0),
        (22.0, 100.0, 15.0),
        (26.0, 120.0, 20.0),
        (30.0, 100.0, 25.0),
        (34.0, 120.0, 30.0),
    ])];
    assert!(detect_scratch_out(&cursive_m, x_h).is_none());

    let jittery_line = vec![stroke(&[
        (10.0, 100.0, 0.0),
        (30.0, 100.0, 5.0),
        (27.0, 101.0, 7.0),
        (50.0, 100.0, 12.0),
        (47.0, 101.0, 14.0),
        (80.0, 100.0, 20.0),
    ])];
    assert!(detect_scratch_out(&jittery_line, x_h).is_none());

    let two_strokes = vec![scratch[0].clone(), scratch[0].clone()];
    assert!(detect_scratch_out(&two_strokes, x_h).is_none());

    let tall_zigzag = vec![stroke(&[
        (10.0, 50.0, 0.0),
        (70.0, 60.0, 10.0),
        (12.0, 80.0, 20.0),
        (68.0, 95.0, 30.0),
        (14.0, 110.0, 40.0),
        (72.0, 120.0, 50.0),
    ])];
    assert!(detect_scratch_out(&tall_zigzag, x_h).is_none());

    let strokes = vec![
        stroke(&[(0.0, 0.0, 0.0), (20.0, 0.0, 1.0)]),
        stroke(&[(50.0, 50.0, 0.0)]),
        stroke(&[(10.0, 10.0, 0.0), (30.0, 10.0, 1.0)]),
    ];
    assert_eq!(hit_test(&strokes, 10.0, 2.5, 3.0), vec![0]);
    assert_eq!(hit_test(&strokes, 15.0, 5.0, 5.5), vec![0, 2]);
    assert_eq!(hit_test(&strokes, 52.0, 52.0, 3.0), vec![1]);
    assert!(hit_test(&strokes, 200.0, 200.0, 5.0).is_empty());

    let poly = vec![(0.0, 0.0), (40.0, 0.0), (40.0, 40.0), (0.0, 40.0)];
    assert_eq!(lasso_select(&strokes, &poly), vec![0, 2]);
    assert!(lasso_select(&strokes, &[(0.0, 0.0), (10.0, 10.0)]).is_empty());
}

#[test]
fn calibrate_progression_and_serialization() {
    let c0 = Calibration::default_uncalibrated();
    assert_eq!(c0.x_height, 28.0);
    assert_eq!(c0.slant_deg, 0.0);
    assert_eq!(c0.word_gap, 16.8);
    assert_eq!(c0.samples, 0);

    let c1 = update_calibration(
        c0,
        MeasuredLine {
            x_height: 30.0,
            slant_deg: 6.0,
            word_gap: Some(20.0),
        },
    );
    assert_eq!(c1.samples, 1);
    assert!((c1.x_height - 30.0).abs() < 1e-4);
    assert!((c1.slant_deg - 6.0).abs() < 1e-4);
    assert!((c1.word_gap - 20.0).abs() < 1e-4);

    let c2 = update_calibration(
        c1,
        MeasuredLine {
            x_height: 36.0,
            slant_deg: 12.0,
            word_gap: Some(26.0),
        },
    );
    assert_eq!(c2.samples, 2);
    assert!((c2.x_height - 33.0).abs() < 1e-4);
    assert!((c2.slant_deg - 9.0).abs() < 1e-4);
    assert!((c2.word_gap - 23.0).abs() < 1e-4);

    let c3 = update_calibration(
        c2,
        MeasuredLine {
            x_height: 42.0,
            slant_deg: 0.0,
            word_gap: None,
        },
    );
    assert_eq!(c3.samples, 3);
    assert!((c3.x_height - 36.0).abs() < 1e-4);
    assert!((c3.slant_deg - 6.0).abs() < 1e-4);
    assert!((c3.word_gap - 23.0).abs() < 1e-4);

    let c4 = update_calibration(
        c3,
        MeasuredLine {
            x_height: 46.0,
            slant_deg: 16.0,
            word_gap: Some(33.0),
        },
    );
    assert_eq!(c4.samples, 4);
    assert!((c4.x_height - 37.0).abs() < 1e-4);
    assert!((c4.slant_deg - (0.9 * 6.0 + 0.1 * 15.0)).abs() < 1e-4);
    assert!((c4.word_gap - 24.0).abs() < 1e-4);

    let cal_json = serde_json::to_string(&c4).unwrap();
    assert!(cal_json.contains("xHeight"));
    assert!(cal_json.contains("slantDeg"));
    assert!(cal_json.contains("wordGap"));
    let parsed_camel: Calibration = serde_json::from_str(&cal_json).unwrap();
    assert_eq!(parsed_camel, c4);
    let parsed_snake: Calibration =
        serde_json::from_str(r#"{"x_height":28.0,"slant_deg":1.5,"word_gap":16.8,"samples":2}"#)
            .unwrap();
    assert_eq!(parsed_snake.x_height, 28.0);
    assert_eq!(parsed_snake.slant_deg, 1.5);
}

#[test]
fn layout_slant_sign_shear_core_zone_and_forced_breaks() {
    let baseline_y = 150.0;
    let tan12 = 12.0f32.to_radians().tan();
    let slanted = vec![
        stroke(&[(100.0 + 40.0 * tan12, 110.0, 0.0), (100.0, 150.0, 10.0)]),
        stroke(&[(130.0, 150.0, 20.0), (130.0 + 40.0 * tan12, 110.0, 30.0)]),
    ];
    let cal_uncal = Calibration::default_uncalibrated();
    let measured_slant = estimate_slant_deg(&slanted, &cal_uncal);
    assert!(
        (measured_slant - 12.0).abs() < 0.2,
        "expected +12 deg forward lean, got {measured_slant}"
    );

    let sheared = shear_strokes(&slanted, baseline_y, measured_slant);
    let post_slant = estimate_slant_deg(&sheared, &cal_uncal);
    assert!(
        post_slant.abs() < 0.2,
        "expected ~0 deg after shear, got {post_slant}"
    );
    assert!(sheared[0].points[0].x < slanted[0].points[0].x);
    assert!((sheared[0].points[1].x - 100.0).abs() < 1e-4);

    let cal_prior = Calibration {
        x_height: 28.0,
        slant_deg: 2.0,
        word_gap: 16.8,
        samples: 3,
    };
    let blended_slant = estimate_slant_deg(&slanted, &cal_prior);
    assert!((blended_slant - (0.7 * 12.0 + 0.3 * 2.0)).abs() < 0.2);

    let tiny_horiz = vec![stroke(&[(10.0, 120.0, 0.0), (60.0, 120.0, 5.0)])];
    let (_b0, h0) = estimate_core_zone(&tiny_horiz, &cal_uncal);
    assert!((h0 - 4.0).abs() < 1e-4);

    let (b_cal, h_cal) = estimate_core_zone(&tiny_horiz, &cal_prior);
    assert!((b_cal - 120.0).abs() < 1e-4);
    assert!((h_cal - 28.0).abs() < 1e-4);

    let close_words = vec![
        stroke(&[(0.0, 120.0, 0.0), (20.0, 150.0, 5.0)]),
        stroke(&[(22.0, 120.0, 10.0), (42.0, 150.0, 15.0)]),
        stroke(&[(80.0, 120.0, 20.0), (100.0, 150.0, 25.0)]),
    ];
    let (groups_no_break, gap_no_break) =
        split_words(&close_words, &close_words, 30.0, &cal_uncal, &[]);
    assert_eq!(groups_no_break.len(), 2);
    assert!((gap_no_break.unwrap() - 38.0).abs() < 1e-4);

    let (groups_with_break, _) = split_words(&close_words, &close_words, 30.0, &cal_uncal, &[1]);
    assert_eq!(groups_with_break.len(), 3);
}

#[test]
fn normalize_join_split_and_constant_stroke_width() {
    let cal = Calibration::default_uncalibrated();
    let params = LayoutParams {
        rule_spacing: 28.0,
        level: SizeLevel::Body,
        stroke_width: 2.5,
        slant_correction: true,
    };

    assert!(matches!(
        normalize_line(&[], &cal, &params),
        CommitResult::Empty
    ));

    let scratch = vec![stroke(&[
        (10.0, 100.0, 0.0),
        (70.0, 103.0, 10.0),
        (12.0, 106.0, 20.0),
        (68.0, 109.0, 30.0),
        (14.0, 112.0, 40.0),
        (72.0, 115.0, 50.0),
    ])];
    assert!(matches!(
        normalize_line(&scratch, &cal, &params),
        CommitResult::ScratchOut { .. }
    ));

    let mut line_strokes = make_box_letter(40.0, 110.0, 20.0, 40.0, 12.0);
    line_strokes.extend(make_box_letter(120.0, 110.0, 22.0, 40.0, 12.0));
    let (res, updated_cal) = normalize_line_with_breaks(&line_strokes, &[], &cal, &params);
    let words = match res {
        CommitResult::Words(w) => w,
        other => panic!("expected Words, got {other:?}"),
    };
    assert_eq!(words.len(), 2);
    assert!(updated_cal.is_some());
    assert_eq!(updated_cal.unwrap().samples, 1);

    for word in &words {
        let min_x = word
            .strokes
            .iter()
            .flat_map(|s| s.points.iter())
            .map(|p| p.x)
            .fold(f32::INFINITY, f32::min);
        assert!(min_x.abs() < 1e-4);
        assert!(word.width > 0.0);
        assert!(word.height >= 1.0);
        assert!(word.baseline >= 0.0);
    }

    let joined = join_words(&words, 14.0).unwrap();
    assert!((joined.width - (words[0].width + 14.0 + words[1].width)).abs() < 1e-3);

    let split = split_word(&joined);
    assert_eq!(split.len(), 2);
    assert!((split[0].width - words[0].width).abs() < 1e-3);
    assert!((split[1].width - words[1].width).abs() < 1e-3);

    let horizontal_test = vec![stroke(&[(10.0, 120.0, 0.0), (110.0, 120.0, 10.0)])];
    for level in [
        SizeLevel::Small,
        SizeLevel::Body,
        SizeLevel::SubHeading,
        SizeLevel::Heading,
    ] {
        let p = LayoutParams {
            rule_spacing: 28.0,
            level,
            stroke_width: 3.2,
            slant_correction: false,
        };
        let CommitResult::Words(norm_words) = normalize_line(&horizontal_test, &cal, &p) else {
            panic!("expected Words");
        };
        let verts = tessellate(&norm_words[0].strokes, p.stroke_width).unwrap();
        let thick = perpendicular_thickness(&verts, (0.0, 0.0), (norm_words[0].width, 0.0));
        assert!((thick - 3.2).abs() <= 0.05);
        let svg = outline_path(&norm_words[0].strokes, p.stroke_width).unwrap();
        let svg_verts = parse_svg_vertices(&svg);
        let svg_thick = perpendicular_thickness(&svg_verts, (0.0, 0.0), (norm_words[0].width, 0.0));
        assert!((svg_thick - 3.2).abs() <= 0.05);
    }
}

#[test]
fn synthetic_fixtures_accuracy_word_count_and_ws07() {
    let cal = Calibration::default_uncalibrated();
    let rule_spacing = 28.0;
    let stroke_width = 2.0;

    for idx in 1..=20 {
        let (fixture, strokes) = load_fixture(idx);
        let expected_words = fixture.text.split_whitespace().count();
        let params = LayoutParams {
            rule_spacing,
            level: fixture.level,
            stroke_width,
            slant_correction: true,
        };

        let (result, updated) = normalize_line_with_breaks(&strokes, &[], &cal, &params);
        let words = match result {
            CommitResult::Words(w) => w,
            other => panic!("fixture {} expected Words, got {:?}", fixture.id, other),
        };
        assert!(updated.is_some());
        assert_eq!(
            words.len(),
            expected_words,
            "fixture {} ('{}') word count mismatch: got {}, expected {}",
            fixture.id,
            fixture.text,
            words.len(),
            expected_words
        );

        let all_word_strokes: Vec<Stroke> = words.iter().flat_map(|w| w.strokes.clone()).collect();
        let (_base_post, h_post) = measure_core_band_raw(&all_word_strokes);
        let target_h = size_level_factor(fixture.level) * rule_spacing;
        let rel_err = (h_post - target_h).abs() / target_h;
        assert!(
            rel_err <= 0.10,
            "fixture {} ({:?}) x-height out of +-10%: got {h_post:.2}, target {target_h:.2} (err={:.1}%)",
            fixture.id,
            fixture.level,
            rel_err * 100.0
        );

        for word in &words {
            let encoded = encode_strokes(&word.strokes);
            let decoded = decode_strokes(&encoded).unwrap();
            assert_eq!(decoded.len(), word.strokes.len());
            let svg = outline_path(&word.strokes, stroke_width).unwrap();
            assert!(!svg.is_empty());
        }
    }
}

#[test]
fn performance_nf02_and_nf03_budgets() {
    let (_f1, s1) = load_fixture(11);
    let (_f2, s2) = load_fixture(12);
    let mut twelve_words = s1;
    let max_x_1 = twelve_words
        .iter()
        .flat_map(|s| s.points.iter())
        .map(|p| p.x)
        .fold(f32::NEG_INFINITY, f32::max);
    for st in s2 {
        twelve_words.push(Stroke {
            points: st
                .points
                .into_iter()
                .map(|p| pt(p.x + max_x_1 + 120.0, p.y, p.t + 5000.0))
                .collect(),
        });
    }

    let cal = Calibration::default_uncalibrated();
    let params = LayoutParams {
        rule_spacing: 28.0,
        level: SizeLevel::Body,
        stroke_width: 1.8,
        slant_correction: true,
    };

    let t0 = Instant::now();
    let CommitResult::Words(words) = normalize_line(&twelve_words, &cal, &params) else {
        panic!("expected Words");
    };
    let elapsed_norm = t0.elapsed();
    assert_eq!(words.len(), 12);

    let encoded_samples: Vec<Vec<u8>> = words.iter().map(|w| encode_strokes(&w.strokes)).collect();
    let mut five_hundred: Vec<Vec<u8>> = Vec::with_capacity(500);
    for i in 0..500 {
        five_hundred.push(encoded_samples[i % encoded_samples.len()].clone());
    }

    let t1 = Instant::now();
    for blob in &five_hundred {
        let dec = decode_strokes(blob).unwrap();
        let svg = outline_path(&dec, 1.8).unwrap();
        assert!(!svg.is_empty());
    }
    let elapsed_open = t1.elapsed();

    #[cfg(not(debug_assertions))]
    {
        assert!(
            elapsed_norm.as_secs_f64() * 1000.0 < 5.0,
            "NF-02 normalize_line 12 words took {:?}",
            elapsed_norm
        );
        assert!(
            elapsed_open.as_secs_f64() * 1000.0 < 100.0,
            "NF-03 500 words decode+outline took {:?}",
            elapsed_open
        );
    }
    #[cfg(debug_assertions)]
    {
        assert!(
            elapsed_norm.as_secs_f64() * 1000.0 < 30.0,
            "NF-02 debug sanity took {:?}",
            elapsed_norm
        );
        assert!(
            elapsed_open.as_secs_f64() * 1000.0 < 1000.0,
            "NF-03 debug sanity took {:?}",
            elapsed_open
        );
    }
}

proptest! {
    #[test]
    fn normalize_never_produces_nan_or_empty_on_valid_input(
        raw_strokes in prop::collection::vec(
            prop::collection::vec(
                (10.0f32..400.0f32, 80.0f32..160.0f32, 0.0f32..5000.0f32),
                2..24,
            ),
            2..8,
        )
    ) {
        let strokes: Vec<Stroke> = raw_strokes
            .into_iter()
            .map(|pts| stroke(&pts))
            .collect();
        let cal = Calibration::default_uncalibrated();
        let params = LayoutParams {
            rule_spacing: 28.0,
            level: SizeLevel::Body,
            stroke_width: 1.8,
            slant_correction: true,
        };
        let res = normalize_line(&strokes, &cal, &params);
        let words = match res {
            CommitResult::Words(w) => w,
            other => {
                return Err(TestCaseError::fail(format!(
                    "expected Words for multi-stroke input, got {other:?}"
                )));
            }
        };
        prop_assert!(!words.is_empty());
        for w in &words {
            prop_assert!(w.width.is_finite() && w.width >= 0.0);
            prop_assert!(w.height.is_finite() && w.height >= 1.0);
            prop_assert!(w.baseline.is_finite() && w.baseline >= 0.0);
            for s in &w.strokes {
                for p in &s.points {
                    prop_assert!(p.x.is_finite() && p.y.is_finite() && p.t.is_finite());
                    prop_assert!(p.x >= -1e-4);
                }
            }
        }
    }
}
