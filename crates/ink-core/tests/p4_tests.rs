use ink_core::tessellate::{outline_path, tessellate};
use ink_core::{detect_shape, Point, ShapeKind, Stroke};
use proptest::prelude::*;
use std::f32::consts::TAU;

fn pt(x: f32, y: f32, t: f32) -> Point {
    Point { x, y, t }
}

fn stroke_from_xy(coords: &[(f32, f32)], dt: f32) -> Stroke {
    Stroke {
        points: coords
            .iter()
            .enumerate()
            .map(|(i, &(x, y))| pt(x, y, (i as f32) * dt))
            .collect(),
    }
}

fn sample_segment(
    a: (f32, f32),
    b: (f32, f32),
    steps: usize,
    jitter_amp: f32,
    phase: f32,
) -> Vec<(f32, f32)> {
    let dx = b.0 - a.0;
    let dy = b.1 - a.1;
    let len = dx.hypot(dy).max(1e-4);
    let nx = -dy / len;
    let ny = dx / len;
    (0..=steps)
        .map(|i| {
            let u = (i as f32) / (steps as f32);
            let env = (u * std::f32::consts::PI).sin();
            let jitter = jitter_amp * env * (u * 13.0 + phase).sin();
            (a.0 + dx * u + nx * jitter, a.1 + dy * u + ny * jitter)
        })
        .collect()
}

fn append_dwell(coords: &mut Vec<(f32, f32)>, count: usize) {
    if let Some(&(ex, ey)) = coords.last() {
        for i in 0..count {
            let a = (i as f32) * 1.7;
            coords.push((ex + 0.6 * a.cos(), ey + 0.6 * a.sin()));
        }
    }
}

fn dist_pt(a: Point, b: Point) -> f32 {
    (b.x - a.x).hypot(b.y - a.y)
}

fn dist_to_seg(px: f32, py: f32, ax: f32, ay: f32, bx: f32, by: f32) -> f32 {
    let dx = bx - ax;
    let dy = by - ay;
    let len_sq = dx * dx + dy * dy;
    if len_sq <= 1e-8 {
        return (px - ax).hypot(py - ay);
    }
    let u = (((px - ax) * dx + (py - ay) * dy) / len_sq).clamp(0.0, 1.0);
    (px - (ax + u * dx)).hypot(py - (ay + u * dy))
}

#[test]
fn hold_duration_and_degenerate_inputs_rejected() {
    let line = stroke_from_xy(&sample_segment((0.0, 0.0), (120.0, 0.0), 20, 0.0, 0.0), 8.0);
    assert!(detect_shape(&line, 0.0).is_none());
    assert!(detect_shape(&line, 399.9).is_none());
    assert!(detect_shape(&line, -100.0).is_none());
    assert!(detect_shape(&line, f32::NAN).is_none());
    assert!(detect_shape(&line, f32::INFINITY).is_none());
    assert!(detect_shape(&line, f32::NEG_INFINITY).is_none());
    assert!(detect_shape(&line, 400.0).is_some());

    assert!(detect_shape(&Stroke { points: Vec::new() }, 500.0).is_none());
    assert!(detect_shape(&stroke_from_xy(&[(10.0, 10.0)], 5.0), 500.0).is_none());
    assert!(detect_shape(&stroke_from_xy(&[(0.0, 0.0), (100.0, 0.0)], 5.0), 500.0).is_none());

    let too_short = stroke_from_xy(&[(0.0, 0.0), (5.0, 0.0), (10.0, 0.0)], 5.0);
    assert!(detect_shape(&too_short, 500.0).is_none());

    let mostly_nan = Stroke {
        points: vec![
            pt(0.0, 0.0, 0.0),
            pt(f32::NAN, 1.0, 5.0),
            pt(50.0, 0.0, 10.0),
            pt(f32::INFINITY, 0.0, 15.0),
        ],
    };
    assert!(detect_shape(&mostly_nan, 500.0).is_none());
}

