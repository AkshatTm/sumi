use js_sys::{Float32Array, Uint32Array, Uint8Array};
use serde::{Deserialize, Serialize};
use wasm_bindgen::prelude::*;

use crate::codec::{decode_strokes, encode_strokes};
use crate::gesture::{hit_test, lasso_select};
use crate::normalize::{build_ink_word, join_words, normalize_line_with_breaks, split_word};
use crate::shape::detect_shape;
use crate::tessellate::{outline_path, tessellate};
use crate::types::{
    Calibration, CommitResult, InkCoreError, InkWord, LayoutParams, Point, Rect, ShapeKind, Stroke,
};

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

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct NormalizedWordPayload {
    width: f32,
    height: f32,
    baseline: f32,
    svg_path: String,
    strokes_bytes: Vec<u8>,
    raw_strokes_bytes: Vec<u8>,
}

#[derive(Debug, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
enum NormalizeLinePayload {
    #[serde(rename_all = "camelCase")]
    Words {
        words: Vec<NormalizedWordPayload>,
        updated_calibration: Calibration,
    },
    #[serde(rename_all = "camelCase")]
    ScratchOut {
        hit_rect: Rect,
    },
    Empty,
}

#[derive(Debug, Deserialize)]
#[serde(untagged)]
enum EncodedWordInput {
    Bytes(Vec<u8>),
    Object {
        #[serde(alias = "strokesBytes")]
        strokes: Vec<u8>,
        #[serde(default, alias = "rawStrokesBytes")]
        raw_strokes: Vec<u8>,
    },
}

#[derive(Debug, Serialize, Deserialize)]
struct DetectedShapePayload {
    kind: ShapeKind,
    points: Vec<f32>,
}

fn to_js_error(err: InkCoreError) -> JsValue {
    JsValue::from_str(&err.to_string())
}

