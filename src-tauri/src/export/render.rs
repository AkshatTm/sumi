use std::collections::{HashMap, HashSet};

use serde_json::Value;

use crate::db::images::{base64_encode, extension_for_mime};
use crate::db::models::{InkWordRecord, PageData, SketchRecord};
use crate::error::BackendError;
use crate::export::svg::{ink_word_svg, sketch_svg};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Format {
    Markdown,
    Html,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Asset {
    pub file_name: String,
    pub data: Vec<u8>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ExportImage {
    pub mime: String,
    pub data: Vec<u8>,
}

pub type ImageMap = HashMap<String, ExportImage>;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Rendered {
    pub body: String,
    pub assets: Vec<Asset>,
}

pub type LinkMap = HashMap<String, String>;

const PAGE_LINK_PREFIX: &str = "sumi://page/";
const ASSET_DIR: &str = "assets";

struct Renderer<'a> {
    format: Format,
    ink_words: HashMap<&'a str, &'a InkWordRecord>,
    sketches: &'a [SketchRecord],
    links: &'a LinkMap,
    images: &'a ImageMap,
    emitted_sketches: HashSet<String>,
    assets: Vec<Asset>,
}

pub fn render_page(
    page: &PageData,
    format: Format,
    links: &LinkMap,
) -> Result<Rendered, BackendError> {
    render_page_with_images(page, format, links, &ImageMap::new())
}

pub fn render_page_with_images(
    page: &PageData,
    format: Format,
    links: &LinkMap,
    images: &ImageMap,
) -> Result<Rendered, BackendError> {
    let doc: Value = serde_json::from_str(&page.doc_json)?;
    let mut renderer = Renderer {
        format,
        ink_words: page
            .ink_words
            .iter()
            .map(|word| (word.id.as_str(), word))
            .collect(),
        sketches: &page.sketches,
        links,
        images,
        emitted_sketches: HashSet::new(),
        assets: Vec::new(),
    };
    let mut body = String::new();
    renderer.children(&doc, &mut body);
    renderer.unplaced_sketches(&mut body);
    Ok(Rendered {
        body,
        assets: renderer.assets,
    })
}

fn attr_str<'v>(node: &'v Value, key: &str) -> Option<&'v str> {
    node.get("attrs")?.get(key)?.as_str()
}

fn attr_i64(node: &Value, key: &str) -> Option<i64> {
    node.get("attrs")?.get(key)?.as_i64()
}

fn node_type(node: &Value) -> &str {
    node.get("type").and_then(Value::as_str).unwrap_or("")
}

fn content(node: &Value) -> &[Value] {
    node.get("content")
        .and_then(Value::as_array)
        .map_or(&[], Vec::as_slice)
}

fn plain_text(node: &Value, out: &mut String) {
    if let Some(text) = node.get("text").and_then(Value::as_str) {
        out.push_str(text);
    }
    for child in content(node) {
        plain_text(child, out);
    }
}

pub fn escape_html(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for ch in text.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            other => out.push(other),
        }
    }
    out
}

fn escape_markdown(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for ch in text.chars() {
        if matches!(ch, '\\' | '*' | '_' | '[' | ']' | '`' | '<') {
            out.push('\\');
        }
        out.push(ch);
    }
    out
}

fn capitalize(text: &str) -> String {
    let mut chars = text.chars();
    match chars.next() {
        Some(first) => first.to_uppercase().chain(chars).collect(),
        None => String::new(),
    }
}

fn fence_for(code: &str) -> String {
    let mut longest = 0usize;
    let mut run = 0usize;
    for ch in code.chars() {
        if ch == '`' {
            run += 1;
            longest = longest.max(run);
        } else {
            run = 0;
        }
    }
    "`".repeat(longest.max(2) + 1)
}

fn prefix_lines(text: &str, first: &str, rest: &str) -> String {
    let mut out = String::new();
    for (index, line) in text.lines().enumerate() {
        let prefix = if index == 0 { first } else { rest };
        out.push_str(prefix);
        out.push_str(line);
        out.push('\n');
    }
    out
}

fn heading_level(node: &Value) -> Option<usize> {
    if node_type(node) == "heading" {
        return attr_i64(node, "level").map(|level| level.clamp(1, 6) as usize);
    }
    match attr_i64(node, "level") {
        Some(3) => Some(1),
        Some(2) => Some(2),
        _ => None,
    }
}

