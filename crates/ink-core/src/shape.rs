use crate::types::{Point, ShapeKind, Stroke};

#[derive(Clone, Copy)]
struct Vec2 {
    x: f64,
    y: f64,
}

impl Vec2 {
    fn from_point(p: Point) -> Self {
        Self {
            x: p.x as f64,
            y: p.y as f64,
        }
    }

    fn sub(self, other: Self) -> Self {
        Self {
            x: self.x - other.x,
            y: self.y - other.y,
        }
    }

    fn add(self, other: Self) -> Self {
        Self {
            x: self.x + other.x,
            y: self.y + other.y,
        }
    }

    fn scale(self, s: f64) -> Self {
        Self {
            x: self.x * s,
            y: self.y * s,
        }
    }

    fn dot(self, other: Self) -> f64 {
        self.x * other.x + self.y * other.y
    }

    fn cross(self, other: Self) -> f64 {
        self.x * other.y - self.y * other.x
    }

    fn norm_sq(self) -> f64 {
        self.x * self.x + self.y * self.y
    }

    fn norm(self) -> f64 {
        self.x.hypot(self.y)
    }

    fn normalized(self) -> Option<Self> {
        let len = self.norm();
        if !len.is_finite() || len <= 1e-9 {
            return None;
        }
        Some(Self {
            x: self.x / len,
            y: self.y / len,
        })
    }
}

fn dist(a: Vec2, b: Vec2) -> f64 {
    (b.x - a.x).hypot(b.y - a.y)
}

fn dist_to_segment(p: Vec2, a: Vec2, b: Vec2) -> f64 {
    let ab = b.sub(a);
    let len_sq = ab.norm_sq();
    if len_sq <= 1e-12 {
        return dist(p, a);
    }
    let u = (p.sub(a).dot(ab) / len_sq).clamp(0.0, 1.0);
    let proj = a.add(ab.scale(u));
    dist(p, proj)
}

fn lerp_t(t0: f64, t1: f64, frac: f64) -> f32 {
    let v = t0 + (t1 - t0) * frac.clamp(0.0, 1.0);
    if v.is_finite() {
        v as f32
    } else {
        t0 as f32
    }
}

fn resample_polyline(vertices: &[Vec2], step_px: f64, t0: f64, t1: f64) -> Option<Stroke> {
    if vertices.len() < 2 {
        return None;
    }
    let mut seg_lens = Vec::with_capacity(vertices.len() - 1);
    let mut total_len = 0.0f64;
    for pair in vertices.windows(2) {
        let len = dist(pair[0], pair[1]);
        if !len.is_finite() {
            return None;
        }
        seg_lens.push(len);
        total_len += len;
    }
    if !total_len.is_finite() || total_len <= 1e-6 {
        return None;
    }

    let effective_step = step_px.max(total_len / 2048.0);
    let mut raw_xy = Vec::new();
    raw_xy.push(vertices[0]);
    for (idx, pair) in vertices.windows(2).enumerate() {
        let len = seg_lens[idx];
        let steps = (len / effective_step).round().clamp(1.0, 2048.0) as usize;
        for s in 1..=steps {
            let p = if s == steps {
                pair[1]
            } else {
                let u = (s as f64) / (steps as f64);
                pair[0].add(pair[1].sub(pair[0]).scale(u))
            };
            raw_xy.push(p);
        }
    }

    let mut points = Vec::with_capacity(raw_xy.len());
    let mut cum = 0.0f64;
    for (idx, &p) in raw_xy.iter().enumerate() {
        if idx > 0 {
            cum += dist(raw_xy[idx - 1], p);
        }
        let frac = if total_len > 1e-9 {
            cum / total_len
        } else {
            0.0
        };
        let px = p.x as f32;
        let py = p.y as f32;
        let pt = lerp_t(t0, t1, frac);
        if !px.is_finite() || !py.is_finite() || !pt.is_finite() {
            return None;
        }
        points.push(Point {
            x: px,
            y: py,
            t: pt,
        });
    }

    Some(Stroke { points })
}

