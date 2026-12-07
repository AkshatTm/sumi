use miniz_oxide::deflate::compress_to_vec;
use miniz_oxide::inflate::decompress_to_vec;

use crate::types::{InkCoreError, Point, Stroke};

fn quantize_coord(value: f32) -> i32 {
    if !value.is_finite() {
        return 0;
    }
    ((value as f64) * 10.0)
        .round()
        .clamp(i32::MIN as f64, i32::MAX as f64) as i32
}

fn dequantize_coord(quantized: i32) -> f32 {
    (quantized as f32) / 10.0
}

fn write_uvarint(out: &mut Vec<u8>, mut value: u64) {
    loop {
        let byte = (value & 0x7f) as u8;
        value >>= 7;
        if value == 0 {
            out.push(byte);
            break;
        }
        out.push(byte | 0x80);
    }
}

fn write_zigzag_varint(out: &mut Vec<u8>, value: i64) {
    let encoded = ((value << 1) ^ (value >> 63)) as u64;
    write_uvarint(out, encoded);
}

fn read_uvarint(bytes: &[u8], cursor: &mut usize) -> Result<u64, InkCoreError> {
    let mut result = 0u64;
    let mut shift = 0u32;
    loop {
        let byte = *bytes.get(*cursor).ok_or(InkCoreError::CodecDecodeFailed)?;
        *cursor += 1;
        if shift == 63 && byte > 1 {
            return Err(InkCoreError::CodecDecodeFailed);
        }
        result |= ((byte & 0x7f) as u64) << shift;
        if (byte & 0x80) == 0 {
            return Ok(result);
        }
        shift += 7;
        if shift >= 64 {
            return Err(InkCoreError::CodecDecodeFailed);
        }
    }
}

fn read_zigzag_varint(bytes: &[u8], cursor: &mut usize) -> Result<i64, InkCoreError> {
    let encoded = read_uvarint(bytes, cursor)?;
    let decoded = ((encoded >> 1) as i64) ^ (-((encoded & 1) as i64));
    Ok(decoded)
}

fn read_i32_le(bytes: &[u8], cursor: &mut usize) -> Result<i32, InkCoreError> {
    let slice = bytes
        .get(*cursor..*cursor + 4)
        .ok_or(InkCoreError::CodecDecodeFailed)?;
    let arr: [u8; 4] = slice
        .try_into()
        .map_err(|_| InkCoreError::CodecDecodeFailed)?;
    *cursor += 4;
    Ok(i32::from_le_bytes(arr))
}

pub fn compress_blob(data: &[u8]) -> Vec<u8> {
    compress_to_vec(data, 6)
}

pub fn decompress_blob(bytes: &[u8]) -> Result<Vec<u8>, InkCoreError> {
    decompress_to_vec(bytes).map_err(|_| InkCoreError::CodecDecodeFailed)
}

pub fn encode_strokes(strokes: &[Stroke]) -> Vec<u8> {
    let mut raw = Vec::new();
    write_uvarint(&mut raw, strokes.len() as u64);
    for stroke in strokes {
        write_uvarint(&mut raw, stroke.points.len() as u64);
        let Some(first) = stroke.points.first() else {
            continue;
        };
        let mut prev_qx = quantize_coord(first.x);
        let mut prev_qy = quantize_coord(first.y);
        raw.extend_from_slice(&prev_qx.to_le_bytes());
        raw.extend_from_slice(&prev_qy.to_le_bytes());
        for p in &stroke.points[1..] {
            let qx = quantize_coord(p.x);
            let qy = quantize_coord(p.y);
            write_zigzag_varint(&mut raw, (qx as i64) - (prev_qx as i64));
            write_zigzag_varint(&mut raw, (qy as i64) - (prev_qy as i64));
            prev_qx = qx;
            prev_qy = qy;
        }
    }
    compress_to_vec(&raw, 6)
}

pub fn decode_strokes(bytes: &[u8]) -> Result<Vec<Stroke>, InkCoreError> {
    let raw = decompress_to_vec(bytes).map_err(|_| InkCoreError::CodecDecodeFailed)?;
    let mut cursor = 0usize;
    let stroke_count_u64 = read_uvarint(&raw, &mut cursor)?;
    let stroke_count =
        usize::try_from(stroke_count_u64).map_err(|_| InkCoreError::CodecDecodeFailed)?;
    let remaining_after_header = raw.len().saturating_sub(cursor);
    if stroke_count > remaining_after_header {
        return Err(InkCoreError::CodecDecodeFailed);
    }

    let mut strokes = Vec::with_capacity(stroke_count);
    for _ in 0..stroke_count {
        let point_count_u64 = read_uvarint(&raw, &mut cursor)?;
        let point_count =
            usize::try_from(point_count_u64).map_err(|_| InkCoreError::CodecDecodeFailed)?;
        if point_count == 0 {
            strokes.push(Stroke { points: Vec::new() });
            continue;
        }
        let min_bytes = (point_count - 1)
            .checked_mul(2)
            .and_then(|v| v.checked_add(8))
            .ok_or(InkCoreError::CodecDecodeFailed)?;
        if raw.len().saturating_sub(cursor) < min_bytes {
            return Err(InkCoreError::CodecDecodeFailed);
        }

        let mut prev_qx = read_i32_le(&raw, &mut cursor)?;
        let mut prev_qy = read_i32_le(&raw, &mut cursor)?;
        let mut points = Vec::with_capacity(point_count);
        points.push(Point {
            x: dequantize_coord(prev_qx),
            y: dequantize_coord(prev_qy),
            t: 0.0,
        });

        for _ in 1..point_count {
            let dx = read_zigzag_varint(&raw, &mut cursor)?;
            let dy = read_zigzag_varint(&raw, &mut cursor)?;
            let qx = (prev_qx as i64)
                .checked_add(dx)
                .and_then(|v| i32::try_from(v).ok())
                .ok_or(InkCoreError::CodecDecodeFailed)?;
            let qy = (prev_qy as i64)
                .checked_add(dy)
                .and_then(|v| i32::try_from(v).ok())
                .ok_or(InkCoreError::CodecDecodeFailed)?;
            points.push(Point {
                x: dequantize_coord(qx),
                y: dequantize_coord(qy),
                t: 0.0,
            });
            prev_qx = qx;
            prev_qy = qy;
        }

        strokes.push(Stroke { points });
    }

    if cursor != raw.len() {
        return Err(InkCoreError::CodecDecodeFailed);
    }
    Ok(strokes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn zigzag_handles_extreme_signed_values() {
        let values = [
            0i64,
            1,
            -1,
            2,
            -2,
            i32::MIN as i64,
            i32::MAX as i64,
            i64::MIN,
            i64::MAX,
        ];
        for &v in &values {
            let mut buf = Vec::new();
            write_zigzag_varint(&mut buf, v);
            let mut cursor = 0usize;
            let decoded = read_zigzag_varint(&buf, &mut cursor).unwrap();
            assert_eq!(decoded, v);
            assert_eq!(cursor, buf.len());
        }
    }

    #[test]
    fn compress_and_decompress_blob_round_trip() {
        let payload = br#"{"type":"doc","content":[{"type":"paragraph"}]}"#;
        let compressed = compress_blob(payload);
        let restored = decompress_blob(&compressed).unwrap();
        assert_eq!(restored.as_slice(), payload);
        assert!(decompress_blob(&[0xff, 0x00, 0xab]).is_err());
    }
}