fn page_id_of_link(mark: &Value) -> Option<String> {
    if let Some(href) = attr_str(mark, "href") {
        if let Some(rest) = href.strip_prefix(PAGE_LINK_PREFIX) {
            let id = rest.split(['?', '#', '/']).next().unwrap_or("").trim();
            if !id.is_empty() {
                return Some(id.to_owned());
            }
        }
    }
    attr_str(mark, "pageId")
        .map(str::trim)
        .filter(|id| !id.is_empty())
        .map(str::to_owned)
}

impl Renderer<'_> {
    fn children(&mut self, node: &Value, out: &mut String) {
        let blocks = content(node);
        for (index, child) in blocks.iter().enumerate() {
            self.block(child, out);
            let ends_todo_run = node_type(child) == "todoItem"
                && blocks
                    .get(index + 1)
                    .is_none_or(|next| node_type(next) != "todoItem");
            if ends_todo_run && self.format == Format::Markdown {
                out.push('\n');
            }
        }
    }

    fn block(&mut self, node: &Value, out: &mut String) {
        match node_type(node) {
            "paragraph" | "sumiParagraph" | "heading" => self.text_block(node, out),
            "codeBlock" => self.code_block(node, out),
            "callout" => self.callout(node, out),
            "toggle" => self.toggle(node, out),
            "divider" | "horizontalRule" => out.push_str(match self.format {
                Format::Markdown => "---\n\n",
                Format::Html => "<hr>\n",
            }),
            "sketch" => self.sketch_node(node, out),
            "image" => self.image_block(node, out),
            "todoItem" => self.todo_item(node, out),
            "bulletList" => self.list(node, false, out),
            "orderedList" => self.list(node, true, out),
            "blockquote" => self.blockquote(node, out),
            _ => self.children(node, out),
        }
        self.anchored_sketches(node, out);
    }

    fn text_block(&mut self, node: &Value, out: &mut String) {
        let inline = self.inlines(content(node));
        let inline = inline.trim();
        if inline.is_empty() {
            return;
        }
        let heading = heading_level(node);
        match (self.format, heading) {
            (Format::Markdown, Some(level)) => {
                out.push_str(&format!("{} {inline}\n\n", "#".repeat(level)));
            }
            (Format::Markdown, None) => out.push_str(&format!("{inline}\n\n")),
            (Format::Html, Some(level)) => {
                out.push_str(&format!("<h{level}>{inline}</h{level}>\n"))
            }
            (Format::Html, None) => out.push_str(&format!("<p>{inline}</p>\n")),
        }
    }

    fn code_block(&mut self, node: &Value, out: &mut String) {
        let mut code = String::new();
        plain_text(node, &mut code);
        let language = attr_str(node, "language").unwrap_or("");
        match self.format {
            Format::Markdown => {
                let fence = fence_for(&code);
                out.push_str(&format!("{fence}{language}\n{code}\n{fence}\n\n"));
            }
            Format::Html => out.push_str(&format!(
                "<pre><code class=\"language-{}\">{}</code></pre>\n",
                escape_html(language),
                escape_html(&code)
            )),
        }
    }

    fn todo_item(&mut self, node: &Value, out: &mut String) {
        let inline = self.inlines(content(node));
        let inline = inline.trim();
        let checked = node
            .get("attrs")
            .and_then(|attrs| attrs.get("checked"))
            .and_then(Value::as_bool)
            .unwrap_or(false);
        match self.format {
            Format::Markdown => {
                let mark = if checked { "x" } else { " " };
                out.push_str(&format!("- [{mark}] {inline}\n"));
            }
            Format::Html => {
                let attr = if checked { " checked" } else { "" };
                out.push_str(&format!(
                    "<ul class=\"todo\"><li><input type=\"checkbox\" disabled{attr}> {inline}</li></ul>\n"
                ));
            }
        }
    }

    fn image_block(&mut self, node: &Value, out: &mut String) {
        let Some(id) = attr_str(node, "imageId") else {
            return;
        };
        let images = self.images;
        let Some(image) = images.get(id) else {
            return;
        };
        match self.format {
            Format::Markdown => {
                let file_name =
                    format!("{}.{}", safe_asset_id(id), extension_for_mime(&image.mime));
                if !self.assets.iter().any(|asset| asset.file_name == file_name) {
                    self.assets.push(Asset {
                        file_name: file_name.clone(),
                        data: image.data.clone(),
                    });
                }
                out.push_str(&format!("![]({ASSET_DIR}/{file_name})\n\n"));
            }
            Format::Html => out.push_str(&format!(
                "<p class=\"image-block\"><img src=\"data:{};base64,{}\" alt=\"\"></p>\n",
                escape_html(&image.mime),
                base64_encode(&image.data)
            )),
        }
    }

    fn nested(&mut self, node: &Value) -> String {
        let mut inner = String::new();
        self.children(node, &mut inner);
        inner
    }

    fn callout(&mut self, node: &Value, out: &mut String) {
        let kind = attr_str(node, "kind")
            .map(str::trim)
            .filter(|kind| !kind.is_empty())
            .unwrap_or("key");
        let label = capitalize(kind);
        let inner = self.nested(node);
        match self.format {
            Format::Markdown => {
                let quoted = prefix_lines(
                    inner.trim(),
                    &format!("> **{label}:** "),
                    "> ",
                );
                let quoted = if quoted.is_empty() {
                    format!("> **{label}:**\n")
                } else {
                    quoted
                };
                out.push_str(&quoted.replace("> \n", ">\n"));
                out.push('\n');
            }
            Format::Html => out.push_str(&format!(
                "<div class=\"callout callout-{}\"><div class=\"callout-label\">{}</div>{inner}</div>\n",
                escape_html(kind),
                escape_html(&label)
            )),
        }
    }

    fn toggle(&mut self, node: &Value, out: &mut String) {
        let summary = attr_str(node, "summary").unwrap_or("Toggle");
        let inner = self.nested(node);
        let open = if self.format == Format::Html {
            " open"
        } else {
            ""
        };
        out.push_str(&format!(
            "<details{open}>\n<summary>{}</summary>\n\n{}\n</details>\n\n",
            escape_html(summary),
            inner.trim_end()
        ));
    }

    fn list(&mut self, node: &Value, ordered: bool, out: &mut String) {
        if self.format == Format::Html {
            out.push_str(if ordered { "<ol>\n" } else { "<ul>\n" });
        }
        for (index, item) in content(node).iter().enumerate() {
            let inner = self.nested(item);
            let inner = inner.trim();
            match self.format {
                Format::Markdown => {
                    let marker = if ordered {
                        format!("{}. ", index + 1)
                    } else {
                        "- ".to_owned()
                    };
                    let indent = " ".repeat(marker.len());
                    out.push_str(&prefix_lines(inner, &marker, &indent));
                }
                Format::Html => out.push_str(&format!("<li>{inner}</li>\n")),
            }
        }
        match self.format {
            Format::Markdown => out.push('\n'),
            Format::Html => out.push_str(if ordered { "</ol>\n" } else { "</ul>\n" }),
        }
    }

    fn blockquote(&mut self, node: &Value, out: &mut String) {
        let inner = self.nested(node);
        match self.format {
            Format::Markdown => {
                out.push_str(&prefix_lines(inner.trim(), "> ", "> ").replace("> \n", ">\n"));
                out.push('\n');
            }
            Format::Html => out.push_str(&format!("<blockquote>{inner}</blockquote>\n")),
        }
    }

    fn inlines(&mut self, nodes: &[Value]) -> String {
        let mut out = String::new();
        for node in nodes {
            match node_type(node) {
                "text" => out.push_str(&self.text(node)),
                "hardBreak" => out.push_str(match self.format {
                    Format::Markdown => "  \n",
                    Format::Html => "<br>",
                }),
                "inkWord" => self.ink_word(node, &mut out),
                _ => {
                    let nested = self.inlines(content(node));
                    out.push_str(&nested);
                }
            }
        }
        out
    }

    fn ink_word(&mut self, node: &Value, out: &mut String) {
        let Some(id) = attr_str(node, "id") else {
            return;
        };
        let Some(word) = self.ink_words.get(id).copied() else {
            return;
        };
        let Some(svg) = ink_word_svg(word) else {
            return;
        };
        if !out.is_empty() && !out.ends_with(char::is_whitespace) {
            out.push(' ');
        }
        out.push_str(&self.image(id, svg, "ink-word"));
        out.push(' ');
    }

    fn image(&mut self, id: &str, svg: String, class: &str) -> String {
        match self.format {
            Format::Markdown => {
                let file_name = format!("{}.svg", safe_asset_id(id));
                let link = format!("![]({ASSET_DIR}/{file_name})");
                if !self.assets.iter().any(|asset| asset.file_name == file_name) {
                    self.assets.push(Asset {
                        file_name,
                        data: svg.into_bytes(),
                    });
                }
                link
            }
            Format::Html => format!("<span class=\"{class}\">{svg}</span>"),
        }
    }

    fn text(&self, node: &Value) -> String {
        let raw = node.get("text").and_then(Value::as_str).unwrap_or("");
        let marks = node
            .get("marks")
            .and_then(Value::as_array)
            .map_or(&[][..], Vec::as_slice);
        let core = raw.trim();
        if core.is_empty() {
            return raw.to_owned();
        }
        let lead = &raw[..raw.len() - raw.trim_start().len()];
        let trail = &raw[raw.trim_end().len()..];
        let is_code = marks.iter().any(|mark| node_type(mark) == "code");
        let mut wrapped = match (is_code, self.format) {
            (true, Format::Markdown) => format!("`{core}`"),
            (true, Format::Html) => format!("<code>{}</code>", escape_html(core)),
            (false, Format::Markdown) => escape_markdown(core),
            (false, Format::Html) => escape_html(core),
        };
        for mark in marks {
            wrapped = self.wrap_mark(mark, wrapped);
        }
        format!("{lead}{wrapped}{trail}")
    }

    fn wrap_mark(&self, mark: &Value, inner: String) -> String {
        let (md, open, close) = match node_type(mark) {
            "bold" | "strong" => ("**", "<strong>", "</strong>"),
            "italic" | "em" => ("*", "<em>", "</em>"),
            "strike" => ("~~", "<s>", "</s>"),
            "pageLink" | "link" => return self.link(mark, inner),
            _ => return inner,
        };
        match self.format {
            Format::Markdown => format!("{md}{inner}{md}"),
            Format::Html => format!("{open}{inner}{close}"),
        }
    }

    fn link(&self, mark: &Value, inner: String) -> String {
        let href = match page_id_of_link(mark) {
            Some(page_id) => match self.links.get(&page_id) {
                Some(target) => target.clone(),
                None => return inner,
            },
            None => match attr_str(mark, "href") {
                Some(href) if !href.is_empty() && !href.starts_with("sumi://") => href.to_owned(),
                _ => return inner,
            },
        };
        match self.format {
            Format::Markdown => format!("[{inner}]({})", href.replace(')', "%29")),
            Format::Html => format!("<a href=\"{}\">{inner}</a>", escape_html(&href)),
        }
    }

    fn sketch_node(&mut self, node: &Value, out: &mut String) {
        if let Some(id) = attr_str(node, "id") {
            self.emit_sketch_by_id(id, out);
        }
    }

    fn emit_sketch_by_id(&mut self, id: &str, out: &mut String) {
        if self.emitted_sketches.contains(id) {
            return;
        }
        let sketches = self.sketches;
        let Some(sketch) = sketches.iter().find(|sketch| sketch.id == id) else {
            return;
        };
        self.emit_sketch(sketch.clone(), out);
    }

    fn emit_sketch(&mut self, sketch: SketchRecord, out: &mut String) {
        self.emitted_sketches.insert(sketch.id.clone());
        let Some(svg) = sketch_svg(&sketch) else {
            return;
        };
        let image = self.image(&sketch.id, svg, "sketch");
        match self.format {
            Format::Markdown => out.push_str(&format!("{image}\n\n")),
            Format::Html => out.push_str(&format!("<div class=\"sketch-block\">{image}</div>\n")),
        }
    }

    fn anchored_sketches(&mut self, node: &Value, out: &mut String) {
        if node_type(node) == "sketch" {
            return;
        }
        let Some(block_id) = attr_str(node, "id") else {
            return;
        };
        let pending: Vec<SketchRecord> = self
            .sketches
            .iter()
            .filter(|sketch| {
                sketch.anchor_block == block_id && !self.emitted_sketches.contains(&sketch.id)
            })
            .cloned()
            .collect();
        for sketch in pending {
            self.emit_sketch(sketch, out);
        }
    }

    fn unplaced_sketches(&mut self, out: &mut String) {
        let pending: Vec<SketchRecord> = self
            .sketches
            .iter()
            .filter(|sketch| !self.emitted_sketches.contains(&sketch.id))
            .cloned()
            .collect();
        for sketch in pending {
            self.emit_sketch(sketch, out);
        }
    }
}

fn safe_asset_id(id: &str) -> String {
    let cleaned: String = id
        .chars()
        .map(|ch| {
            if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' {
                ch
            } else {
                '_'
            }
        })
        .collect();
    if cleaned.is_empty() {
        "asset".to_owned()
    } else {
        cleaned
    }
}