fn filter_finite_points(stroke: &Stroke) -> Option<(Vec<Vec2>, f64, f64)> {
    let mut pts = Vec::with_capacity(stroke.points.len());
    let mut t0 = 0.0f64;
    let mut t1 = 0.0f64;
    let mut min_x = f64::INFINITY;
    let mut max_x = f64::NEG_INFINITY;
    let mut min_y = f64::INFINITY;
    let mut max_y = f64::NEG_INFINITY;

    for p in &stroke.points {
        if !p.x.is_finite() || !p.y.is_finite() || !p.t.is_finite() {
            continue;
        }
        let v = Vec2::from_point(*p);
        if pts.is_empty() {
            t0 = p.t as f64;
        }
        t1 = p.t as f64;
        min_x = min_x.min(v.x);
        max_x = max_x.max(v.x);
        min_y = min_y.min(v.y);
        max_y = max_y.max(v.y);
        pts.push(v);
    }

    if pts.len() < 3 {
        return None;
    }
    let span_x = max_x - min_x;
    let span_y = max_y - min_y;
    if !span_x.is_finite() || !span_y.is_finite() {
        return None;
    }
    if span_x > (f32::MAX as f64) * 0.25 || span_y > (f32::MAX as f64) * 0.25 {
        return None;
    }

    Some((pts, t0, t1))
}

fn polyline_length(pts: &[Vec2]) -> Option<f64> {
    let mut len = 0.0f64;
    for pair in pts.windows(2) {
        let d = dist(pair[0], pair[1]);
        if !d.is_finite() {
            return None;
        }
        len += d;
    }
    if len.is_finite() {
        Some(len)
    } else {
        None
    }
}

fn dedup_min_spacing(pts: &[Vec2], min_dist: f64) -> Vec<Vec2> {
    if pts.len() <= 2 {
        return pts.to_vec();
    }
    let mut out = Vec::with_capacity(pts.len());
    out.push(pts[0]);
    for &p in &pts[1..pts.len() - 1] {
        if let Some(&prev) = out.last() {
            if dist(prev, p) >= min_dist {
                out.push(p);
            }
        }
    }
    let last = pts[pts.len() - 1];
    if out.len() >= 2 {
        if let Some(tail) = out.last_mut() {
            if dist(*tail, last) < min_dist {
                *tail = last;
            } else {
                out.push(last);
            }
        }
    } else {
        out.push(last);
    }
    out
}

fn bounds_of(pts: &[Vec2]) -> (f64, f64, f64, f64) {
    let mut min_x = pts[0].x;
    let mut max_x = pts[0].x;
    let mut min_y = pts[0].y;
    let mut max_y = pts[0].y;
    for &p in &pts[1..] {
        min_x = min_x.min(p.x);
        max_x = max_x.max(p.x);
        min_y = min_y.min(p.y);
        max_y = max_y.max(p.y);
    }
    (min_x, max_x, min_y, max_y)
}

fn detect_ellipse(pts: &[Vec2], perimeter: f64, t0: f64, t1: f64) -> Option<(ShapeKind, Stroke)> {
    let (min_x, max_x, min_y, max_y) = bounds_of(pts);
    let cx = 0.5 * (min_x + max_x);
    let cy = 0.5 * (min_y + max_y);
    let rx = 0.5 * (max_x - min_x);
    let ry = 0.5 * (max_y - min_y);
    if !rx.is_finite() || !ry.is_finite() || rx < 6.0 || ry < 6.0 {
        return None;
    }

    let r_mean = 0.5 * (rx + ry);
    if !r_mean.is_finite() || r_mean <= 0.0 || perimeter <= 0.0 {
        return None;
    }

    let point_residual = |p: Vec2| -> f64 {
        let nx = (p.x - cx) / rx;
        let ny = (p.y - cy) / ry;
        (nx.hypot(ny) - 1.0).abs() * r_mean
    };

    let mut weighted_sum = 0.0f64;
    let mut prev_res = point_residual(pts[0]);
    for pair in pts.windows(2) {
        let next_res = point_residual(pair[1]);
        let seg_len = dist(pair[0], pair[1]);
        weighted_sum += 0.5 * (prev_res + next_res) * seg_len;
        prev_res = next_res;
    }
    let mean_residual = weighted_sum / perimeter;
    if !mean_residual.is_finite() || mean_residual >= 0.08 * r_mean {
        return None;
    }

    let count = 48usize;
    let mut out = Vec::with_capacity(count);
    for i in 0..count {
        let frac = (i as f64) / ((count - 1) as f64);
        let angle = if i + 1 == count {
            0.0
        } else {
            frac * std::f64::consts::TAU
        };
        let x = (cx + rx * angle.cos()) as f32;
        let y = (cy + ry * angle.sin()) as f32;
        let t = lerp_t(t0, t1, frac);
        if !x.is_finite() || !y.is_finite() || !t.is_finite() {
            return None;
        }
        out.push(Point { x, y, t });
    }

    Some((ShapeKind::Ellipse, Stroke { points: out }))
}

