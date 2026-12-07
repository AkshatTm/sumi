use criterion::{criterion_group, criterion_main, Criterion};
use ink_core::codec::{decode_strokes, encode_strokes};
use ink_core::normalize::normalize_line;
use ink_core::shape::detect_shape;
use ink_core::tessellate::{outline_path, tessellate};
use ink_core::{Calibration, CommitResult, FixtureLine, LayoutParams, Point, SizeLevel, Stroke};
use std::fs;
use std::hint::black_box;
use std::path::Path;

fn sample_strokes() -> Vec<Stroke> {
    (0..24)
        .map(|s| {
            let base_x = (s as f32) * 28.0;
            let points = (0..16)
                .map(|i| {
                    let t = (i as f32) * 4.5;
                    let x = base_x + (i as f32) * 1.4;
                    let y = 120.0 + ((i as f32) * 0.6).sin() * 14.0;
                    Point { x, y, t }
                })
                .collect();
            Stroke { points }
        })
        .collect()
}

fn load_fixture_strokes(idx: usize) -> Vec<Stroke> {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("fixtures/synthetic")
        .join(format!("line-{idx:02}.json"));
    let raw = fs::read_to_string(path).unwrap();
    let fixture: FixtureLine = serde_json::from_str(&raw).unwrap();
    fixture
        .strokes
        .into_iter()
        .map(|s| Stroke {
            points: s.into_iter().map(|[x, y, t]| Point { x, y, t }).collect(),
        })
        .collect()
}

fn twelve_word_line() -> Vec<Stroke> {
    let mut strokes = load_fixture_strokes(11);
    let max_x = strokes
        .iter()
        .flat_map(|s| s.points.iter())
        .map(|p| p.x)
        .fold(f32::NEG_INFINITY, f32::max);
    for s in load_fixture_strokes(12) {
        strokes.push(Stroke {
            points: s
                .points
                .into_iter()
                .map(|p| Point {
                    x: p.x + max_x + 120.0,
                    y: p.y,
                    t: p.t + 5000.0,
                })
                .collect(),
        });
    }
    strokes
}

fn bench_ink_core(c: &mut Criterion) {
    let strokes = sample_strokes();
    let encoded = encode_strokes(&strokes);

    c.bench_function("tessellate_24_strokes", |b| {
        b.iter(|| tessellate(black_box(&strokes), black_box(2.0)))
    });

    c.bench_function("encode_strokes_24_strokes", |b| {
        b.iter(|| encode_strokes(black_box(&strokes)))
    });

    c.bench_function("decode_strokes_24_strokes", |b| {
        b.iter(|| decode_strokes(black_box(&encoded)))
    });

    let line_12 = twelve_word_line();
    let cal = Calibration::default_uncalibrated();
    let params = LayoutParams {
        rule_spacing: 28.0,
        level: SizeLevel::Body,
        stroke_width: 1.8,
        slant_correction: true,
    };

    c.bench_function("normalize_line_12_words", |b| {
        b.iter(|| normalize_line(black_box(&line_12), black_box(&cal), black_box(&params)))
    });

    let CommitResult::Words(words) = normalize_line(&line_12, &cal, &params) else {
        panic!("expected normalized words");
    };
    let encoded_samples: Vec<Vec<u8>> = words.iter().map(|w| encode_strokes(&w.strokes)).collect();
    let five_hundred: Vec<Vec<u8>> = (0..500)
        .map(|i| encoded_samples[i % encoded_samples.len()].clone())
        .collect();

    c.bench_function("500_words_outline_open", |b| {
        b.iter(|| {
            for blob in black_box(&five_hundred) {
                let decoded = decode_strokes(blob).unwrap();
                let _svg = outline_path(&decoded, 1.8).unwrap();
            }
        })
    });

    let rect_stroke = Stroke {
        points: vec![
            (0..=20)
                .map(|i| Point {
                    x: (i as f32) * 5.0,
                    y: 20.0,
                    t: i as f32,
                })
                .collect::<Vec<_>>(),
            (1..=16)
                .map(|i| Point {
                    x: 100.0,
                    y: 20.0 + (i as f32) * 5.0,
                    t: (20 + i) as f32,
                })
                .collect::<Vec<_>>(),
            (1..=20)
                .map(|i| Point {
                    x: 100.0 - (i as f32) * 5.0,
                    y: 100.0,
                    t: (36 + i) as f32,
                })
                .collect::<Vec<_>>(),
            (1..=16)
                .map(|i| Point {
                    x: 0.0,
                    y: 100.0 - (i as f32) * 5.0,
                    t: (56 + i) as f32,
                })
                .collect::<Vec<_>>(),
        ]
        .into_iter()
        .flatten()
        .collect(),
    };
    c.bench_function("detect_shape_rect", |b| {
        b.iter(|| detect_shape(black_box(&rect_stroke), black_box(450.0)))
    });
}

criterion_group!(benches, bench_ink_core);
criterion_main!(benches);
