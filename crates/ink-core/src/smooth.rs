use crate::types::{Point, Stroke};

fn is_finite_point(p: &Point) -> bool {
    p.x.is_finite() && p.y.is_finite() && p.t.is_finite()
}

fn dist(a: Point, b: Point) -> f32 {
    (b.x - a.x).hypot(b.y - a.y)
}

fn filter_and_dedup(points: &[Point], out: &mut Vec<Point>) {
    out.clear();
    let min_dist = 0.5f32;
    let mut last_finite: Option<Point> = None;

    for &p in points {
        if !is_finite_point(&p) {
            continue;
        }
        last_finite = Some(p);
        match out.last() {
            None => out.push(p),
            Some(&prev) => {
                if dist(prev, p) >= min_dist {
                    out.push(p);
                }
            }
        }
    }

    let Some(last) = last_finite else {
        return;
    };
    if out.len() == 1 {
        if dist(out[0], last) > 1e-5 {
            out.push(last);
        }
    } else if let Some(tail) = out.last_mut() {
        if dist(*tail, last) < min_dist {
            *tail = last;
        } else {
            out.push(last);
        }
    }
}

fn lerp_2d(a: (f32, f32), b: (f32, f32), w0: f32, w1: f32) -> (f32, f32) {
    (a.0 * w0 + b.0 * w1, a.1 * w0 + b.1 * w1)
}

struct SegmentBasis {
    p0: (f32, f32),
    p1: (f32, f32),
    p2: (f32, f32),
    p3: (f32, f32),
    t0: f32,
    t1: f32,
    t2: f32,
    t3: f32,
}

impl SegmentBasis {
    fn new(p0: Point, p1: Point, p2: Point, p3: Point) -> Self {
        let d01 = dist(p0, p1).max(1e-4).sqrt();
        let d12 = dist(p1, p2).max(1e-4).sqrt();
        let d23 = dist(p2, p3).max(1e-4).sqrt();
        let t0 = 0.0f32;
        let t1 = d01;
        let t2 = t1 + d12;
        let t3 = t2 + d23;
        Self {
            p0: (p0.x, p0.y),
            p1: (p1.x, p1.y),
            p2: (p2.x, p2.y),
            p3: (p3.x, p3.y),
            t0,
            t1,
            t2,
            t3,
        }
    }

    fn eval(&self, u: f32) -> (f32, f32) {
        let t = self.t1 + u.clamp(0.0, 1.0) * (self.t2 - self.t1);
        let d10 = self.t1 - self.t0;
        let d21 = self.t2 - self.t1;
        let d32 = self.t3 - self.t2;
        let d20 = self.t2 - self.t0;
        let d31 = self.t3 - self.t1;

        let a1 = lerp_2d(self.p0, self.p1, (self.t1 - t) / d10, (t - self.t0) / d10);
        let a2 = lerp_2d(self.p1, self.p2, (self.t2 - t) / d21, (t - self.t1) / d21);
        let a3 = lerp_2d(self.p2, self.p3, (self.t3 - t) / d32, (t - self.t2) / d32);

        let b1 = lerp_2d(a1, a2, (self.t2 - t) / d20, (t - self.t0) / d20);
        let b2 = lerp_2d(a2, a3, (self.t3 - t) / d31, (t - self.t1) / d31);

        lerp_2d(b1, b2, (self.t2 - t) / d21, (t - self.t1) / d21)
    }
}

fn smooth_stroke_with_scratch(
    stroke: &Stroke,
    deduped: &mut Vec<Point>,
    dense: &mut Vec<(Point, f32)>,
) -> Stroke {
    filter_and_dedup(&stroke.points, deduped);
    if deduped.len() <= 1 {
        return Stroke {
            points: deduped.clone(),
        };
    }

    let last_idx = deduped.len() - 1;
    let p_before = Point {
        x: 2.0 * deduped[0].x - deduped[1].x,
        y: 2.0 * deduped[0].y - deduped[1].y,
        t: deduped[0].t,
    };
    let p_after = Point {
        x: 2.0 * deduped[last_idx].x - deduped[last_idx - 1].x,
        y: 2.0 * deduped[last_idx].y - deduped[last_idx - 1].y,
        t: deduped[last_idx].t,
    };

    dense.clear();
    dense.push((deduped[0], 0.0));
    let mut cum_len = 0.0f32;
    let mut prev_pt = deduped[0];

    for i in 0..last_idx {
        let p0 = if i == 0 { p_before } else { deduped[i - 1] };
        let p1 = deduped[i];
        let p2 = deduped[i + 1];
        let p3 = if i + 2 <= last_idx {
            deduped[i + 2]
        } else {
            p_after
        };

        let chord = dist(p1, p2);
        let sub_steps = ((chord / 0.8).ceil() as usize).clamp(2, 8);
        let basis = SegmentBasis::new(p0, p1, p2, p3);
        for step in 1..=sub_steps {
            let u = (step as f32) / (sub_steps as f32);
            let (sx, sy) = if step == sub_steps {
                (p2.x, p2.y)
            } else {
                basis.eval(u)
            };
            let st = p1.t + u * (p2.t - p1.t);
            let curr = Point {
                x: sx,
                y: sy,
                t: st,
            };
            cum_len += dist(prev_pt, curr);
            dense.push((curr, cum_len));
            prev_pt = curr;
        }
    }

    if cum_len < 1.5 {
        return Stroke {
            points: vec![deduped[0], deduped[last_idx]],
        };
    }

    let target_spacing = 1.5f32;
    let intervals = (cum_len / target_spacing).round().max(1.0) as usize;
    let step_len = cum_len / (intervals as f32);

    let mut out = Vec::with_capacity(intervals + 1);
    out.push(deduped[0]);

    let mut cursor = 1usize;
    for k in 1..intervals {
        let target_s = (k as f32) * step_len;
        while cursor + 1 < dense.len() && dense[cursor].1 < target_s {
            cursor += 1;
        }
        let (a_pt, a_s) = dense[cursor - 1];
        let (b_pt, b_s) = dense[cursor];
        let span = b_s - a_s;
        let alpha = if span > 1e-6 {
            ((target_s - a_s) / span).clamp(0.0, 1.0)
        } else {
            0.0
        };
        out.push(Point {
            x: a_pt.x + (b_pt.x - a_pt.x) * alpha,
            y: a_pt.y + (b_pt.y - a_pt.y) * alpha,
            t: a_pt.t + (b_pt.t - a_pt.t) * alpha,
        });
    }

    out.push(deduped[last_idx]);
    Stroke { points: out }
}

pub fn smooth_stroke(stroke: &Stroke) -> Stroke {
    let mut deduped = Vec::with_capacity(stroke.points.len());
    let mut dense = Vec::with_capacity(stroke.points.len() * 4);
    smooth_stroke_with_scratch(stroke, &mut deduped, &mut dense)
}

pub fn smooth_strokes(strokes: &[Stroke]) -> Vec<Stroke> {
    let mut deduped = Vec::with_capacity(64);
    let mut dense = Vec::with_capacity(256);
    strokes
        .iter()
        .map(|s| smooth_stroke_with_scratch(s, &mut deduped, &mut dense))
        .collect()
}