fn dp_keep_mask(pts: &[Vec2], start: usize, end: usize, tol: f64, keep: &mut [bool]) {
    if end <= start + 1 {
        return;
    }
    let mut stack = Vec::with_capacity(32);
    stack.push((start, end));
    while let Some((lo, hi)) = stack.pop() {
        if hi <= lo + 1 {
            continue;
        }
        let a = pts[lo];
        let b = pts[hi];
        let mut best_idx = lo;
        let mut best_dist = -1.0f64;
        for (offset, &p) in pts[(lo + 1)..hi].iter().enumerate() {
            let d = dist_to_segment(p, a, b);
            if d > best_dist {
                best_dist = d;
                best_idx = lo + 1 + offset;
            }
        }
        if best_dist > tol && best_idx > lo && best_idx < hi {
            keep[best_idx] = true;
            stack.push((lo, best_idx));
            stack.push((best_idx, hi));
        }
    }
}

fn douglas_peucker(pts: &[Vec2], tol: f64) -> Vec<Vec2> {
    if pts.len() <= 2 {
        return pts.to_vec();
    }
    let mut keep = vec![false; pts.len()];
    keep[0] = true;
    keep[pts.len() - 1] = true;
    dp_keep_mask(pts, 0, pts.len() - 1, tol, &mut keep);
    pts.iter()
        .enumerate()
        .filter_map(|(i, &p)| if keep[i] { Some(p) } else { None })
        .collect()
}

fn closed_contour_simplify(ring: &[Vec2], tol: f64) -> Vec<Vec2> {
    if ring.len() <= 4 {
        return ring.to_vec();
    }
    let mut sum_x = 0.0f64;
    let mut sum_y = 0.0f64;
    for &p in ring {
        sum_x += p.x;
        sum_y += p.y;
    }
    let n = ring.len() as f64;
    let center = Vec2 {
        x: sum_x / n,
        y: sum_y / n,
    };

    let mut idx_a = 0usize;
    let mut max_da = -1.0f64;
    for (i, &p) in ring.iter().enumerate() {
        let d = dist(center, p);
        if d > max_da {
            max_da = d;
            idx_a = i;
        }
    }

    let mut idx_b = 0usize;
    let mut max_db = -1.0f64;
    for (i, &p) in ring.iter().enumerate() {
        let d = dist(ring[idx_a], p);
        if d > max_db {
            max_db = d;
            idx_b = i;
        }
    }

    if idx_a == idx_b {
        return ring.to_vec();
    }

    let lo = idx_a.min(idx_b);
    let hi = idx_a.max(idx_b);

    let chain1 = douglas_peucker(&ring[lo..=hi], tol);
    let mut chain2_in = Vec::with_capacity(ring.len() - (hi - lo) + 1);
    chain2_in.extend_from_slice(&ring[hi..]);
    chain2_in.extend_from_slice(&ring[..=lo]);
    let chain2 = douglas_peucker(&chain2_in, tol);

    let mut poly = Vec::with_capacity(chain1.len() + chain2.len());
    if chain1.len() > 1 {
        poly.extend_from_slice(&chain1[..chain1.len() - 1]);
    }
    if chain2.len() > 1 {
        poly.extend_from_slice(&chain2[..chain2.len() - 1]);
    }

    while poly.len() > 4 {
        let m = poly.len();
        let mut best_idx = None;
        let mut best_err = f64::INFINITY;
        for i in 0..m {
            let prev = poly[(i + m - 1) % m];
            let curr = poly[i];
            let next = poly[(i + 1) % m];
            let d = dist_to_segment(curr, prev, next);
            if d <= tol && d < best_err {
                best_err = d;
                best_idx = Some(i);
            }
        }
        if let Some(i) = best_idx {
            poly.remove(i);
        } else {
            break;
        }
    }

    poly
}