#[test]
fn detects_straight_and_jittered_lines() {
    let diag = sample_segment((20.0, 40.0), (180.0, 130.0), 32, 2.0, 0.4);
    let mut diag_with_dwell = diag.clone();
    append_dwell(&mut diag_with_dwell, 15);
    let stroke = stroke_from_xy(&diag_with_dwell, 6.0);

    let (kind, out) = detect_shape(&stroke, 450.0).expect("expected Line");
    assert_eq!(kind, ShapeKind::Line);
    assert!(out.points.len() >= 10);
    let first = out.points.first().unwrap();
    let last = out.points.last().unwrap();
    assert!((first.x - 20.0).abs() < 1e-3 && (first.y - 40.0).abs() < 1e-3);
    let expected_end = diag_with_dwell.last().unwrap();
    assert!((last.x - expected_end.0).abs() < 1e-3 && (last.y - expected_end.1).abs() < 1e-3);
    for p in &out.points {
        let d = dist_to_seg(p.x, p.y, first.x, first.y, last.x, last.y);
        assert!(d < 1e-3, "non-collinear point deviation {d}");
    }

    let curved_arc: Vec<(f32, f32)> = (0..=24)
        .map(|i| {
            let u = (i as f32) / 24.0;
            (u * 120.0, 28.0 * (u * std::f32::consts::PI).sin())
        })
        .collect();
    assert!(detect_shape(&stroke_from_xy(&curved_arc, 5.0), 500.0).is_none());

    let scratch_out = stroke_from_xy(
        &[
            (0.0, 0.0),
            (90.0, 1.0),
            (10.0, -1.0),
            (85.0, 0.5),
            (15.0, -0.5),
            (100.0, 0.0),
        ],
        5.0,
    );
    assert!(detect_shape(&scratch_out, 500.0).is_none());
}

