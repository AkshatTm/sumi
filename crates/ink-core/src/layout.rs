use std::collections::BTreeSet;

use crate::types::{Calibration, Point, Stroke};

pub type WordStrokes = (Vec<Stroke>, Vec<Stroke>);

struct StrokeItem {
    seg_id: usize,
    min_x: f32,
    max_x: f32,
    idx: usize,
}

struct XGroup {
    seg_id: usize,
    min_x: f32,
    max_x: f32,
    indices: Vec<usize>,
}

fn median_f32(values: &mut [f32]) -> f32 {
    if values.is_empty() {
        return 0.0;
    }
    values.sort_by(f32::total_cmp);
    let mid = values.len() / 2;
    if values.len().is_multiple_of(2) {
        0.5 * (values[mid - 1] + values[mid])
    } else {
        values[mid]
    }
}

fn collect_y_histogram(strokes: &[Stroke]) -> Option<(i32, Vec<f32>, f32)> {
    let mut min_y = f32::INFINITY;
    let mut max_y = f32::NEG_INFINITY;
    let mut has_pts = false;

    for stroke in strokes {
        for p in &stroke.points {
            if p.x.is_finite() && p.y.is_finite() {
                min_y = min_y.min(p.y);
                max_y = max_y.max(p.y);
                has_pts = true;
            }
        }
    }
    if !has_pts {
        return None;
    }

    let min_bin = min_y.floor() as i32;
    let max_bin = max_y.floor() as i32;
    let span = (max_bin.saturating_sub(min_bin)).saturating_add(1);
    if span <= 0 || span > 65_536 {
        return Some((min_bin, vec![1.0], max_y));
    }

    let bin_count = span as usize;
    let mut bins = vec![0.0f32; bin_count];

    for stroke in strokes {
        let mut prev: Option<(f32, f32)> = None;
        let mut count = 0usize;
        for p in &stroke.points {
            if !p.x.is_finite() || !p.y.is_finite() {
                continue;
            }
            count += 1;
            let Some(a) = prev else {
                prev = Some((p.x, p.y));
                continue;
            };
            let b = (p.x, p.y);
            prev = Some(b);
            let len = (b.0 - a.0).hypot(b.1 - a.1);
            if len <= 1e-6 {
                continue;
            }
            let y0 = a.1.min(b.1);
            let y1 = a.1.max(b.1);
            if y1 - y0 < 1e-4 {
                let k = y0.floor() as i32 - min_bin;
                if let Some(slot) = usize::try_from(k).ok().and_then(|i| bins.get_mut(i)) {
                    *slot += len;
                }
            } else {
                let k0 = y0.floor() as i32;
                let k1 = y1.floor() as i32;
                let dy = y1 - y0;
                for k in k0..=k1 {
                    let ov = (y1.min((k + 1) as f32) - y0.max(k as f32)).max(0.0);
                    if ov > 0.0 {
                        let idx = k - min_bin;
                        if let Some(slot) = usize::try_from(idx).ok().and_then(|i| bins.get_mut(i))
                        {
                            *slot += len * (ov / dy);
                        }
                    }
                }
            }
        }
        if count == 1 {
            if let Some((_, py)) = prev {
                let b = py.floor() as i32 - min_bin;
                if let Some(slot) = usize::try_from(b).ok().and_then(|i| bins.get_mut(i)) {
                    *slot += 1.0;
                }
            }
        }
    }

    Some((min_bin, bins, max_y))
}