fn validate_rect_quad(poly: &[Vec2], pts: &[Vec2], perimeter: f64) -> bool {
    if poly.len() != 4 {
        return false;
    }

    let min_edge = 0.10 * perimeter;
    for i in 0..4 {
        let edge_len = dist(poly[i], poly[(i + 1) % 4]);
        if !edge_len.is_finite() || edge_len < min_edge {
            return false;
        }
    }

    let mut sign = 0i8;
    for i in 0..4 {
        let prev = poly[(i + 3) % 4];
        let curr = poly[i];
        let next = poly[(i + 1) % 4];
        let e1 = curr.sub(prev);
        let e2 = next.sub(curr);
        let cr = e1.cross(e2);
        if !cr.is_finite() || cr.abs() <= 1e-6 {
            return false;
        }
        let s = if cr > 0.0 { 1 } else { -1 };
        if sign == 0 {
            sign = s;
        } else if sign != s {
            return false;
        }

        let to_prev = prev.sub(curr);
        let to_next = next.sub(curr);
        let denom = to_prev.norm() * to_next.norm();
        if denom <= 1e-9 {
            return false;
        }
        let cos_a = (to_prev.dot(to_next) / denom).clamp(-1.0, 1.0);
        let angle_deg = cos_a.acos().to_degrees();
        if !angle_deg.is_finite() || !(70.0..=110.0).contains(&angle_deg) {
            return false;
        }
    }

    let max_allowed = (0.09 * perimeter).max(12.0);
    let mean_allowed = (0.035 * perimeter).max(4.0);
    let mut max_d = 0.0f64;
    let mut sum_d = 0.0f64;
    for &p in pts {
        let mut min_edge_d = f64::INFINITY;
        for i in 0..4 {
            let d = dist_to_segment(p, poly[i], poly[(i + 1) % 4]);
            if d < min_edge_d {
                min_edge_d = d;
            }
        }
        if min_edge_d > max_d {
            max_d = min_edge_d;
        }
        sum_d += min_edge_d;
    }
    let mean_d = sum_d / (pts.len() as f64);
    max_d <= max_allowed && mean_d <= mean_allowed
}

fn fit_rect_corners(poly: &[Vec2]) -> Option<[Vec2; 5]> {
    if poly.len() != 4 {
        return None;
    }
    let sin15 = 15.0f64.to_radians().sin();
    let mut horiz_count = 0usize;
    let mut vert_count = 0usize;
    for i in 0..4 {
        let e = poly[(i + 1) % 4].sub(poly[i]);
        let len = e.norm();
        if len <= 1e-6 {
            return None;
        }
        if (e.y.abs() / len) <= sin15 {
            horiz_count += 1;
        } else if (e.x.abs() / len) <= sin15 {
            vert_count += 1;
        }
    }

    let cx = 0.25 * (poly[0].x + poly[1].x + poly[2].x + poly[3].x);
    let cy = 0.25 * (poly[0].y + poly[1].y + poly[2].y + poly[3].y);
    let center = Vec2 { x: cx, y: cy };

    if horiz_count == 2 && vert_count == 2 {
        let mut left_sum = 0.0f64;
        let mut left_cnt = 0usize;
        let mut right_sum = 0.0f64;
        let mut right_cnt = 0usize;
        let mut top_sum = 0.0f64;
        let mut top_cnt = 0usize;
        let mut bot_sum = 0.0f64;
        let mut bot_cnt = 0usize;

        for &p in poly {
            if p.x < cx {
                left_sum += p.x;
                left_cnt += 1;
            } else {
                right_sum += p.x;
                right_cnt += 1;
            }
            if p.y < cy {
                top_sum += p.y;
                top_cnt += 1;
            } else {
                bot_sum += p.y;
                bot_cnt += 1;
            }
        }

        if left_cnt == 2 && right_cnt == 2 && top_cnt == 2 && bot_cnt == 2 {
            let mut quad_mask = 0u8;
            for &p in poly {
                let bit = (if p.x >= cx { 1 } else { 0 }) | (if p.y >= cy { 2 } else { 0 });
                quad_mask |= 1 << bit;
            }
            let x0 = 0.5 * left_sum;
            let x1 = 0.5 * right_sum;
            let y0 = 0.5 * top_sum;
            let y1 = 0.5 * bot_sum;
            if quad_mask == 0b1111 && x1 - x0 >= 4.0 && y1 - y0 >= 4.0 {
                let mut corners = [Vec2 { x: 0.0, y: 0.0 }; 5];
                for i in 0..4 {
                    corners[i] = Vec2 {
                        x: if poly[i].x < cx { x0 } else { x1 },
                        y: if poly[i].y < cy { y0 } else { y1 },
                    };
                }
                corners[4] = corners[0];
                return Some(corners);
            }
        }
    }

    let d0 = poly[1].sub(poly[0]).normalized()?;
    let d2 = poly[2].sub(poly[3]).normalized()?;
    let u = d0.add(d2).normalized().unwrap_or(d0);
    let v = Vec2 { x: -u.y, y: u.x };

    let mut hw = 0.0f64;
    let mut hh = 0.0f64;
    for &p in poly {
        let rel = p.sub(center);
        hw += rel.dot(u).abs();
        hh += rel.dot(v).abs();
    }
    hw *= 0.25;
    hh *= 0.25;
    if hw < 2.0 || hh < 2.0 {
        return None;
    }

    let mut corners = [Vec2 { x: 0.0, y: 0.0 }; 5];
    for i in 0..4 {
        let rel = poly[i].sub(center);
        let su = if rel.dot(u) >= 0.0 { hw } else { -hw };
        let sv = if rel.dot(v) >= 0.0 { hh } else { -hh };
        corners[i] = center.add(u.scale(su)).add(v.scale(sv));
    }
    corners[4] = corners[0];
    Some(corners)
}

