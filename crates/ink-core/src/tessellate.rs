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

pub fn outline_path(strokes: &[Stroke], width: f32) -> Result<String, InkCoreError> {
    let vertices = tessellate(strokes, width)?;
    if vertices.is_empty() {
        return Ok(String::new());
    }

    let mut path_data = String::with_capacity(vertices.len() * 6);
    let (triangles, _) = vertices.as_chunks::<6>();
    for (idx, tri) in triangles.iter().enumerate() {
        if idx > 0 {
            path_data.push(' ');
        }
        write!(
            path_data,
            "M {:.2} {:.2} L {:.2} {:.2} L {:.2} {:.2} Z",
            clean_zero(tri[0]),
            clean_zero(tri[1]),
            clean_zero(tri[2]),
            clean_zero(tri[3]),
            clean_zero(tri[4]),
            clean_zero(tri[5]),
        )
        .map_err(|_| InkCoreError::TessellationFailed)?;
    }
    Ok(path_data)
}
