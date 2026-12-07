use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Point {
    pub x: f32,
    pub y: f32,
    pub t: f32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Stroke {
    pub points: Vec<Point>,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Rect {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum SizeLevel {
    Small,
    Body,
    SubHeading,
    Heading,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Calibration {
    #[serde(alias = "x_height")]
    pub x_height: f32,
    #[serde(alias = "slant_deg")]
    pub slant_deg: f32,
    #[serde(alias = "word_gap")]
    pub word_gap: f32,
    pub samples: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LayoutParams {
    #[serde(alias = "rule_spacing")]
    pub rule_spacing: f32,
    pub level: SizeLevel,
    #[serde(alias = "stroke_width")]
    pub stroke_width: f32,
    #[serde(alias = "slant_correction")]
    pub slant_correction: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct InkWord {
    pub strokes: Vec<Stroke>,
    pub raw_strokes: Vec<Stroke>,
    pub width: f32,
    pub height: f32,
    pub baseline: f32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub enum CommitResult {
    Words(Vec<InkWord>),
    ScratchOut { hit_rect: Rect },
    Empty,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ShapeKind {
    Line,
    Arrow,
    Rect,
    Ellipse,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct FixtureLine {
    pub id: String,
    pub text: String,
    pub level: SizeLevel,
    pub strokes: Vec<Vec<[f32; 3]>>,
}

#[derive(Debug, Error)]
pub enum InkCoreError {
    #[error("invalid stroke width: {0}")]
    InvalidStrokeWidth(f32),
    #[error("invalid flat buffer layout: {0}")]
    InvalidBuffer(&'static str),
    #[error("tessellation failed")]
    TessellationFailed,
    #[error("invalid compressed stroke payload")]
    CodecDecodeFailed,
    #[error("invalid json payload: {0}")]
    InvalidJson(String),
}
