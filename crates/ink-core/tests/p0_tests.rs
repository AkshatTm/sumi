use ink_core::codec::{decode_strokes, encode_strokes};
use ink_core::tessellate::{outline_path, tessellate};
use ink_core::{FixtureLine, InkCoreError, Point, SizeLevel, Stroke};
use miniz_oxide::deflate::compress_to_vec;
use proptest::prelude::*;
use std::collections::HashSet;
use std::fs;
use std::path::Path;

fn make_point(x: f32, y: f32, t: f32) -> Point {
    Point { x, y, t }
}

fn make_stroke(coords: &[(f32, f32, f32)]) -> Stroke {
    Stroke {
        points: coords
            .iter()
            .map(|&(x, y, t)| make_point(x, y, t))
            .collect(),
    }
}

fn bbox_of_flat_vertices(verts: &[f32]) -> (f32, f32, f32, f32) {
    let mut min_x = f32::INFINITY;
    let mut max_x = f32::NEG_INFINITY;
    let mut min_y = f32::INFINITY;
    let mut max_y = f32::NEG_INFINITY;
    let (pairs, _) = verts.as_chunks::<2>();
    for pair in pairs {
        let x = pair[0];
        let y = pair[1];
        min_x = min_x.min(x);
        max_x = max_x.max(x);
        min_y = min_y.min(y);
        max_y = max_y.max(y);
    }
    (min_x, max_x, min_y, max_y)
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
        let vx = pair[0] - p0.0;
        let vy = pair[1] - p0.1;
        let proj = vx * nx + vy * ny;
        min_proj = min_proj.min(proj);
        max_proj = max_proj.max(proj);
    }
    max_proj - min_proj
}

fn parse_svg_path_vertices(d: &str) -> Vec<f32> {
    let mut coords = Vec::new();
    for token in d.split_whitespace() {
        if matches!(token, "M" | "L" | "Z") {
            continue;
        }
        let parsed: f32 = token.parse().unwrap();
        assert!(parsed.is_finite());
        coords.push(parsed);
    }
    assert_eq!(coords.len() % 6, 0);
    coords
}

#[test]
fn codec_empty_and_edge_cases_round_trip() {
    let empty: Vec<Stroke> = Vec::new();
    let encoded_empty = encode_strokes(&empty);
    let decoded_empty = decode_strokes(&encoded_empty).unwrap();
    assert!(decoded_empty.is_empty());

    let strokes = vec![
        Stroke { points: Vec::new() },
        make_stroke(&[(42.34, -18.67, 12.5)]),
        make_stroke(&[
            (0.0, 0.0, 0.0),
            (12.34, 56.78, 4.2),
            (-100.05, 250.94, 9.8),
            (-100.05, 250.94, 14.0),
        ]),
    ];
    let bytes = encode_strokes(&strokes);
    let decoded = decode_strokes(&bytes).unwrap();
    assert_eq!(decoded.len(), strokes.len());
    for (orig, dec) in strokes.iter().zip(decoded.iter()) {
        assert_eq!(dec.points.len(), orig.points.len());
        for (op, dp) in orig.points.iter().zip(dec.points.iter()) {
            assert_eq!(dp.t, 0.0);
            assert!((dp.x - op.x).abs() <= 0.11);
            assert!((dp.y - op.y).abs() <= 0.11);
        }
    }
}

#[test]
fn codec_rejects_corrupt_payloads() {
    assert!(matches!(
        decode_strokes(&[]),
        Err(InkCoreError::CodecDecodeFailed)
    ));
    assert!(matches!(
        decode_strokes(&[0xff, 0x00, 0xde, 0xad]),
        Err(InkCoreError::CodecDecodeFailed)
    ));

    let valid = encode_strokes(&[make_stroke(&[(1.0, 2.0, 0.0), (3.0, 4.0, 1.0)])]);
    let truncated = &valid[..valid.len() - 1];
    assert!(matches!(
        decode_strokes(truncated),
        Err(InkCoreError::CodecDecodeFailed)
    ));

    let huge_count = compress_to_vec(&[0xff, 0xff, 0xff, 0xff, 0x0f], 6);
    assert!(matches!(
        decode_strokes(&huge_count),
        Err(InkCoreError::CodecDecodeFailed)
    ));

    let trailing_bytes = compress_to_vec(&[0x00, 0x01], 6);
    assert!(matches!(
        decode_strokes(&trailing_bytes),
        Err(InkCoreError::CodecDecodeFailed)
    ));
}