#[test]
fn detects_two_wing_and_one_barb_arrows_with_jitter() {
    let mut two_wing = sample_segment((20.0, 100.0), (140.0, 100.0), 24, 1.5, 0.2);
    two_wing.extend_from_slice(&sample_segment((140.0, 100.0), (118.0, 84.0), 6, 0.8, 1.0)[1..]);
    two_wing.extend_from_slice(&sample_segment((118.0, 84.0), (140.0, 100.0), 6, 0.8, 1.7)[1..]);
    two_wing.extend_from_slice(&sample_segment((140.0, 100.0), (118.0, 116.0), 6, 0.8, 2.3)[1..]);
    append_dwell(&mut two_wing, 12);

    let (kind, out) = detect_shape(&stroke_from_xy(&two_wing, 5.0), 420.0).expect("expected Arrow");
    assert_eq!(kind, ShapeKind::Arrow);
    assert!(out.points.len() >= 20);
    assert!(tessellate(std::slice::from_ref(&out), 2.0).is_ok());
    assert!(outline_path(&[out], 2.0).is_ok());

    let diag_shaft = sample_segment((10.0, 120.0), (110.0, 20.0), 22, 1.2, 0.5);
    let tip = (110.0f32, 20.0f32);
    let rev = (-1.0f32 / 2.0f32.sqrt(), 1.0f32 / 2.0f32.sqrt());
    let perp = (-rev.1, rev.0);
    let w_len = 28.0f32;
    let ang = 32.0f32.to_radians();
    let w1 = (
        tip.0 + w_len * (ang.cos() * rev.0 + ang.sin() * perp.0),
        tip.1 + w_len * (ang.cos() * rev.1 + ang.sin() * perp.1),
    );
    let w2 = (
        tip.0 + w_len * (ang.cos() * rev.0 - ang.sin() * perp.0),
        tip.1 + w_len * (ang.cos() * rev.1 - ang.sin() * perp.1),
    );
    let mut continuous_v = diag_shaft;
    continuous_v.extend_from_slice(&sample_segment(tip, w1, 6, 0.6, 0.9)[1..]);
    continuous_v.extend_from_slice(&sample_segment(w1, w2, 8, 0.6, 1.4)[1..]);
    let (kind_v, _) = detect_shape(&stroke_from_xy(&continuous_v, 5.0), 500.0)
        .expect("expected diagonal V Arrow");
    assert_eq!(kind_v, ShapeKind::Arrow);

    let mut one_barb = sample_segment((0.0, 0.0), (100.0, 0.0), 20, 1.0, 0.1);
    one_barb.extend_from_slice(&sample_segment((100.0, 0.0), (78.0, 15.0), 6, 0.4, 0.8)[1..]);
    let (kind_1b, out_1b) =
        detect_shape(&stroke_from_xy(&one_barb, 5.0), 450.0).expect("expected 1-barb Arrow");
    assert_eq!(kind_1b, ShapeKind::Arrow);
    assert!(out_1b.points.iter().any(|p| p.y < -5.0));
    assert!(out_1b.points.iter().any(|p| p.y > 5.0));

    let mut l_corner = sample_segment((0.0, 0.0), (100.0, 0.0), 15, 0.0, 0.0);
    l_corner.extend_from_slice(&sample_segment((100.0, 0.0), (100.0, 35.0), 8, 0.0, 0.0)[1..]);
    assert!(detect_shape(&stroke_from_xy(&l_corner, 5.0), 500.0).is_none());

    let mut lollipop = sample_segment((0.0, 50.0), (80.0, 50.0), 16, 0.0, 0.0);
    for i in 0..=24 {
        let a = std::f32::consts::PI + (i as f32) / 24.0 * TAU;
        lollipop.push((96.0 + 16.0 * a.cos(), 50.0 + 16.0 * a.sin()));
    }
    assert!(detect_shape(&stroke_from_xy(&lollipop, 5.0), 500.0).is_none());

    let mut small_arrow = sample_segment((0.0, 0.0), (22.0, 0.0), 8, 0.2, 0.1);
    small_arrow.extend_from_slice(&sample_segment((22.0, 0.0), (15.0, -5.0), 4, 0.1, 0.4)[1..]);
    small_arrow.extend_from_slice(&sample_segment((15.0, -5.0), (22.0, 0.0), 4, 0.1, 0.7)[1..]);
    small_arrow.extend_from_slice(&sample_segment((22.0, 0.0), (15.0, 5.0), 4, 0.1, 1.0)[1..]);
    let (kind_sm, _) =
        detect_shape(&stroke_from_xy(&small_arrow, 5.0), 450.0).expect("expected small Arrow");
    assert_eq!(kind_sm, ShapeKind::Arrow);

    let mut up_arrow = sample_segment((100.0, 150.0), (100.0, 40.0), 20, 1.0, 0.2);
    up_arrow.extend_from_slice(&sample_segment((100.0, 40.0), (86.0, 62.0), 6, 0.4, 0.6)[1..]);
    up_arrow.extend_from_slice(&sample_segment((86.0, 62.0), (100.0, 40.0), 6, 0.4, 0.9)[1..]);
    up_arrow.extend_from_slice(&sample_segment((100.0, 40.0), (114.0, 62.0), 6, 0.4, 1.1)[1..]);
    let (kind_up, _) =
        detect_shape(&stroke_from_xy(&up_arrow, 5.0), 450.0).expect("expected upward Arrow");
    assert_eq!(kind_up, ShapeKind::Arrow);
}

