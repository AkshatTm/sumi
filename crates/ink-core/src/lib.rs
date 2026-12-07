pub mod calibrate;
pub mod codec;
pub mod gesture;
pub mod layout;
pub mod normalize;
pub mod shape;
pub mod smooth;
pub mod tessellate;
pub mod types;
#[cfg(feature = "wasm")]
pub mod wasm;

pub use calibrate::{update_calibration, MeasuredLine};
pub use codec::{compress_blob, decode_strokes, decompress_blob, encode_strokes};
pub use gesture::{detect_scratch_out, hit_test, lasso_select};
pub use layout::{
    estimate_core_zone, estimate_slant_deg, measure_core_band_raw, shear_strokes, split_words,
};
pub use normalize::{
    join_words, normalize_line, normalize_line_with_breaks, size_level_factor, split_word,
};
pub use shape::detect_shape;
pub use smooth::{smooth_stroke, smooth_strokes};
pub use tessellate::{outline_path, tessellate};
pub use types::{
    Calibration, CommitResult, FixtureLine, InkCoreError, InkWord, LayoutParams, Point, Rect,
    ShapeKind, SizeLevel, Stroke,
};