proptest! {
    #[test]
    fn codec_proptest_round_trip(
        raw_strokes in prop::collection::vec(
            prop::collection::vec(
                (-10_000.0f32..10_000.0f32, -10_000.0f32..10_000.0f32, 0.0f32..100_000.0f32),
                0..64,
            ),
            0..16,
        )
    ) {
        let strokes: Vec<Stroke> = raw_strokes
            .into_iter()
            .map(|pts| make_stroke(&pts))
            .collect();
        let encoded = encode_strokes(&strokes);
        let decoded = decode_strokes(&encoded).unwrap();
        prop_assert_eq!(decoded.len(), strokes.len());
        for (orig, dec) in strokes.iter().zip(decoded.iter()) {
            prop_assert_eq!(dec.points.len(), orig.points.len());
            for (op, dp) in orig.points.iter().zip(dec.points.iter()) {
                prop_assert_eq!(dp.t, 0.0);
                prop_assert!((dp.x - op.x).abs() <= 0.11);
                prop_assert!((dp.y - op.y).abs() <= 0.11);
            }
        }
    }
}

#[test]
fn tessellate_and_outline_validate_inputs() {
    let sample = vec![make_stroke(&[(0.0, 0.0, 0.0), (10.0, 0.0, 1.0)])];
    for bad_width in [0.0, -1.5, f32::NAN, f32::INFINITY, f32::NEG_INFINITY] {
        assert!(matches!(
            tessellate(&sample, bad_width),
            Err(InkCoreError::InvalidStrokeWidth(_))
        ));
        assert!(matches!(
            outline_path(&sample, bad_width),
            Err(InkCoreError::InvalidStrokeWidth(_))
        ));
    }

    let bad_points = vec![make_stroke(&[(0.0, f32::NAN, 0.0), (10.0, 0.0, 1.0)])];
    assert!(matches!(
        tessellate(&bad_points, 2.0),
        Err(InkCoreError::TessellationFailed)
    ));
    assert!(matches!(
        outline_path(&bad_points, 2.0),
        Err(InkCoreError::TessellationFailed)
    ));
}

#[test]
fn tessellate_empty_and_single_point_tap() {
    assert!(tessellate(&[], 2.0).unwrap().is_empty());
    assert!(outline_path(&[], 2.0).unwrap().is_empty());
    assert!(tessellate(&[Stroke { points: Vec::new() }], 2.0)
        .unwrap()
        .is_empty());
    assert!(outline_path(&[Stroke { points: Vec::new() }], 2.0)
        .unwrap()
        .is_empty());

    let tap = vec![make_stroke(&[(50.0, 80.0, 0.0)])];
    let verts = tessellate(&tap, 4.0).unwrap();
    assert!(verts.len() >= 6);
    assert_eq!(verts.len() % 6, 0);
    let (min_x, max_x, min_y, max_y) = bbox_of_flat_vertices(&verts);
    assert!((min_x - 48.0).abs() <= 0.2);
    assert!((max_x - 52.01).abs() <= 0.2);
    assert!((min_y - 78.0).abs() <= 0.2);
    assert!((max_y - 82.0).abs() <= 0.2);

    let same_twice = vec![make_stroke(&[(50.0, 80.0, 0.0), (50.0, 80.0, 5.0)])];
    let verts2 = tessellate(&same_twice, 4.0).unwrap();
    assert_eq!(verts2.len(), verts.len());

    let svg = outline_path(&tap, 4.0).unwrap();
    assert!(svg.starts_with("M "));
    assert!(svg.contains(" L "));
    assert!(svg.ends_with('Z'));
    assert!(!svg.contains("-0.00"));
    let parsed = parse_svg_path_vertices(&svg);
    assert_eq!(parsed.len(), verts.len());
}