#[test]
fn detects_axis_aligned_jittered_and_rotated_rectangles() {
    let mut rect_mid = sample_segment((60.0, 20.0), (140.0, 22.0), 14, 2.0, 0.1);
    rect_mid.extend_from_slice(&sample_segment((140.0, 22.0), (138.0, 102.0), 14, 2.0, 0.8)[1..]);
    rect_mid.extend_from_slice(&sample_segment((138.0, 102.0), (18.0, 100.0), 18, 2.0, 1.5)[1..]);
    rect_mid.extend_from_slice(&sample_segment((18.0, 100.0), (20.0, 20.0), 14, 2.0, 2.2)[1..]);
    rect_mid.extend_from_slice(&sample_segment((20.0, 20.0), (54.0, 20.5), 8, 1.0, 2.9)[1..]);
    append_dwell(&mut rect_mid, 14);

    let (kind, out) = detect_shape(&stroke_from_xy(&rect_mid, 5.0), 480.0).expect("expected Rect");
    assert_eq!(kind, ShapeKind::Rect);
    assert!(out.points.len() >= 20);
    assert!(dist_pt(*out.points.first().unwrap(), *out.points.last().unwrap()) < 1e-3);
    assert!(outline_path(&[out], 2.0).is_ok());

    let theta = 32.0f32.to_radians();
    let rot = |(x, y): (f32, f32)| -> (f32, f32) {
        (
            200.0 + x * theta.cos() - y * theta.sin(),
            150.0 + x * theta.sin() + y * theta.cos(),
        )
    };
    let c = [
        rot((-60.0, -35.0)),
        rot((60.0, -35.0)),
        rot((60.0, 35.0)),
        rot((-60.0, 35.0)),
    ];
    let mut rot_rect = sample_segment(c[0], c[1], 16, 1.5, 0.3);
    rot_rect.extend_from_slice(&sample_segment(c[1], c[2], 12, 1.5, 0.9)[1..]);
    rot_rect.extend_from_slice(&sample_segment(c[2], c[3], 16, 1.5, 1.5)[1..]);
    rot_rect.extend_from_slice(&sample_segment(c[3], c[0], 12, 1.5, 2.1)[1..]);
    let (kind_rot, out_rot) =
        detect_shape(&stroke_from_xy(&rot_rect, 5.0), 500.0).expect("expected rotated Rect");
    assert_eq!(kind_rot, ShapeKind::Rect);
    assert!(
        dist_pt(
            *out_rot.points.first().unwrap(),
            *out_rot.points.last().unwrap()
        ) < 1e-3
    );

    let mut triangle = sample_segment((0.0, 100.0), (100.0, 100.0), 16, 0.5, 0.1);
    triangle.extend_from_slice(&sample_segment((100.0, 100.0), (50.0, 13.4), 16, 0.5, 0.7)[1..]);
    triangle.extend_from_slice(&sample_segment((50.0, 13.4), (0.0, 100.0), 16, 0.5, 1.3)[1..]);
    assert!(detect_shape(&stroke_from_xy(&triangle, 5.0), 500.0).is_none());

    let mut skewed_para = sample_segment((40.0, 0.0), (140.0, 0.0), 16, 0.0, 0.0);
    skewed_para.extend_from_slice(&sample_segment((140.0, 0.0), (100.0, 69.3), 14, 0.0, 0.0)[1..]);
    skewed_para.extend_from_slice(&sample_segment((100.0, 69.3), (0.0, 69.3), 16, 0.0, 0.0)[1..]);
    skewed_para.extend_from_slice(&sample_segment((0.0, 69.3), (40.0, 0.0), 14, 0.0, 0.0)[1..]);
    assert!(detect_shape(&stroke_from_xy(&skewed_para, 5.0), 500.0).is_none());

    let t14 = 14.8f32.to_radians();
    let rot14 = |(x, y): (f32, f32)| -> (f32, f32) {
        (
            150.0 + x * t14.cos() - y * t14.sin(),
            150.0 + x * t14.sin() + y * t14.cos(),
        )
    };
    let s14 = [
        rot14((-15.0, -58.0)),
        rot14((15.0, -58.0)),
        rot14((15.0, 58.0)),
        rot14((-15.0, 58.0)),
    ];
    let mut skinny_tilted = sample_segment(s14[0], s14[1], 8, 0.0, 0.0);
    skinny_tilted.extend_from_slice(&sample_segment(s14[1], s14[2], 24, 0.0, 0.0)[1..]);
    skinny_tilted.extend_from_slice(&sample_segment(s14[2], s14[3], 8, 0.0, 0.0)[1..]);
    skinny_tilted.extend_from_slice(&sample_segment(s14[3], s14[0], 24, 0.0, 0.0)[1..]);
    let (kind_skinny, out_skinny) = detect_shape(&stroke_from_xy(&skinny_tilted, 5.0), 450.0)
        .expect("expected tilted skinny Rect");
    assert_eq!(kind_skinny, ShapeKind::Rect);
    let mut min_x = f32::INFINITY;
    let mut max_x = f32::NEG_INFINITY;
    for p in &out_skinny.points {
        min_x = min_x.min(p.x);
        max_x = max_x.max(p.x);
    }
    assert!(max_x - min_x > 40.0);
}

