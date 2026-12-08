use std::collections::HashSet;

const MAX_NAME_CHARS: usize = 80;
const RESERVED: [&str; 22] = [
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
    "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

pub fn sanitize_name(raw: &str) -> String {
    let replaced: String = raw
        .chars()
        .map(|ch| {
            if ch.is_control() || matches!(ch, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*')
            {
                '_'
            } else {
                ch
            }
        })
        .collect();
    let trimmed = replaced
        .trim_matches(|ch: char| ch.is_whitespace() || ch == '.')
        .chars()
        .take(MAX_NAME_CHARS)
        .collect::<String>();
    let trimmed = trimmed.trim_end_matches(|ch: char| ch.is_whitespace() || ch == '.');
    if trimmed.is_empty() {
        return "Untitled".to_owned();
    }
    let stem = trimmed.split('.').next().unwrap_or("").to_ascii_uppercase();
    if RESERVED.contains(&stem.as_str()) {
        return format!("_{trimmed}");
    }
    trimmed.to_owned()
}

pub fn encode_path_segment(segment: &str) -> String {
    let mut out = String::with_capacity(segment.len());
    for byte in segment.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'~') {
            out.push(byte as char);
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

#[derive(Default)]
pub struct UniqueNames {
    used: HashSet<String>,
}

impl UniqueNames {
    pub fn claim(&mut self, raw: &str, extension: &str) -> String {
        let base = sanitize_name(raw);
        let mut candidate = format!("{base}{extension}");
        let mut counter = 2usize;
        while !self.used.insert(candidate.to_lowercase()) {
            candidate = format!("{base} ({counter}){extension}");
            counter += 1;
        }
        candidate
    }
}
