use ink_core::codec::decode_strokes;
use ink_core::tessellate::outline_path;
use ink_core::Stroke;

use crate::db::models::{InkWordRecord, SketchRecord};

const EXPORT_STROKE_WIDTH: f32 = 2.0;
const SKETCH_PADDING: f32 = 8.0;

fn ink_color(color: i64) -> &'static str {
    match color {
        1 => "#1f5fd1",
        2 => "#c62828",
        3 => "#b58900",
        _ => "#1a1a1a",
    }
}

fn path_markup(strokes: &[Stroke], fill: &str) -> String {
    match outline_path(strokes, EXPORT_STROKE_WIDTH) {
        Ok(data) if !data.is_empty() => format!("<path d=\"{data}\" fill=\"{fill}\"/>"),
        Ok(_) => String::new(),
        Err(err) => {
            tracing::warn!(error = %err, "failed to build svg outline");
            String::new()
        }
    }
}

fn decode(bytes: &[u8]) -> Option<Vec<Stroke>> {
    match decode_strokes(bytes) {
        Ok(strokes) => Some(strokes),
        Err(err) => {
            tracing::warn!(error = %err, "failed to decode stroke blob for export");
            None
        }
    }
}

fn positive(value: f64, fallback: f32) -> f32 {
    if value.is_finite() && value > 0.0 {
        value as f32
    } else {
        fallback
    }
}

pub fn ink_word_svg(word: &InkWordRecord) -> Option<String> {
    let strokes = decode(&word.strokes)?;
    let width = positive(word.width, 24.0);
    let height = positive(word.height, 20.0);
    let body = path_markup(&strokes, ink_color(word.color));
    Some(format!(
            "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 {width:.2} {height:.2}\" width=\"{width:.2}\" height=\"{height:.2}\">{body}</svg>"
        ))
}

fn bounds(strokes: &[Stroke]) -> Option<(f32, f32, f32, f32)> {
    let mut points = strokes.iter().flat_map(|stroke| stroke.points.iter());
    let first = points.next()?;
    let mut min_x = first.x;
    let mut max_x = first.x;
    let mut min_y = first.y;
    let mut max_y = first.y;
    for point in points {
        min_x = min_x.min(point.x);
        max_x = max_x.max(point.x);
        min_y = min_y.min(point.y);
        max_y = max_y.max(point.y);
    }
    Some((min_x, min_y, max_x, max_y))
}

pub fn sketch_svg(sketch: &SketchRecord) -> Option<String> {
    let strokes = decode(&sketch.strokes)?;
    let (min_x, min_y, max_x, max_y) = bounds(&strokes)?;
    let x = min_x - SKETCH_PADDING;
    let y = min_y - SKETCH_PADDING;
    let width = (max_x - min_x) + SKETCH_PADDING * 2.0;
    let height = (max_y - min_y) + SKETCH_PADDING * 2.0;
    let body = path_markup(&strokes, ink_color(0));
    Some(format!(
            "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"{x:.2} {y:.2} {width:.2} {height:.2}\" width=\"{width:.2}\" height=\"{height:.2}\">{body}</svg>"
        ))
}
