use js_sys::{Float32Array, Uint32Array, Uint8Array};
use wasm_bindgen::prelude::*;

use crate::codec::{decode_strokes, encode_strokes};
use crate::tessellate::{outline_path, tessellate};
use crate::types::{InkCoreError, Point, Stroke};

#[wasm_bindgen]
pub struct DecodedStrokes {
    points: Vec<f32>,
    offsets: Vec<u32>,
}

#[wasm_bindgen]
impl DecodedStrokes {
    pub fn points(&self) -> Float32Array {
        Float32Array::from(self.points.as_slice())
    }

    pub fn offsets(&self) -> Uint32Array {
        Uint32Array::from(self.offsets.as_slice())
    }
}

fn to_js_error(err: InkCoreError) -> JsValue {
    JsValue::from_str(&err.to_string())
}

fn strokes_from_flat(points: &[f32], offsets: &[u32]) -> Result<Vec<Stroke>, InkCoreError> {
    if !points.len().is_multiple_of(3) {
        return Err(InkCoreError::InvalidBuffer(
            "points length must be a multiple of 3",
        ));
    }
    if offsets.is_empty() {
        return Ok(Vec::new());
    }

    let total_points = points.len() / 3;
    let mut prev_offset = 0usize;
    for (idx, &raw_offset) in offsets.iter().enumerate() {
        let offset = raw_offset as usize;
        if offset > total_points {
            return Err(InkCoreError::InvalidBuffer("stroke offset out of bounds"));
        }
        if idx > 0 && offset < prev_offset {
            return Err(InkCoreError::InvalidBuffer("stroke offsets must be sorted"));
        }
        prev_offset = offset;
    }

    let mut strokes = Vec::with_capacity(offsets.len());
    for (idx, &start_raw) in offsets.iter().enumerate() {
        let start = start_raw as usize;
        let end = offsets
            .get(idx + 1)
            .map(|&v| v as usize)
            .unwrap_or(total_points);
        let slice = points
            .get(start * 3..end * 3)
            .ok_or(InkCoreError::InvalidBuffer("point slice out of bounds"))?;
        let (triples, _) = slice.as_chunks::<3>();
        let stroke_points = triples
            .iter()
            .map(|triple| Point {
                x: triple[0],
                y: triple[1],
                t: triple[2],
            })
            .collect();
        strokes.push(Stroke {
            points: stroke_points,
        });
    }
    Ok(strokes)
}

fn strokes_to_flat(strokes: &[Stroke]) -> Result<DecodedStrokes, InkCoreError> {
    let total_points: usize = strokes.iter().map(|s| s.points.len()).sum();
    let mut points = Vec::with_capacity(total_points * 3);
    let mut offsets = Vec::with_capacity(strokes.len());
    let mut cursor = 0usize;
    for stroke in strokes {
        let offset = u32::try_from(cursor)
            .map_err(|_| InkCoreError::InvalidBuffer("stroke offset exceeds u32"))?;
        offsets.push(offset);
        for p in &stroke.points {
            points.push(p.x);
            points.push(p.y);
            points.push(p.t);
        }
        cursor += stroke.points.len();
    }
    Ok(DecodedStrokes { points, offsets })
}

#[wasm_bindgen]
pub fn tessellate_flat(
    points: &[f32],
    offsets: &[u32],
    width: f32,
) -> Result<Float32Array, JsValue> {
    let strokes = strokes_from_flat(points, offsets).map_err(to_js_error)?;
    let vertices = tessellate(&strokes, width).map_err(to_js_error)?;
    Ok(Float32Array::from(vertices.as_slice()))
}

#[wasm_bindgen]
pub fn outline_path_flat(points: &[f32], offsets: &[u32], width: f32) -> Result<String, JsValue> {
    let strokes = strokes_from_flat(points, offsets).map_err(to_js_error)?;
    outline_path(&strokes, width).map_err(to_js_error)
}

#[wasm_bindgen]
pub fn encode_strokes_flat(points: &[f32], offsets: &[u32]) -> Result<Uint8Array, JsValue> {
    let strokes = strokes_from_flat(points, offsets).map_err(to_js_error)?;
    let encoded = encode_strokes(&strokes);
    Ok(Uint8Array::from(encoded.as_slice()))
}

#[wasm_bindgen]
pub fn decode_strokes_flat(bytes: &[u8]) -> Result<DecodedStrokes, JsValue> {
    let strokes = decode_strokes(bytes).map_err(to_js_error)?;
    strokes_to_flat(&strokes).map_err(to_js_error)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn flat_buffer_validation_and_round_trip() {
        assert!(matches!(
            strokes_from_flat(&[1.0, 2.0], &[0]),
            Err(InkCoreError::InvalidBuffer(_))
        ));
        assert!(matches!(
            strokes_from_flat(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[1, 0]),
            Err(InkCoreError::InvalidBuffer(_))
        ));
        assert!(matches!(
            strokes_from_flat(&[1.0, 2.0, 3.0], &[2]),
            Err(InkCoreError::InvalidBuffer(_))
        ));
        assert!(strokes_from_flat(&[], &[]).unwrap().is_empty());

        let pts = [10.0, 20.0, 0.0, 12.0, 22.0, 5.0, 30.0, 40.0, 10.0];
        let offsets = [0, 2];
        let strokes = strokes_from_flat(&pts, &offsets).unwrap();
        assert_eq!(strokes.len(), 2);
        assert_eq!(strokes[0].points.len(), 2);
        assert_eq!(strokes[1].points.len(), 1);

        let flat = strokes_to_flat(&strokes).unwrap();
        assert_eq!(flat.points, pts);
        assert_eq!(flat.offsets, offsets);
    }
}