fn detect_rect(pts: &[Vec2], perimeter: f64, t0: f64, t1: f64) -> Option<(ShapeKind, Stroke)> {
    let mut ring = dedup_min_spacing(pts, 0.5);
    if ring.len() > 4 && dist(ring[0], ring[ring.len() - 1]) < 1.0 {
        ring.pop();
    }
    if ring.len() < 4 {
        return None;
    }

    for frac in [0.03, 0.04, 0.05, 0.06, 0.07, 0.08] {
        let tol = frac * perimeter;
        let poly = closed_contour_simplify(&ring, tol);
        if validate_rect_quad(&poly, pts, perimeter) {
            if let Some(corners) = fit_rect_corners(&poly) {
                if let Some(stroke) = resample_polyline(&corners, 4.0, t0, t1) {
                    return Some((ShapeKind::Rect, stroke));
                }
            }
        }
    }

    None
}

fn valid_wing(wing_vec: Vec2, rev_u: Vec2, shaft_len: f64) -> Option<(f64, f64)> {
    let w_len = wing_vec.norm();
    let min_wing = (0.08 * shaft_len).max(2.5);
    let max_wing = 0.45 * shaft_len;
    if !w_len.is_finite() || w_len < min_wing || w_len > max_wing {
        return None;
    }
    let cos_ang = (wing_vec.dot(rev_u) / w_len).clamp(-1.0, 1.0);
    let ang_deg = cos_ang.acos().to_degrees();
    if !ang_deg.is_finite() || !(20.0..=60.0).contains(&ang_deg) {
        return None;
    }
    Some((w_len, ang_deg))
}

fn max_dev_on_segment(pts: &[Vec2], a: Vec2, b: Vec2) -> f64 {
    let mut max_d = 0.0f64;
    for &p in pts {
        let d = dist_to_segment(p, a, b);
        if d > max_d {
            max_d = d;
        }
    }
    max_d
}

struct ArrowCandidate {
    tip: Vec2,
    start: Vec2,
    shaft_len: f64,
    u: Vec2,
    wing_len: f64,
    wing_deg: f64,
    score: f64,
}