pub fn measure_core_band_raw(strokes: &[Stroke]) -> (f32, f32) {
    let Some((min_bin, bins, max_y)) = collect_y_histogram(strokes) else {
        return (0.0, 0.0);
    };
    let n = bins.len();
    let mut smoothed = Vec::with_capacity(n);
    for i in 0..n {
        let prev = if i > 0 { bins[i - 1] } else { 0.0 };
        let next = if i + 1 < n { bins[i + 1] } else { 0.0 };
        smoothed.push((prev + bins[i] + next) / 3.0);
    }

    let mut peak_idx = 0usize;
    let mut peak_val = 0.0f32;
    for (i, &val) in smoothed.iter().enumerate() {
        if val > peak_val {
            peak_val = val;
            peak_idx = i;
        }
    }

    if peak_val <= 1e-6 {
        return (max_y, 0.0);
    }

    let primary_thresh = 0.40 * peak_val;
    let bridge_thresh = 0.20 * peak_val;

    let mut top = peak_idx;
    let mut i = peak_idx;
    while i > 0 {
        let next_i = i - 1;
        if smoothed[next_i] >= primary_thresh {
            top = next_i;
            i = next_i;
        } else if smoothed[next_i] >= bridge_thresh {
            let mut j = next_i;
            while j > 0 && smoothed[j - 1] >= bridge_thresh && smoothed[j - 1] < primary_thresh {
                j -= 1;
            }
            if j > 0 && smoothed[j - 1] >= primary_thresh {
                top = j - 1;
                i = j - 1;
            } else {
                break;
            }
        } else {
            break;
        }
    }

    let mut bot = peak_idx;
    let mut i = peak_idx;
    while i + 1 < n {
        let next_i = i + 1;
        if smoothed[next_i] >= primary_thresh {
            bot = next_i;
            i = next_i;
        } else if smoothed[next_i] >= bridge_thresh {
            let mut j = next_i;
            while j + 1 < n && smoothed[j + 1] >= bridge_thresh && smoothed[j + 1] < primary_thresh
            {
                j += 1;
            }
            if j + 1 < n && smoothed[j + 1] >= primary_thresh {
                bot = j + 1;
                i = j + 1;
            } else {
                break;
            }
        } else {
            break;
        }
    }

    let band_top = (min_bin + top as i32) as f32;
    let band_bot = (min_bin + bot as i32 + 1) as f32;
    (band_bot, band_bot - band_top)
}

pub fn estimate_core_zone(strokes: &[Stroke], calibration: &Calibration) -> (f32, f32) {
    let mut bottoms = Vec::new();
    let mut heights = Vec::new();
    for stroke in strokes {
        let mut s_min_y = f32::INFINITY;
        let mut s_max_y = f32::NEG_INFINITY;
        let mut has_pt = false;
        for p in &stroke.points {
            if p.x.is_finite() && p.y.is_finite() {
                s_min_y = s_min_y.min(p.y);
                s_max_y = s_max_y.max(p.y);
                has_pt = true;
            }
        }
        if has_pt {
            bottoms.push(s_max_y);
            heights.push(s_max_y - s_min_y);
        }
    }

    if bottoms.is_empty() {
        let h = if calibration.samples > 0 && calibration.x_height.is_finite() {
            calibration.x_height.max(4.0)
        } else {
            28.0
        };
        return (0.0, h);
    }

    let (baseline_raw, h_raw) = measure_core_band_raw(strokes);
    if calibration.samples > 0
        && calibration.x_height.is_finite()
        && calibration.x_height > 0.0
        && (h_raw < 0.4 * calibration.x_height || h_raw > 2.5 * calibration.x_height)
    {
        return (median_f32(&mut bottoms), calibration.x_height.max(4.0));
    }

    if h_raw < 2.0 {
        let fallback_h = (median_f32(&mut heights) * 0.6).max(4.0);
        return (baseline_raw, fallback_h);
    }

    (baseline_raw, h_raw)
}

pub fn estimate_slant_deg(strokes: &[Stroke], calibration: &Calibration) -> f32 {
    let mut weighted_sum = 0.0f32;
    let mut total_weight = 0.0f32;

    for stroke in strokes {
        let mut prev: Option<(f32, f32)> = None;
        for p in &stroke.points {
            if !p.x.is_finite() || !p.y.is_finite() {
                continue;
            }
            let Some(a) = prev else {
                prev = Some((p.x, p.y));
                continue;
            };
            let b = (p.x, p.y);
            prev = Some(b);
            let mut dx = b.0 - a.0;
            let mut dy = b.1 - a.1;
            let len = dx.hypot(dy);
            if len < 1e-4 {
                continue;
            }
            if dy < 0.0 {
                dx = -dx;
                dy = -dy;
            }
            let deg = (-dx).atan2(dy).to_degrees();
            if deg.abs() <= 35.0 {
                weighted_sum += len * deg;
                total_weight += len;
            }
        }
    }

    if total_weight <= 1e-6 {
        return if calibration.samples > 0 && calibration.slant_deg.is_finite() {
            calibration.slant_deg.clamp(-15.0, 15.0)
        } else {
            0.0
        };
    }

    let measured = weighted_sum / total_weight;
    let blended = if calibration.samples > 0 && calibration.slant_deg.is_finite() {
        0.7 * measured + 0.3 * calibration.slant_deg
    } else {
        measured
    };
    blended.clamp(-15.0, 15.0)
}

