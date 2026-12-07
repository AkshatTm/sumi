use criterion::{criterion_group, criterion_main, Criterion};
use ink_core::codec::{decode_strokes, encode_strokes};
use ink_core::tessellate::tessellate;
use ink_core::{Point, Stroke};
use std::hint::black_box;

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
}

criterion_group!(benches, bench_ink_core);
criterion_main!(benches);