fn evaluate_two_wings(
    tail: &[Vec2],
    tail_len: f64,
    tip: Vec2,
    shaft_len: f64,
    rev_u: Vec2,
    perp_u: Vec2,
) -> Option<(f64, f64)> {
    let mut pos_idx = None;
    let mut pos_max = 1.0f64;
    let mut neg_idx = None;
    let mut neg_min = -1.0f64;

    for (i, &p) in tail.iter().enumerate() {
        let sp = p.sub(tip).dot(perp_u);
        if sp > pos_max {
            pos_max = sp;
            pos_idx = Some(i);
        }
        if sp < neg_min {
            neg_min = sp;
            neg_idx = Some(i);
        }
    }

    let i_pos = pos_idx?;
    let i_neg = neg_idx?;
    let (w_pos_len, w_pos_deg) = valid_wing(tail[i_pos].sub(tip), rev_u, shaft_len)?;
    let (w_neg_len, w_neg_deg) = valid_wing(tail[i_neg].sub(tip), rev_u, shaft_len)?;

    let (first_i, second_i) = if i_pos < i_neg {
        (i_pos, i_neg)
    } else {
        (i_neg, i_pos)
    };
    let first_pt = tail[first_i];
    let second_pt = tail[second_i];
    let end = tail[tail.len() - 1];
    let second_len = dist(tip, second_pt);
    if dist(end, second_pt) > 0.35 * second_len + 2.0 {
        return None;
    }

    let min_w = w_pos_len.min(w_neg_len);
    let mut mid_idx = first_i;
    let mut min_mid_tip_dist = f64::INFINITY;
    for (offset, &p) in tail[first_i..=second_i].iter().enumerate() {
        let d = dist(p, tip);
        if d < min_mid_tip_dist {
            min_mid_tip_dist = d;
            mid_idx = first_i + offset;
        }
    }

    let retraced_ok = min_mid_tip_dist <= (0.45 * min_w).max(4.0)
        && tail_len <= 1.35 * (2.0 * dist(tip, first_pt) + second_len) + 6.0
        && max_dev_on_segment(&tail[..=first_i], tip, first_pt) <= (0.20 * shaft_len).max(3.0)
        && max_dev_on_segment(&tail[first_i..=mid_idx], first_pt, tail[mid_idx])
            <= (0.20 * shaft_len).max(3.0)
        && max_dev_on_segment(&tail[mid_idx..=second_i], tail[mid_idx], second_pt)
            <= (0.20 * shaft_len).max(3.0);

    let cross_len = dist(first_pt, second_pt);
    let continuous_ok = tail_len <= 1.35 * (dist(tip, first_pt) + cross_len) + 6.0
        && max_dev_on_segment(&tail[..=first_i], tip, first_pt) <= 0.25 * dist(tip, first_pt) + 2.0
        && max_dev_on_segment(&tail[first_i..], first_pt, second_pt) <= 0.25 * cross_len + 2.0;

    if !retraced_ok && !continuous_ok {
        return None;
    }

    Some((0.5 * (w_pos_len + w_neg_len), 0.5 * (w_pos_deg + w_neg_deg)))
}

fn evaluate_one_barb(
    tail: &[Vec2],
    tail_len: f64,
    tip: Vec2,
    shaft_len: f64,
    rev_u: Vec2,
    len_prog: f64,
) -> Option<(f64, f64)> {
    if len_prog < 0.55 {
        return None;
    }
    let end = tail[tail.len() - 1];
    let (w_len, w_deg) = valid_wing(end.sub(tip), rev_u, shaft_len)?;
    if tail_len > w_len * 1.25 + 2.0 {
        return None;
    }
    if max_dev_on_segment(tail, tip, end) > (0.18 * w_len).max(2.5) {
        return None;
    }
    Some((w_len, w_deg))
}

