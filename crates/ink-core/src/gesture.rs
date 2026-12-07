use crate::types::{Point, Rect, Stroke};

fn is_finite_xy(p: &Point) -> bool {
    p.x.is_finite() && p.y.is_finite()
}

fn dist_to_segment_sq(px: f32, py: f32, ax: f32, ay: f32, bx: f32, by: f32) -> f32 {
    let dx = bx - ax;
    let dy = by - ay;
    let len_sq = dx * dx + dy * dy;
    if len_sq <= 1e-8 {
        let ox = px - ax;
        let oy = py - ay;
        return ox * ox + oy * oy;
    }
    let t = (((px - ax) * dx + (py - ay) * dy) / len_sq).clamp(0.0, 1.0);
    let proj_x = ax + t * dx;
    let proj_y = ay + t * dy;
    let rx = px - proj_x;
    let ry = py - proj_y;
    rx * rx + ry * ry
}

fn point_in_polygon(px: f32, py: f32, polygon: &[(f32, f32)]) -> bool {
    let mut inside = false;
    let mut j = polygon.len() - 1;
    for (i, &(xi, yi)) in polygon.iter().enumerate() {
        let (xj, yj) = polygon[j];
        let crosses = ((yi > py) != (yj > py)) && (px < (xj - xi) * (py - yi) / (yj - yi) + xi);
        if crosses {
            inside = !inside;
        }
        j = i;
    }
    inside
}

pub fn detect_scratch_out(strokes: &[Stroke], x_height_est: f32) -> Option<Rect> {
    if strokes.len() != 1 || !x_height_est.is_finite() || x_height_est <= 0.0 {
        return None;
    }
    let pts: Vec<(f32, f32)> = strokes[0]
        .points
        .iter()
        .filter(|p| is_finite_xy(p))
        .map(|p| (p.x, p.y))
        .collect();
    if pts.len() < 2 {
        return None;
    }

    let mut min_x = pts[0].0;
    let mut max_x = pts[0].0;
    let mut min_y = pts[0].1;
    let mut max_y = pts[0].1;
    let mut path_len = 0.0f32;

    for pair in pts.windows(2) {
        let a = pair[0];
        let b = pair[1];
        min_x = min_x.min(b.0);
        max_x = max_x.max(b.0);
        min_y = min_y.min(b.1);
        max_y = max_y.max(b.1);
        path_len += (b.0 - a.0).hypot(b.1 - a.1);
    }

    let w = max_x - min_x;
    let h = max_y - min_y;
    if w < x_height_est * 0.8 || h >= 1.5 * x_height_est || path_len < w * 2.5 {
        return None;
    }

    let min_reversal_px = 6.0f32;
    let mut dir = 0i8;
    let mut extreme_x = pts[0].0;
    let mut init_min = pts[0].0;
    let mut init_max = pts[0].0;
    let mut reversals = 0usize;

    for &(px, _) in &pts[1..] {
        if dir == 0 {
            init_min = init_min.min(px);
            init_max = init_max.max(px);
            if px - init_min >= min_reversal_px {
                dir = 1;
                extreme_x = px;
            } else if init_max - px >= min_reversal_px {
                dir = -1;
                extreme_x = px;
            }
        } else if dir > 0 {
            if px > extreme_x {
                extreme_x = px;
            } else if extreme_x - px >= min_reversal_px {
                reversals += 1;
                dir = -1;
                extreme_x = px;
            }
        } else if px < extreme_x {
            extreme_x = px;
        } else if px - extreme_x >= min_reversal_px {
            reversals += 1;
            dir = 1;
            extreme_x = px;
        }
    }

    if reversals >= 4 {
        Some(Rect {
            x: min_x,
            y: min_y,
            w,
            h,
        })
    } else {
        None
    }
}

pub fn hit_test(strokes: &[Stroke], x: f32, y: f32, radius: f32) -> Vec<usize> {
    if !x.is_finite() || !y.is_finite() || !radius.is_finite() || radius < 0.0 {
        return Vec::new();
    }
    let radius_sq = radius * radius;
    let mut hits = Vec::new();

    for (idx, stroke) in strokes.iter().enumerate() {
        let pts: Vec<(f32, f32)> = stroke
            .points
            .iter()
            .filter(|p| is_finite_xy(p))
            .map(|p| (p.x, p.y))
            .collect();
        if pts.is_empty() {
            continue;
        }

        let mut min_x = pts[0].0;
        let mut max_x = pts[0].0;
        let mut min_y = pts[0].1;
        let mut max_y = pts[0].1;
        for &(px, py) in &pts[1..] {
            min_x = min_x.min(px);
            max_x = max_x.max(px);
            min_y = min_y.min(py);
            max_y = max_y.max(py);
        }

        if x < min_x - radius || x > max_x + radius || y < min_y - radius || y > max_y + radius {
            continue;
        }

        let touched = if pts.len() == 1 {
            let dx = x - pts[0].0;
            let dy = y - pts[0].1;
            dx * dx + dy * dy <= radius_sq
        } else {
            pts.windows(2)
                .any(|w| dist_to_segment_sq(x, y, w[0].0, w[0].1, w[1].0, w[1].1) <= radius_sq)
        };

        if touched {
            hits.push(idx);
        }
    }

    hits
}

pub fn lasso_select(strokes: &[Stroke], polygon: &[(f32, f32)]) -> Vec<usize> {
    if polygon.len() < 3
        || polygon
            .iter()
            .any(|&(x, y)| !x.is_finite() || !y.is_finite())
    {
        return Vec::new();
    }

    let mut selected = Vec::new();
    for (idx, stroke) in strokes.iter().enumerate() {
        let pts: Vec<(f32, f32)> = stroke
            .points
            .iter()
            .filter(|p| is_finite_xy(p))
            .map(|p| (p.x, p.y))
            .collect();
        if pts.is_empty() {
            continue;
        }

        let mut inside_count = 0usize;
        let mut sum_x = 0.0f32;
        let mut sum_y = 0.0f32;
        for &(px, py) in &pts {
            sum_x += px;
            sum_y += py;
            if point_in_polygon(px, py, polygon) {
                inside_count += 1;
            }
        }
        let n = pts.len() as f32;
        let centroid_inside = point_in_polygon(sum_x / n, sum_y / n, polygon);

        if inside_count * 2 >= pts.len() || centroid_inside {
            selected.push(idx);
        }
    }

    selected
}
