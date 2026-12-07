use serde::{Deserialize, Serialize};

use crate::types::Calibration;

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MeasuredLine {
    pub x_height: f32,
    pub slant_deg: f32,
    pub word_gap: Option<f32>,
}

impl Calibration {
    pub fn default_uncalibrated() -> Self {
        Self {
            x_height: 28.0,
            slant_deg: 0.0,
            word_gap: 16.8,
            samples: 0,
        }
    }
}

impl Default for Calibration {
    fn default() -> Self {
        Self::default_uncalibrated()
    }
}

pub fn update_calibration(cal: Calibration, measured: MeasuredLine) -> Calibration {
    let x_height = if measured.x_height.is_finite() && measured.x_height > 0.0 {
        measured.x_height.max(4.0)
    } else {
        cal.x_height
    };
    let slant_deg = if measured.slant_deg.is_finite() {
        measured.slant_deg.clamp(-15.0, 15.0)
    } else {
        cal.slant_deg.clamp(-15.0, 15.0)
    };
    let measured_gap = measured.word_gap.filter(|g| g.is_finite() && *g > 0.0);

    if cal.samples == 0 {
        return Calibration {
            x_height,
            slant_deg,
            word_gap: measured_gap.unwrap_or(x_height * 0.6),
            samples: 1,
        };
    }

    if cal.samples < 3 {
        let n = cal.samples as f32;
        let next_x_height = (cal.x_height * n + x_height) / (n + 1.0);
        let next_slant = ((cal.slant_deg * n + slant_deg) / (n + 1.0)).clamp(-15.0, 15.0);
        let next_gap = match measured_gap {
            Some(gap) => (cal.word_gap * n + gap) / (n + 1.0),
            None => cal.word_gap,
        };
        return Calibration {
            x_height: next_x_height,
            slant_deg: next_slant,
            word_gap: next_gap,
            samples: cal.samples + 1,
        };
    }

    let alpha = 0.1f32;
    let next_x_height = (1.0 - alpha) * cal.x_height + alpha * x_height;
    let next_slant = ((1.0 - alpha) * cal.slant_deg + alpha * slant_deg).clamp(-15.0, 15.0);
    let next_gap = match measured_gap {
        Some(gap) => (1.0 - alpha) * cal.word_gap + alpha * gap,
        None => cal.word_gap,
    };

    Calibration {
        x_height: next_x_height,
        slant_deg: next_slant,
        word_gap: next_gap,
        samples: cal.samples.saturating_add(1),
    }
}