fn detect_arrow(pts: &[Vec2], t0: f64, t1: f64) -> Option<(ShapeKind, Stroke)> {
    let clean = dedup_min_spacing(pts, 0.5);
    let n = clean.len();
    if n < 3 {
        return None;
    }

    let mut cum_len = Vec::with_capacity(n);
    cum_len.push(0.0f64);
    for pair in clean.windows(2) {
        let next = cum_len[cum_len.len() - 1] + dist(pair[0], pair[1]);
        cum_len.push(next);
    }
    let total_len = cum_len[n - 1];
    if !total_len.is_finite() || total_len < 16.0 {
        return None;
    }

    let start = clean[0];
    let end = clean[n - 1];
    let mut best: Option<ArrowCandidate> = None;

    for tip_idx in 1..(n - 1) {
        let len_prog = cum_len[tip_idx] / total_len;
        let idx_prog = (tip_idx as f64) / ((n - 1) as f64);
        if !(0.40..=0.94).contains(&len_prog) && !(0.55..=0.92).contains(&idx_prog) {
            continue;
        }

        let tip = clean[tip_idx];
        let shaft_vec = tip.sub(start);
        let shaft_len = shaft_vec.norm();
        if !shaft_len.is_finite() || shaft_len < 16.0 {
            continue;
        }
        if cum_len[tip_idx] > shaft_len * 1.25 {
            continue;
        }

        let max_shaft_dev = max_dev_on_segment(&clean[..=tip_idx], start, tip);
        if max_shaft_dev >= 0.08 * shaft_len {
            continue;
        }

        let tip_to_end = dist(tip, end);
        if tip_to_end >= shaft_len || tip_to_end < (0.08 * shaft_len).max(2.5) {
            continue;
        }

        let Some(u) = shaft_vec.normalized() else {
            continue;
        };
        let rev_u = Vec2 { x: -u.x, y: -u.y };
        let perp_u = Vec2 { x: -u.y, y: u.x };
        let tail = &clean[tip_idx..];
        let tail_len = total_len - cum_len[tip_idx];

        let two_wings_res = evaluate_two_wings(tail, tail_len, tip, shaft_len, rev_u, perp_u);
        let (wing_len, wing_deg, two_wings) = if let Some((wl, wd)) = two_wings_res {
            (wl, wd, true)
        } else if let Some((wl, wd)) =
            evaluate_one_barb(tail, tail_len, tip, shaft_len, rev_u, len_prog)
        {
            (wl, wd, false)
        } else {
            continue;
        };

        let dev_ratio = max_shaft_dev / shaft_len;
        let score = (if two_wings { 1000.0 } else { 0.0 }) + shaft_len - dev_ratio * 100.0;
        let replace = match &best {
            None => true,
            Some(prev) => score > prev.score,
        };
        if replace {
            best = Some(ArrowCandidate {
                tip,
                start,
                shaft_len,
                u,
                wing_len,
                wing_deg,
                score,
            });
        }
    }

    let cand = best?;
    let rev_u = Vec2 {
        x: -cand.u.x,
        y: -cand.u.y,
    };
    let perp_u = Vec2 {
        x: -cand.u.y,
        y: cand.u.x,
    };
    let w_len = cand
        .wing_len
        .clamp((0.08 * cand.shaft_len).max(2.5), 0.45 * cand.shaft_len);
    let theta = cand.wing_deg.clamp(20.0, 60.0).to_radians();
    let wing_dir_left = rev_u.scale(theta.cos()).add(perp_u.scale(theta.sin()));
    let wing_dir_right = rev_u.scale(theta.cos()).sub(perp_u.scale(theta.sin()));
    let left_wing = cand.tip.add(wing_dir_left.scale(w_len));
    let right_wing = cand.tip.add(wing_dir_right.scale(w_len));

    let vertices = [cand.start, cand.tip, left_wing, cand.tip, right_wing];
    let stroke = resample_polyline(&vertices, 4.0, t0, t1)?;
    Some((ShapeKind::Arrow, stroke))
}

fn detect_line(pts: &[Vec2], t0: f64, t1: f64) -> Option<(ShapeKind, Stroke)> {
    let first = pts[0];
    let last = pts[pts.len() - 1];
    let chord_vec = last.sub(first);
    let chord_len = chord_vec.norm();
    if !chord_len.is_finite() || chord_len < 12.0 {
        return None;
    }

    let u = chord_vec.normalized()?;
    let max_dev = 0.06 * chord_len;
    let max_backtrack = (0.15 * chord_len).max(8.0);
    let mut max_proj = 0.0f64;

    for &p in pts {
        if dist_to_segment(p, first, last) >= max_dev {
            return None;
        }
        let proj = p.sub(first).dot(u);
        if proj > max_proj {
            max_proj = proj;
        }
        if max_proj - proj > max_backtrack {
            return None;
        }
    }

    let stroke = resample_polyline(&[first, last], 4.0, t0, t1)?;
    Some((ShapeKind::Line, stroke))
}

pub fn detect_shape(stroke: &Stroke, hold_ms: f32) -> Option<(ShapeKind, Stroke)> {
    if !hold_ms.is_finite() || hold_ms < 400.0 {
        return None;
    }
    let (pts, t0, t1) = filter_finite_points(stroke)?;
    let perimeter = polyline_length(&pts)?;
    if perimeter < 12.0 {
        return None;
    }

    let first = pts[0];
    let last = pts[pts.len() - 1];
    let chord_len = dist(first, last);
    if !chord_len.is_finite() {
        return None;
    }

    let closed_thresh = (perimeter * 0.12).max(14.0);
    if chord_len <= closed_thresh && perimeter >= 32.0 {
        if let Some(ellipse) = detect_ellipse(&pts, perimeter, t0, t1) {
            return Some(ellipse);
        }
        if let Some(rect) = detect_rect(&pts, perimeter, t0, t1) {
            return Some(rect);
        }
    }

    if chord_len >= 12.0 {
        if let Some(arrow) = detect_arrow(&pts, t0, t1) {
            return Some(arrow);
        }
        if let Some(line) = detect_line(&pts, t0, t1) {
            return Some(line);
        }
    }

    None
}