pub fn shear_strokes(strokes: &[Stroke], baseline_y: f32, slant_deg: f32) -> Vec<Stroke> {
    let tan_slant = if slant_deg.is_finite() && baseline_y.is_finite() {
        slant_deg.to_radians().tan()
    } else {
        0.0
    };
    strokes
        .iter()
        .map(|stroke| Stroke {
            points: stroke
                .points
                .iter()
                .map(|p| Point {
                    x: p.x - (baseline_y - p.y) * tan_slant,
                    y: p.y,
                    t: p.t,
                })
                .collect(),
        })
        .collect()
}

pub fn split_words(
    strokes: &[Stroke],
    raw_strokes: &[Stroke],
    h_measured: f32,
    calibration: &Calibration,
    forced_breaks: &[usize],
) -> (Vec<WordStrokes>, Option<f32>) {
    if strokes.is_empty() {
        return (Vec::new(), None);
    }

    let mut breaks = BTreeSet::new();
    for &b in forced_breaks {
        if b > 0 && b < strokes.len() {
            breaks.insert(b);
        }
    }

    let mut items = Vec::with_capacity(strokes.len());
    for (idx, stroke) in strokes.iter().enumerate() {
        let mut min_x = f32::INFINITY;
        let mut max_x = f32::NEG_INFINITY;
        for p in &stroke.points {
            if p.x.is_finite() && p.y.is_finite() {
                min_x = min_x.min(p.x);
                max_x = max_x.max(p.x);
            }
        }
        if !min_x.is_finite() {
            continue;
        }
        let seg_id = breaks.range(..=idx).count();
        items.push(StrokeItem {
            seg_id,
            min_x,
            max_x,
            idx,
        });
    }

    if items.is_empty() {
        return (Vec::new(), None);
    }

    items.sort_by(|a, b| {
        a.seg_id
            .cmp(&b.seg_id)
            .then_with(|| a.min_x.total_cmp(&b.min_x))
            .then_with(|| a.idx.cmp(&b.idx))
    });

    let mut x_groups: Vec<XGroup> = Vec::with_capacity(items.len());
    for item in items {
        if let Some(last) = x_groups.last_mut() {
            if last.seg_id == item.seg_id && item.min_x <= last.max_x {
                last.max_x = last.max_x.max(item.max_x);
                last.indices.push(item.idx);
                continue;
            }
        }
        x_groups.push(XGroup {
            seg_id: item.seg_id,
            min_x: item.min_x,
            max_x: item.max_x,
            indices: vec![item.idx],
        });
    }

    let safe_h = if h_measured.is_finite() && h_measured > 0.0 {
        h_measured
    } else {
        28.0
    };
    let base_gap = 0.6 * safe_h;
    let gap_threshold = if calibration.samples > 0
        && calibration.word_gap.is_finite()
        && calibration.word_gap >= 0.45 * safe_h
        && calibration.word_gap <= 0.9 * safe_h
    {
        0.7 * base_gap + 0.3 * calibration.word_gap
    } else {
        base_gap
    };

    let mut word_groups: Vec<XGroup> = Vec::with_capacity(x_groups.len());
    for grp in x_groups {
        if let Some(last) = word_groups.last_mut() {
            if last.seg_id == grp.seg_id && (grp.min_x - last.max_x) <= gap_threshold {
                last.max_x = last.max_x.max(grp.max_x);
                last.indices.extend(grp.indices);
                continue;
            }
        }
        word_groups.push(grp);
    }

    let mut inter_gaps = Vec::new();
    for pair in word_groups.windows(2) {
        let gap = pair[1].min_x - pair[0].max_x;
        if gap.is_finite() && gap > 0.0 {
            inter_gaps.push(gap);
        }
    }
    let median_word_gap = if inter_gaps.is_empty() {
        None
    } else {
        Some(median_f32(&mut inter_gaps))
    };

    let mut out = Vec::with_capacity(word_groups.len());
    for mut grp in word_groups {
        grp.indices.sort_unstable();
        let mut word_strokes = Vec::with_capacity(grp.indices.len());
        let mut word_raw = Vec::with_capacity(grp.indices.len());
        for idx in grp.indices {
            word_strokes.push(strokes[idx].clone());
            let raw = raw_strokes
                .get(idx)
                .cloned()
                .unwrap_or_else(|| strokes[idx].clone());
            word_raw.push(raw);
        }
        out.push((word_strokes, word_raw));
    }

    (out, median_word_gap)
}