fn word_to_payload(word: &InkWord, width: f32) -> Result<NormalizedWordPayload, InkCoreError> {
    let svg_path = outline_path(&word.strokes, width)?;
    let strokes_bytes = encode_strokes(&word.strokes);
    let raw_strokes_bytes = encode_strokes(&word.raw_strokes);
    Ok(NormalizedWordPayload {
        width: word.width,
        height: word.height,
        baseline: word.baseline,
        svg_path,
        strokes_bytes,
        raw_strokes_bytes,
    })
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

fn usize_vec_to_u32(indices: Vec<usize>) -> Result<Vec<u32>, InkCoreError> {
    indices
        .into_iter()
        .map(|idx| {
            u32::try_from(idx).map_err(|_| InkCoreError::InvalidBuffer("stroke index exceeds u32"))
        })
        .collect()
}

fn normalize_line_json_inner(
    points: &[f32],
    offsets: &[u32],
    forced_breaks: &[u32],
    calibration_json: &str,
    params_json: &str,
) -> Result<String, InkCoreError> {
    let strokes = strokes_from_flat(points, offsets)?;
    let calibration: Calibration = serde_json::from_str(calibration_json)
        .map_err(|e| InkCoreError::InvalidJson(e.to_string()))?;
    let params: LayoutParams =
        serde_json::from_str(params_json).map_err(|e| InkCoreError::InvalidJson(e.to_string()))?;
    let _ = outline_path(&[], params.stroke_width)?;

    let breaks: Vec<usize> = forced_breaks.iter().map(|&b| b as usize).collect();
    let (result, updated_cal) =
        normalize_line_with_breaks(&strokes, &breaks, &calibration, &params);

    let payload = match result {
        CommitResult::Words(words) => {
            let mut word_payloads = Vec::with_capacity(words.len());
            for word in &words {
                word_payloads.push(word_to_payload(word, params.stroke_width)?);
            }
            NormalizeLinePayload::Words {
                words: word_payloads,
                updated_calibration: updated_cal.unwrap_or(calibration),
            }
        }
        CommitResult::ScratchOut { hit_rect } => NormalizeLinePayload::ScratchOut { hit_rect },
        CommitResult::Empty => NormalizeLinePayload::Empty,
    };

    serde_json::to_string(&payload).map_err(|e| InkCoreError::InvalidJson(e.to_string()))
}

fn outline_from_encoded_inner(encoded: &[u8], width: f32) -> Result<String, InkCoreError> {
    let strokes = decode_strokes(encoded)?;
    outline_path(&strokes, width)
}

fn hit_test_flat_inner(
    points: &[f32],
    offsets: &[u32],
    x: f32,
    y: f32,
    radius: f32,
) -> Result<Vec<u32>, InkCoreError> {
    let strokes = strokes_from_flat(points, offsets)?;
    usize_vec_to_u32(hit_test(&strokes, x, y, radius))
}

fn lasso_select_flat_inner(
    points: &[f32],
    offsets: &[u32],
    polygon_xy: &[f32],
) -> Result<Vec<u32>, InkCoreError> {
    if !polygon_xy.len().is_multiple_of(2) {
        return Err(InkCoreError::InvalidBuffer(
            "polygon_xy length must be a multiple of 2",
        ));
    }
    let strokes = strokes_from_flat(points, offsets)?;
    let (pairs, _) = polygon_xy.as_chunks::<2>();
    let polygon: Vec<(f32, f32)> = pairs.iter().map(|pair| (pair[0], pair[1])).collect();
    usize_vec_to_u32(lasso_select(&strokes, &polygon))
}

fn join_encoded_words_inner(
    encoded_words_json: &str,
    gap: f32,
    width: f32,
) -> Result<String, InkCoreError> {
    let _ = outline_path(&[], width)?;
    let inputs: Vec<EncodedWordInput> = serde_json::from_str(encoded_words_json)
        .map_err(|e| InkCoreError::InvalidJson(e.to_string()))?;

    let mut words = Vec::with_capacity(inputs.len());
    for item in inputs {
        let (strokes_bytes, raw_bytes) = match item {
            EncodedWordInput::Bytes(b) => (b, Vec::new()),
            EncodedWordInput::Object {
                strokes,
                raw_strokes,
            } => (strokes, raw_strokes),
        };
        let strokes = decode_strokes(&strokes_bytes)?;
        let raw_strokes = if raw_bytes.is_empty() {
            Vec::new()
        } else {
            decode_strokes(&raw_bytes)?
        };
        if let Some(word) = build_ink_word(strokes, raw_strokes) {
            words.push(word);
        }
    }

    let joined_payload = match join_words(&words, gap) {
        Some(joined) => Some(word_to_payload(&joined, width)?),
        None => None,
    };
    serde_json::to_string(&joined_payload).map_err(|e| InkCoreError::InvalidJson(e.to_string()))
}

fn split_encoded_word_inner(encoded: &[u8], width: f32) -> Result<String, InkCoreError> {
    let _ = outline_path(&[], width)?;
    let strokes = decode_strokes(encoded)?;
    let Some(word) = build_ink_word(strokes, Vec::new()) else {
        return Ok("[]".to_string());
    };
    let parts = split_word(&word);
    let mut payloads = Vec::with_capacity(parts.len());
    for part in &parts {
        payloads.push(word_to_payload(part, width)?);
    }
    serde_json::to_string(&payloads).map_err(|e| InkCoreError::InvalidJson(e.to_string()))
}

pub fn detect_shape_json_inner(points: &[f32], hold_ms: f32) -> Result<String, InkCoreError> {
    if !points.len().is_multiple_of(3) {
        return Err(InkCoreError::InvalidBuffer(
            "points length must be a multiple of 3",
        ));
    }
    let (triples, _) = points.as_chunks::<3>();
    let stroke = Stroke {
        points: triples
            .iter()
            .map(|triple| Point {
                x: triple[0],
                y: triple[1],
                t: triple[2],
            })
            .collect(),
    };
    let Some((kind, ideal)) = detect_shape(&stroke, hold_ms) else {
        return Ok("null".to_string());
    };
    let mut flat = Vec::with_capacity(ideal.points.len() * 3);
    for p in &ideal.points {
        flat.push(p.x);
        flat.push(p.y);
        flat.push(p.t);
    }
    let payload = DetectedShapePayload { kind, points: flat };
    serde_json::to_string(&payload).map_err(|e| InkCoreError::InvalidJson(e.to_string()))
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

#[wasm_bindgen]
pub fn normalize_line_wasm(
    points: &[f32],
    offsets: &[u32],
    forced_breaks: &[u32],
    calibration_json: &str,
    params_json: &str,
) -> Result<String, JsValue> {
    normalize_line_json_inner(
        points,
        offsets,
        forced_breaks,
        calibration_json,
        params_json,
    )
    .map_err(to_js_error)
}

#[wasm_bindgen]
pub fn outline_from_encoded_wasm(encoded: &[u8], width: f32) -> Result<String, JsValue> {
    outline_from_encoded_inner(encoded, width).map_err(to_js_error)
}

#[wasm_bindgen]
pub fn hit_test_flat(
    points: &[f32],
    offsets: &[u32],
    x: f32,
    y: f32,
    radius: f32,
) -> Result<Uint32Array, JsValue> {
    let hits = hit_test_flat_inner(points, offsets, x, y, radius).map_err(to_js_error)?;
    Ok(Uint32Array::from(hits.as_slice()))
}

#[wasm_bindgen]
pub fn lasso_select_flat(
    points: &[f32],
    offsets: &[u32],
    polygon_xy: &[f32],
) -> Result<Uint32Array, JsValue> {
    let selected = lasso_select_flat_inner(points, offsets, polygon_xy).map_err(to_js_error)?;
    Ok(Uint32Array::from(selected.as_slice()))
}

#[wasm_bindgen]
pub fn join_encoded_words_wasm(
    encoded_words_json: &str,
    gap: f32,
    width: f32,
) -> Result<String, JsValue> {
    join_encoded_words_inner(encoded_words_json, gap, width).map_err(to_js_error)
}

#[wasm_bindgen]
pub fn split_encoded_word_wasm(encoded: &[u8], width: f32) -> Result<String, JsValue> {
    split_encoded_word_inner(encoded, width).map_err(to_js_error)
}

#[wasm_bindgen]
pub fn detect_shape_wasm(points: &[f32], hold_ms: f32) -> Result<String, JsValue> {
    detect_shape_json_inner(points, hold_ms).map_err(to_js_error)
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

    #[test]
    fn wasm_json_contracts_and_helpers_match_ts_types() {
        let cal_json = r#"{"xHeight":28,"slantDeg":0,"wordGap":16.8,"samples":0}"#;
        let params_json =
            r#"{"ruleSpacing":28,"level":"Body","strokeWidth":2,"slantCorrection":true}"#;

        let empty_json = normalize_line_json_inner(&[], &[], &[], cal_json, params_json).unwrap();
        let empty_val: serde_json::Value = serde_json::from_str(&empty_json).unwrap();
        assert_eq!(empty_val["kind"], "empty");

        let scratch_pts = [
            10.0f32, 100.0, 0.0, 70.0, 102.0, 10.0, 12.0, 104.0, 20.0, 68.0, 106.0, 30.0, 14.0,
            108.0, 40.0, 72.0, 110.0, 50.0,
        ];
        let scratch_json =
            normalize_line_json_inner(&scratch_pts, &[0], &[], cal_json, params_json).unwrap();
        let scratch_val: serde_json::Value = serde_json::from_str(&scratch_json).unwrap();
        assert_eq!(scratch_val["kind"], "scratchOut");
        assert!(scratch_val["hitRect"]["w"].as_f64().unwrap() > 50.0);

        let pts = [
            10.0f32, 110.0, 0.0, 20.0, 140.0, 10.0, 22.0, 110.0, 20.0, 30.0, 140.0, 30.0, 100.0,
            110.0, 40.0, 110.0, 140.0, 50.0, 112.0, 110.0, 60.0, 120.0, 140.0, 70.0,
        ];
        let offsets = [0u32, 2, 4, 6];
        let norm_json =
            normalize_line_json_inner(&pts, &offsets, &[], cal_json, params_json).unwrap();
        let norm_val: serde_json::Value = serde_json::from_str(&norm_json).unwrap();
        assert_eq!(norm_val["kind"], "words");
        assert_eq!(norm_val["updatedCalibration"]["samples"], 1);
        assert!(norm_val["updatedCalibration"]["xHeight"].is_number());
        assert!(norm_val["updatedCalibration"]["slantDeg"].is_number());
        assert!(norm_val["updatedCalibration"]["wordGap"].is_number());

        let words_arr = norm_val["words"].as_array().unwrap();
        assert_eq!(words_arr.len(), 2);
        let w0_bytes: Vec<u8> =
            serde_json::from_value(words_arr[0]["strokesBytes"].clone()).unwrap();
        let w1_bytes: Vec<u8> =
            serde_json::from_value(words_arr[1]["strokesBytes"].clone()).unwrap();
        assert!(words_arr[0]["svgPath"].as_str().unwrap().starts_with("M "));
        assert!(words_arr[0]["rawStrokesBytes"].is_array());

        let outline = outline_from_encoded_inner(&w0_bytes, 2.0).unwrap();
        let decoded_w0 = decode_strokes(&w0_bytes).unwrap();
        assert_eq!(outline, outline_path(&decoded_w0, 2.0).unwrap());
        assert_eq!(
            outline.split('Z').count(),
            words_arr[0]["svgPath"].as_str().unwrap().split('Z').count()
        );

        let joined_input = serde_json::to_string(&vec![w0_bytes, w1_bytes]).unwrap();
        let joined_json = join_encoded_words_inner(&joined_input, 12.0, 2.0).unwrap();
        let joined_val: NormalizedWordPayload = serde_json::from_str(&joined_json).unwrap();
        assert!(joined_val.svg_path.starts_with("M "));

        let split_json = split_encoded_word_inner(&joined_val.strokes_bytes, 2.0).unwrap();
        let split_vals: Vec<NormalizedWordPayload> = serde_json::from_str(&split_json).unwrap();
        assert_eq!(split_vals.len(), 2);

        let hits = hit_test_flat_inner(&pts, &offsets, 15.0, 125.0, 3.0).unwrap();
        assert_eq!(hits, vec![0]);

        let lasso = lasso_select_flat_inner(
            &pts,
            &offsets,
            &[95.0, 100.0, 130.0, 100.0, 130.0, 150.0, 95.0, 150.0],
        )
        .unwrap();
        assert_eq!(lasso, vec![2, 3]);

        assert!(matches!(
            detect_shape_json_inner(&[1.0, 2.0], 500.0),
            Err(InkCoreError::InvalidBuffer(_))
        ));
        assert_eq!(
            detect_shape_json_inner(&[0.0, 0.0, 0.0, 50.0, 0.0, 10.0, 100.0, 0.0, 20.0], 300.0)
                .unwrap(),
            "null"
        );
        let line_json =
            detect_shape_json_inner(&[0.0, 0.0, 0.0, 50.0, 0.0, 10.0, 100.0, 0.0, 20.0], 450.0)
                .unwrap();
        let line_val: serde_json::Value = serde_json::from_str(&line_json).unwrap();
        assert_eq!(line_val["kind"], "Line");
        assert!(line_val["points"].as_array().unwrap().len() >= 6);
    }
}
