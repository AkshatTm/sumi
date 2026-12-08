use crate::calibrate::{update_calibration, MeasuredLine};
use crate::gesture::detect_scratch_out;
use crate::layout::{estimate_core_zone, estimate_slant_deg, shear_strokes, split_words};
use crate::smooth::smooth_strokes;
use crate::types::{Calibration, CommitResult, InkWord, LayoutParams, Point, SizeLevel, Stroke};

pub fn size_level_factor(level: SizeLevel) -> f32 {
    match level {
        SizeLevel::Small => 0.35,
        SizeLevel::Body => 0.45,
        SizeLevel::SubHeading => 0.75,
        SizeLevel::Heading => 1.15,
    }
}

fn strokes_bounds(strokes: &[Stroke]) -> Option<(f32, f32, f32, f32)> {
    let mut min_x = f32::INFINITY;
    let mut max_x = f32::NEG_INFINITY;
    let mut min_y = f32::INFINITY;
    let mut max_y = f32::NEG_INFINITY;
    let mut has_pt = false;

    for stroke in strokes {
        for p in &stroke.points {
            if p.x.is_finite() && p.y.is_finite() {
                min_x = min_x.min(p.x);
                max_x = max_x.max(p.x);
                min_y = min_y.min(p.y);
                max_y = max_y.max(p.y);
                has_pt = true;
            }
        }
    }

    if has_pt {
        Some((min_x, max_x, min_y, max_y))
    } else {
        None
    }
}

fn point_line_dist_sq(p: Point, a: Point, b: Point) -> f32 {
    let dx = b.x - a.x;
    let dy = b.y - a.y;
    let len_sq = dx * dx + dy * dy;
    if len_sq <= 1e-8 {
        let ox = p.x - a.x;
        let oy = p.y - a.y;
        return ox * ox + oy * oy;
    }
    let cross = (p.x - a.x) * dy - (p.y - a.y) * dx;
    (cross * cross) / len_sq
}

fn rdp_mark(points: &[Point], start: usize, end: usize, eps_sq: f32, keep: &mut [bool]) {
    if end <= start + 1 {
        return;
    }
    let a = points[start];
    let b = points[end];
    let mut best_idx = start;
    let mut best_dist_sq = 0.0f32;
    for (i, &p) in points.iter().enumerate().take(end).skip(start + 1) {
        let d_sq = point_line_dist_sq(p, a, b);
        if d_sq > best_dist_sq {
            best_dist_sq = d_sq;
            best_idx = i;
        }
    }
    if best_dist_sq > eps_sq {
        keep[best_idx] = true;
        rdp_mark(points, start, best_idx, eps_sq, keep);
        rdp_mark(points, best_idx, end, eps_sq, keep);
    }
}

fn simplify_scaled_stroke(points: Vec<Point>) -> Vec<Point> {
    if points.len() <= 2 {
        return points;
    }
    let mut keep = vec![false; points.len()];
    keep[0] = true;
    keep[points.len() - 1] = true;
    let eps_sq = 0.18f32 * 0.18f32;
    rdp_mark(&points, 0, points.len() - 1, eps_sq, &mut keep);
    points
        .into_iter()
        .zip(keep)
        .filter_map(|(p, k)| if k { Some(p) } else { None })
        .collect()
}

fn ascender_extent_limits(level: SizeLevel, rule_spacing: f32) -> (f32, f32) {
    let (min_lines, max_lines) = match level {
        SizeLevel::Small | SizeLevel::Body => (0.0, 0.9),
        SizeLevel::SubHeading => (1.12, 1.9),
        SizeLevel::Heading => (2.12, 2.9),
    };
    (min_lines * rule_spacing, max_lines * rule_spacing)
}