#[test]
fn detects_circles_and_ellipses_with_jitter() {
    let mut circle: Vec<(f32, f32)> = (0..46)
        .map(|i| {
            let a = (i as f32) / 48.0 * TAU;
            let wobble = 2.0 * (a * 5.0).sin();
            (
                150.0 + (60.0 + wobble) * a.cos(),
                120.0 + (60.0 + wobble) * a.sin(),
            )
        })
        .collect();
    append_dwell(&mut circle, 16);

    let (kind, out) = detect_shape(&stroke_from_xy(&circle, 5.0), 410.0).expect("expected Ellipse");
    assert_eq!(kind, ShapeKind::Ellipse);
    assert_eq!(out.points.len(), 48);
    assert!(dist_pt(*out.points.first().unwrap(), *out.points.last().unwrap()) < 1e-3);

    let ellipse: Vec<(f32, f32)> = (0..52)
        .map(|i| {
            let a = (i as f32) / 51.0 * TAU;
            let wobble = 1.8 * (a * 3.0 + 0.6).cos();
            (
                200.0 + (90.0 + wobble) * a.cos(),
                100.0 + (36.0 + wobble * 0.5) * a.sin(),
            )
        })
        .collect();
    let (kind_e, out_e) =
        detect_shape(&stroke_from_xy(&ellipse, 5.0), 600.0).expect("expected Ellipse");
    assert_eq!(kind_e, ShapeKind::Ellipse);
    assert_eq!(out_e.points.len(), 48);

    let tiny_circle: Vec<(f32, f32)> = (0..24)
        .map(|i| {
            let a = (i as f32) / 23.0 * TAU;
            (50.0 + 4.0 * a.cos(), 50.0 + 4.0 * a.sin())
        })
        .collect();
    assert!(detect_shape(&stroke_from_xy(&tiny_circle, 5.0), 500.0).is_none());
}

#[test]
fn rejects_scribbles_zigzags_and_complex_shapes() {
    let zigzag: Vec<(f32, f32)> = (0..25)
        .map(|i| {
            let x = (i as f32) * 10.0;
            let y = if i % 2 == 0 { 20.0 } else { 85.0 };
            (x, y)
        })
        .collect();
    assert!(detect_shape(&stroke_from_xy(&zigzag, 5.0), 600.0).is_none());

    let figure_eight: Vec<(f32, f32)> = (0..64)
        .map(|i| {
            let t = (i as f32) / 63.0 * TAU;
            (100.0 + 50.0 * t.sin(), 100.0 + 40.0 * (2.0 * t).sin())
        })
        .collect();
    assert!(detect_shape(&stroke_from_xy(&figure_eight, 5.0), 600.0).is_none());

    let spiral: Vec<(f32, f32)> = (0..48)
        .map(|i| {
            let t = (i as f32) / 47.0 * 2.5 * TAU;
            let r = 8.0 + (i as f32) * 1.4;
            (100.0 + r * t.cos(), 100.0 + r * t.sin())
        })
        .collect();
    assert!(detect_shape(&stroke_from_xy(&spiral, 5.0), 600.0).is_none());
}

