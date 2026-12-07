use core::fmt::Write;
use lyon_path::math::point;
use lyon_path::Path;
use lyon_tessellation::{
    BuffersBuilder, LineCap, LineJoin, StrokeOptions, StrokeTessellator, StrokeVertex,
    VertexBuffers,
};

use crate::types::{InkCoreError, Stroke};

fn validate_width(width: f32) -> Result<f32, InkCoreError> {
    if !width.is_finite() || width <= 0.0 {
        return Err(InkCoreError::InvalidStrokeWidth(width));
    }
    Ok(width)
}

fn clean_zero(value: f32) -> f32 {
    if (value * 100.0).round() == 0.0 {
        0.0
    } else {
        value
    }
}

fn build_stroke_path(strokes: &[Stroke]) -> Result<Option<Path>, InkCoreError> {
    let mut builder = Path::builder();
    let mut has_geometry = false;

    for stroke in strokes {
        for p in &stroke.points {
            if !p.x.is_finite() || !p.y.is_finite() {
                return Err(InkCoreError::TessellationFailed);
            }
        }

        let mut deduped: Vec<(f32, f32)> = Vec::with_capacity(stroke.points.len());
        for p in &stroke.points {
            match deduped.last() {
                Some(&(px, py)) if (p.x - px).hypot(p.y - py) <= 1e-5 => {}
                _ => deduped.push((p.x, p.y)),
            }
        }

        let Some(&first) = deduped.first() else {
            continue;
        };

        has_geometry = true;
        builder.begin(point(first.0, first.1));
        if deduped.len() == 1 {
            builder.line_to(point(first.0 + 0.01, first.1));
        } else {
            for &(x, y) in &deduped[1..] {
                builder.line_to(point(x, y));
            }
        }
        builder.end(false);
    }

    if !has_geometry {
        return Ok(None);
    }
    Ok(Some(builder.build()))
}

pub fn tessellate(strokes: &[Stroke], width: f32) -> Result<Vec<f32>, InkCoreError> {
    let width = validate_width(width)?;
    let Some(path) = build_stroke_path(strokes)? else {
        return Ok(Vec::new());
    };

    let mut buffers: VertexBuffers<[f32; 2], u32> = VertexBuffers::new();
    let mut tessellator = StrokeTessellator::new();
    let tolerance = (width * 0.02).clamp(1e-4, 0.05);
    let options = StrokeOptions::default()
        .with_line_cap(LineCap::Round)
        .with_line_join(LineJoin::Round)
        .with_line_width(width)
        .with_tolerance(tolerance);

    {
        let mut vertex_builder = BuffersBuilder::new(&mut buffers, |v: StrokeVertex| {
            [v.position().x, v.position().y]
        });
        tessellator
            .tessellate_path(&path, &options, &mut vertex_builder)
            .map_err(|_| InkCoreError::TessellationFailed)?;
    }

    let mut vertices = Vec::with_capacity(buffers.indices.len() * 2);
    for &idx in &buffers.indices {
        let pos = buffers
            .vertices
            .get(idx as usize)
            .ok_or(InkCoreError::TessellationFailed)?;
        vertices.push(pos[0]);
        vertices.push(pos[1]);
    }
    Ok(vertices)
}

fn push_u64(out: &mut String, mut n: u64) {
    let mut buf = [0u8; 20];
    let mut idx = buf.len();
    if n == 0 {
        out.push('0');
        return;
    }
    while n > 0 {
        idx -= 1;
        buf[idx] = b'0' + (n % 10) as u8;
        n /= 10;
    }
    if let Ok(s) = core::str::from_utf8(&buf[idx..]) {
        out.push_str(s);
    }
}

fn push_fixed2(out: &mut String, value: f32) -> Result<(), InkCoreError> {
    if !value.is_finite() {
        return Err(InkCoreError::TessellationFailed);
    }
    let scaled = ((value as f64) * 100.0).round();
    if scaled.abs() > 1e15 {
        return write!(out, "{:.2}", clean_zero(value))
            .map_err(|_| InkCoreError::TessellationFailed);
    }
    let cents = scaled as i64;
    if cents == 0 {
        out.push_str("0.00");
        return Ok(());
    }
    if cents < 0 {
        out.push('-');
    }
    let abs_cents = cents.unsigned_abs();
    let whole = abs_cents / 100;
    let frac = (abs_cents % 100) as u8;
    push_u64(out, whole);
    out.push('.');
    out.push((b'0' + frac / 10) as char);
    out.push((b'0' + frac % 10) as char);
    Ok(())
}

pub fn outline_path(strokes: &[Stroke], width: f32) -> Result<String, InkCoreError> {
    let vertices = tessellate(strokes, width)?;
    if vertices.is_empty() {
        return Ok(String::new());
    }

    let mut path_data = String::with_capacity(vertices.len() * 8);
    let (triangles, _) = vertices.as_chunks::<6>();
    for (idx, tri) in triangles.iter().enumerate() {
        if idx > 0 {
            path_data.push(' ');
        }
        path_data.push_str("M ");
        push_fixed2(&mut path_data, tri[0])?;
        path_data.push(' ');
        push_fixed2(&mut path_data, tri[1])?;
        path_data.push_str(" L ");
        push_fixed2(&mut path_data, tri[2])?;
        path_data.push(' ');
        push_fixed2(&mut path_data, tri[3])?;
        path_data.push_str(" L ");
        push_fixed2(&mut path_data, tri[4])?;
        path_data.push(' ');
        push_fixed2(&mut path_data, tri[5])?;
        path_data.push_str(" Z");
    }
    Ok(path_data)
}