fn fit_ascender_span(
    groups: &mut [(Vec<Stroke>, Vec<Stroke>)],
    level: SizeLevel,
    rule_spacing: f32,
) {
    let core_extent = size_level_factor(level) * rule_spacing;
    let top = groups
        .iter()
        .flat_map(|(strokes, _)| strokes.iter())
        .flat_map(|s| s.points.iter())
        .map(|p| p.y)
        .fold(f32::INFINITY, f32::min);
    if !top.is_finite() {
        return;
    }
    let extent = -top;
    if extent <= core_extent * 1.15 {
        return;
    }
    let (min_extent, max_extent) = ascender_extent_limits(level, rule_spacing);
    let target = extent.clamp(min_extent, max_extent).max(core_extent * 1.15);
    if (target - extent).abs() < 1e-3 {
        return;
    }
    let gain = (target - core_extent) / (extent - core_extent);
    for (strokes, _) in groups.iter_mut() {
        for p in strokes.iter_mut().flat_map(|s| s.points.iter_mut()) {
            if p.y < -core_extent {
                p.y = -core_extent + (p.y + core_extent) * gain;
            }
        }
    }
}

pub(crate) fn build_ink_word(
    mut strokes: Vec<Stroke>,
    raw_strokes: Vec<Stroke>,
) -> Option<InkWord> {
    let (min_x, max_x, min_y, max_y) = strokes_bounds(&strokes)?;
    for stroke in &mut strokes {
        for p in &mut stroke.points {
            p.x -= min_x;
        }
    }
    let width = (max_x - min_x).max(0.0);
    let baseline = (-min_y).max(0.0);
    let height = (max_y - min_y).max(1.0);
    Some(InkWord {
        strokes,
        raw_strokes,
        width,
        height,
        baseline,
    })
}

pub fn normalize_line(
    strokes: &[Stroke],
    calibration: &Calibration,
    params: &LayoutParams,
) -> CommitResult {
    normalize_line_with_breaks(strokes, &[], calibration, params).0
}

pub fn normalize_line_with_breaks(
    strokes: &[Stroke],
    forced_breaks: &[usize],
    calibration: &Calibration,
    params: &LayoutParams,
) -> (CommitResult, Option<Calibration>) {
    if strokes.is_empty() {
        return (CommitResult::Empty, None);
    }

    let smoothed = smooth_strokes(strokes);
    if smoothed.iter().all(|s| s.points.is_empty()) {
        return (CommitResult::Empty, None);
    }

    let x_height_est = if calibration.x_height.is_finite() && calibration.x_height > 0.0 {
        calibration.x_height
    } else {
        28.0
    };
    if let Some(hit_rect) = detect_scratch_out(&smoothed, x_height_est) {
        return (CommitResult::ScratchOut { hit_rect }, None);
    }

    let (baseline_y, h_measured) = estimate_core_zone(&smoothed, calibration);
    let slant_deg = estimate_slant_deg(&smoothed, calibration);
    let aligned = if params.slant_correction {
        shear_strokes(&smoothed, baseline_y, slant_deg)
    } else {
        smoothed
    };

    let (word_groups, median_word_gap) =
        split_words(&aligned, strokes, h_measured, calibration, forced_breaks);
    if word_groups.is_empty() {
        return (CommitResult::Empty, None);
    }

    let rule_spacing = if params.rule_spacing.is_finite() && params.rule_spacing > 0.0 {
        params.rule_spacing
    } else {
        28.0
    };
    let safe_h = if h_measured.is_finite() && h_measured > 0.0 {
        h_measured
    } else {
        28.0
    };
    let scale = (size_level_factor(params.level) * rule_spacing) / safe_h;

    let mut scaled_groups: Vec<(Vec<Stroke>, Vec<Stroke>)> = word_groups
        .into_iter()
        .map(|(word_strokes, word_raw)| {
            let scaled_strokes: Vec<Stroke> = word_strokes
                .into_iter()
                .map(|s| {
                    let scaled_pts: Vec<Point> = s
                        .points
                        .into_iter()
                        .map(|p| Point {
                            x: p.x * scale,
                            y: (p.y - baseline_y) * scale,
                            t: p.t,
                        })
                        .collect();
                    Stroke {
                        points: simplify_scaled_stroke(scaled_pts),
                    }
                })
                .collect();
            (scaled_strokes, word_raw)
        })
        .collect();
    fit_ascender_span(&mut scaled_groups, params.level, rule_spacing);

    let mut words = Vec::with_capacity(scaled_groups.len());
    for (scaled_strokes, word_raw) in scaled_groups {
        if let Some(word) = build_ink_word(scaled_strokes, word_raw) {
            words.push(word);
        }
    }

    if words.is_empty() {
        return (CommitResult::Empty, None);
    }

    let updated = update_calibration(
        *calibration,
        MeasuredLine {
            x_height: safe_h,
            slant_deg,
            word_gap: median_word_gap,
        },
    );
    (CommitResult::Words(words), Some(updated))
}