#[test]
fn shape_kind_serde_matches_ts_contract() {
    assert_eq!(serde_json::to_string(&ShapeKind::Line).unwrap(), "\"Line\"");
    assert_eq!(
        serde_json::to_string(&ShapeKind::Arrow).unwrap(),
        "\"Arrow\""
    );
    assert_eq!(serde_json::to_string(&ShapeKind::Rect).unwrap(), "\"Rect\"");
    assert_eq!(
        serde_json::to_string(&ShapeKind::Ellipse).unwrap(),
        "\"Ellipse\""
    );
}

#[cfg(feature = "wasm")]
#[test]
fn wasm_detect_shape_json_contract() {
    use ink_core::wasm::detect_shape_json_inner;
    use ink_core::InkCoreError;

    assert!(matches!(
        detect_shape_json_inner(&[1.0, 2.0], 500.0),
        Err(InkCoreError::InvalidBuffer(_))
    ));

    let rect_pts = [
        0.0f32, 0.0, 0.0, 100.0, 0.0, 10.0, 100.0, 80.0, 20.0, 0.0, 80.0, 30.0, 0.0, 0.0, 40.0,
    ];
    let too_fast = detect_shape_json_inner(&rect_pts, 250.0).unwrap();
    assert_eq!(too_fast, "null");

    let rect_json = detect_shape_json_inner(&rect_pts, 450.0).unwrap();
    let parsed: serde_json::Value = serde_json::from_str(&rect_json).unwrap();
    assert_eq!(parsed["kind"], "Rect");
    let pts = parsed["points"].as_array().unwrap();
    assert!(!pts.is_empty());
    assert_eq!(pts.len() % 3, 0);
    for v in pts {
        assert!(v.as_f64().unwrap().is_finite());
    }
}

proptest! {
    #[test]
    fn detect_shape_never_panics_or_emits_non_finite(
        coords in prop::collection::vec(
            (-1e5f32..1e5f32, -1e5f32..1e5f32, 0.0f32..1e5f32),
            0..96,
        ),
        hold_ms in -500.0f32..2000.0f32,
    ) {
        let stroke = Stroke {
            points: coords.into_iter().map(|(x, y, t)| pt(x, y, t)).collect(),
        };
        if let Some((kind, out)) = detect_shape(&stroke, hold_ms) {
            prop_assert!(hold_ms.is_finite() && hold_ms >= 400.0);
            prop_assert!(out.points.len() >= 2);
            for p in &out.points {
                prop_assert!(p.x.is_finite() && p.y.is_finite() && p.t.is_finite());
            }
            if matches!(kind, ShapeKind::Rect | ShapeKind::Ellipse) {
                let first = out.points.first().unwrap();
                let last = out.points.last().unwrap();
                prop_assert!((first.x - last.x).abs() < 1e-2);
                prop_assert!((first.y - last.y).abs() < 1e-2);
            }
            prop_assert!(tessellate(&[out], 2.0).is_ok());
        }
    }

    #[test]
    fn detect_shape_handles_arbitrary_and_hostile_floats(
        raw in prop::collection::vec(
            (prop::num::f32::ANY, prop::num::f32::ANY, prop::num::f32::ANY),
            0..48,
        ),
        hold_ms in prop::num::f32::ANY,
    ) {
        let stroke = Stroke {
            points: raw.into_iter().map(|(x, y, t)| pt(x, y, t)).collect(),
        };
        if let Some((_kind, out)) = detect_shape(&stroke, hold_ms) {
            prop_assert!(hold_ms.is_finite() && hold_ms >= 400.0);
            for p in &out.points {
                prop_assert!(p.x.is_finite() && p.y.is_finite() && p.t.is_finite());
            }
        }
    }
}