#[test]
fn ws07_constant_stroke_width_invariant_across_5x_geometry_scale() {
    let width = 3.5;

    let h_1x = vec![make_stroke(&[(0.0, 0.0, 0.0), (100.0, 0.0, 10.0)])];
    let h_5x = vec![make_stroke(&[(0.0, 0.0, 0.0), (500.0, 0.0, 10.0)])];
    let v_h_1x = tessellate(&h_1x, width).unwrap();
    let v_h_5x = tessellate(&h_5x, width).unwrap();
    let (_, _, min_y1, max_y1) = bbox_of_flat_vertices(&v_h_1x);
    let (_, _, min_y5, max_y5) = bbox_of_flat_vertices(&v_h_5x);
    let thick_1x = max_y1 - min_y1;
    let thick_5x = max_y5 - min_y5;
    assert!((thick_1x - width).abs() <= 0.05);
    assert!((thick_5x - width).abs() <= 0.05);
    assert!((thick_1x - thick_5x).abs() <= 0.01);

    let svg_h_1x = outline_path(&h_1x, width).unwrap();
    let svg_h_5x = outline_path(&h_5x, width).unwrap();
    let p_h_1x = parse_svg_path_vertices(&svg_h_1x);
    let p_h_5x = parse_svg_path_vertices(&svg_h_5x);
    let (_, _, smin1, smax1) = bbox_of_flat_vertices(&p_h_1x);
    let (_, _, smin5, smax5) = bbox_of_flat_vertices(&p_h_5x);
    assert!(((smax1 - smin1) - width).abs() <= 0.05);
    assert!(((smax5 - smin5) - width).abs() <= 0.05);
    assert!(((smax1 - smin1) - (smax5 - smin5)).abs() <= 0.02);

    let d_1x = vec![make_stroke(&[(10.0, 20.0, 0.0), (90.0, 80.0, 10.0)])];
    let d_5x = vec![make_stroke(&[(50.0, 100.0, 0.0), (450.0, 400.0, 10.0)])];
    let v_d_1x = tessellate(&d_1x, width).unwrap();
    let v_d_5x = tessellate(&d_5x, width).unwrap();
    let d_thick_1x = perpendicular_thickness(&v_d_1x, (10.0, 20.0), (90.0, 80.0));
    let d_thick_5x = perpendicular_thickness(&v_d_5x, (50.0, 100.0), (450.0, 400.0));
    assert!((d_thick_1x - width).abs() <= 0.05);
    assert!((d_thick_5x - width).abs() <= 0.05);
    assert!((d_thick_1x - d_thick_5x).abs() <= 0.02);
}

#[test]
fn synthetic_fixtures_validate_schema_and_pipeline() {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("fixtures/synthetic");
    let mut seen_levels = HashSet::new();
    for idx in 1..=20 {
        let filename = format!("line-{idx:02}.json");
        let path = dir.join(&filename);
        let raw = fs::read_to_string(&path).unwrap();
        let fixture: FixtureLine = serde_json::from_str(&raw).unwrap();
        assert_eq!(fixture.id, format!("line-{idx:02}"));
        assert!(!fixture.text.trim().is_empty());
        assert!(!fixture.strokes.is_empty());

        let level_tag = match fixture.level {
            SizeLevel::Small => "Small",
            SizeLevel::Body => "Body",
            SizeLevel::SubHeading => "SubHeading",
            SizeLevel::Heading => "Heading",
        };
        seen_levels.insert(level_tag);

        let mut prev_t = -1.0f32;
        let strokes: Vec<Stroke> = fixture
            .strokes
            .iter()
            .map(|raw_stroke| {
                assert!(!raw_stroke.is_empty());
                let points = raw_stroke
                    .iter()
                    .map(|&[x, y, t]| {
                        assert!(x.is_finite() && y.is_finite() && t.is_finite());
                        assert!(t > prev_t);
                        prev_t = t;
                        Point { x, y, t }
                    })
                    .collect();
                Stroke { points }
            })
            .collect();

        let verts = tessellate(&strokes, 1.8).unwrap();
        assert!(!verts.is_empty());
        assert_eq!(verts.len() % 6, 0);

        let svg = outline_path(&strokes, 1.8).unwrap();
        assert!(!svg.is_empty());

        let encoded = encode_strokes(&strokes);
        let decoded = decode_strokes(&encoded).unwrap();
        assert_eq!(decoded.len(), strokes.len());
        for (orig, dec) in strokes.iter().zip(decoded.iter()) {
            assert_eq!(dec.points.len(), orig.points.len());
            for (op, dp) in orig.points.iter().zip(dec.points.iter()) {
                assert_eq!(dp.t, 0.0);
                assert!((dp.x - op.x).abs() <= 0.11);
                assert!((dp.y - op.y).abs() <= 0.11);
            }
        }
    }
    assert_eq!(seen_levels.len(), 4);
}