pub fn join_words(words: &[InkWord], gap: f32) -> Option<InkWord> {
    if words.is_empty() {
        return None;
    }
    let safe_gap = if gap.is_finite() && gap >= 0.0 {
        gap
    } else {
        0.0
    };

    let mut combined_strokes = Vec::new();
    let mut combined_raw = Vec::new();
    let mut cursor_x = 0.0f32;

    for word in words {
        let Some((w_min_x, w_max_x, _, _)) = strokes_bounds(&word.strokes) else {
            continue;
        };
        let shift_x = cursor_x - w_min_x;
        for stroke in &word.strokes {
            combined_strokes.push(Stroke {
                points: stroke
                    .points
                    .iter()
                    .map(|p| Point {
                        x: p.x + shift_x,
                        y: p.y,
                        t: p.t,
                    })
                    .collect(),
            });
        }
        combined_raw.extend(word.raw_strokes.iter().cloned());
        cursor_x += (w_max_x - w_min_x).max(0.0) + safe_gap;
    }

    build_ink_word(combined_strokes, combined_raw)
}

pub fn split_word(word: &InkWord) -> Vec<InkWord> {
    let mut items: Vec<(f32, f32, usize)> = Vec::new();
    for (idx, stroke) in word.strokes.iter().enumerate() {
        let mut min_x = f32::INFINITY;
        let mut max_x = f32::NEG_INFINITY;
        for p in &stroke.points {
            if p.x.is_finite() && p.y.is_finite() {
                min_x = min_x.min(p.x);
                max_x = max_x.max(p.x);
            }
        }
        if min_x.is_finite() {
            items.push((min_x, max_x, idx));
        }
    }

    if items.is_empty() {
        return Vec::new();
    }

    items.sort_by(|a, b| a.0.total_cmp(&b.0).then_with(|| a.2.cmp(&b.2)));

    let mut groups: Vec<(f32, f32, Vec<usize>)> = Vec::new();
    for (min_x, max_x, idx) in items {
        if let Some(last) = groups.last_mut() {
            if min_x <= last.1 {
                last.1 = last.1.max(max_x);
                last.2.push(idx);
                continue;
            }
        }
        groups.push((min_x, max_x, vec![idx]));
    }

    if groups.len() <= 1 {
        return build_ink_word(word.strokes.clone(), word.raw_strokes.clone())
            .into_iter()
            .collect();
    }

    let mut best_split = 0usize;
    let mut best_gap = f32::NEG_INFINITY;
    for k in 0..groups.len() - 1 {
        let gap = groups[k + 1].0 - groups[k].1;
        if gap > best_gap {
            best_gap = gap;
            best_split = k;
        }
    }

    let mut left_indices: Vec<usize> = groups[..=best_split]
        .iter()
        .flat_map(|g| g.2.iter().copied())
        .collect();
    let mut right_indices: Vec<usize> = groups[best_split + 1..]
        .iter()
        .flat_map(|g| g.2.iter().copied())
        .collect();
    left_indices.sort_unstable();
    right_indices.sort_unstable();

    let has_matching_raw = word.raw_strokes.len() == word.strokes.len();
    let collect_half = |indices: &[usize]| -> Option<InkWord> {
        let strokes: Vec<Stroke> = indices.iter().map(|&i| word.strokes[i].clone()).collect();
        let raw_strokes = if has_matching_raw {
            indices
                .iter()
                .map(|&i| word.raw_strokes[i].clone())
                .collect()
        } else {
            Vec::new()
        };
        build_ink_word(strokes, raw_strokes)
    };

    let mut result = Vec::with_capacity(2);
    if let Some(left) = collect_half(&left_indices) {
        result.push(left);
    }
    if let Some(right) = collect_half(&right_indices) {
        result.push(right);
    }
    result
}
