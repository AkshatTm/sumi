pub mod commands;
pub mod names;
pub mod pdf;
pub mod render;
pub mod svg;

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use crate::db::models::{NotebookNode, PageData};
use crate::db::Database;
use crate::error::BackendError;
use crate::export::names::{encode_path_segment, sanitize_name, UniqueNames};
use crate::export::render::{
    escape_html, render_page_with_images, Asset, ExportImage, Format, ImageMap, LinkMap,
};

const ASSET_DIR: &str = "assets";

const HTML_STYLE: &str = "@page{margin:16mm}\
body{font-family:'Segoe UI',system-ui,sans-serif;font-size:14px;line-height:1.6;color:#1a1a1a;max-width:760px;margin:0 auto;padding:24px}\
h1,h2{line-height:1.3}\
pre{background:#f4f4f2;border:1px solid #dcdcd8;border-radius:6px;padding:10px 12px;white-space:pre-wrap;word-break:break-word}\
code{font-family:Consolas,'Courier New',monospace;font-size:13px}\
.callout{border-left:4px solid #1f5fd1;background:#f1f5fc;padding:6px 12px;margin:10px 0;border-radius:4px}\
.callout-label{font-weight:600;text-transform:capitalize}\
.callout-mistake{border-left-color:#c62828;background:#fcf1f1}\
.callout-edge{border-left-color:#b58900;background:#fcf8ec}\
.callout-complexity{border-left-color:#2e7d32;background:#f0f8f0}\
details{margin:8px 0}\
summary{font-weight:600}\
.ink-word svg{vertical-align:middle}\
.sketch-block svg{max-width:100%;height:auto}\
hr{border:0;border-top:1px solid #cfcfca;margin:16px 0}\
img{max-width:100%;height:auto}\
ul.todo{list-style:none;padding-left:0;margin:4px 0}";

pub fn write_assets(dir: &Path, assets: &[Asset]) -> Result<(), BackendError> {
    if assets.is_empty() {
        return Ok(());
    }
    let asset_dir = dir.join(ASSET_DIR);
    std::fs::create_dir_all(&asset_dir)?;
    for asset in assets {
        std::fs::write(asset_dir.join(&asset.file_name), &asset.data)?;
    }
    Ok(())
}

fn require_dest(dest_dir: &str) -> Result<PathBuf, BackendError> {
    let trimmed = dest_dir.trim();
    if trimmed.is_empty() {
        return Err(BackendError::InvalidInput(
            "destination folder is required".to_owned(),
        ));
    }
    Ok(PathBuf::from(trimmed))
}

pub fn page_images(db: &Database, page_id: &str) -> Result<ImageMap, BackendError> {
    Ok(db
        .list_page_images(page_id)?
        .into_iter()
        .map(|image| {
            (
                image.id,
                ExportImage {
                    mime: image.mime,
                    data: image.data,
                },
            )
        })
        .collect())
}

pub fn page_title(page: &PageData) -> String {
    if page.title.trim().is_empty() {
        "Untitled".to_owned()
    } else {
        page.title.clone()
    }
}

pub fn export_page_markdown(
    db: &Database,
    page_id: &str,
    dest_dir: &str,
) -> Result<PathBuf, BackendError> {
    let dest = require_dest(dest_dir)?;
    let page = db.get_page(page_id.to_owned())?;
    let images = page_images(db, page_id)?;
    let rendered = render_page_with_images(&page, Format::Markdown, &LinkMap::new(), &images)?;
    std::fs::create_dir_all(&dest)?;
    let path = dest.join(format!("{}.md", sanitize_name(&page_title(&page))));
    std::fs::write(&path, rendered.body.trim_end().to_owned() + "\n")?;
    write_assets(&dest, &rendered.assets)?;
    Ok(path)
}

struct PlannedPage {
    page_id: String,
    file_name: String,
}

struct PlannedSection {
    dir_name: String,
    pages: Vec<PlannedPage>,
}

fn plan_notebook(notebook: &NotebookNode) -> Vec<PlannedSection> {
    let mut section_names = UniqueNames::default();
    notebook
        .sections
        .iter()
        .map(|section| {
            let mut page_names = UniqueNames::default();
            PlannedSection {
                dir_name: section_names.claim(&section.name, ""),
                pages: section
                    .pages
                    .iter()
                    .map(|page| PlannedPage {
                        page_id: page.id.clone(),
                        file_name: page_names.claim(&page.title, ".md"),
                    })
                    .collect(),
            }
        })
        .collect()
}

fn link_map_for(plan: &[PlannedSection], from_section: &str) -> LinkMap {
    let mut links = HashMap::new();
    for section in plan {
        for page in &section.pages {
            let file = encode_path_segment(&page.file_name);
            let href = if section.dir_name == from_section {
                file
            } else {
                format!("../{}/{file}", encode_path_segment(&section.dir_name))
            };
            links.insert(page.page_id.clone(), href);
        }
    }
    links
}

pub fn export_notebook_markdown(
    db: &Database,
    notebook_id: &str,
    dest_dir: &str,
) -> Result<PathBuf, BackendError> {
    let dest = require_dest(dest_dir)?;
    let tree = db.list_tree()?;
    let notebook = tree
        .notebooks
        .iter()
        .find(|notebook| notebook.id == notebook_id)
        .ok_or_else(|| BackendError::NotFound(format!("notebook {notebook_id}")))?;
    let notebook_dir = dest.join(sanitize_name(&notebook.name));
    std::fs::create_dir_all(&notebook_dir)?;
    let plan = plan_notebook(notebook);
    for section in &plan {
        let section_dir = notebook_dir.join(&section.dir_name);
        std::fs::create_dir_all(&section_dir)?;
        let links = link_map_for(&plan, &section.dir_name);
        for planned in &section.pages {
            let page = db.get_page(planned.page_id.clone())?;
            let images = page_images(db, &planned.page_id)?;
            let rendered = render_page_with_images(&page, Format::Markdown, &links, &images)?;
            std::fs::write(
                section_dir.join(&planned.file_name),
                rendered.body.trim_end().to_owned() + "\n",
            )?;
            write_assets(&section_dir, &rendered.assets)?;
        }
    }
    Ok(notebook_dir)
}

pub fn build_page_html(page: &PageData) -> Result<String, BackendError> {
    build_page_html_with_images(page, &ImageMap::new())
}

pub fn build_page_html_with_images(
    page: &PageData,
    images: &ImageMap,
) -> Result<String, BackendError> {
    let rendered = render_page_with_images(page, Format::Html, &LinkMap::new(), images)?;
    Ok(format!(
        "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n<title>{}</title>\n<style>{HTML_STYLE}</style>\n</head>\n<body>\n{}</body>\n</html>\n",
        escape_html(&page_title(page)),
        rendered.body
    ))
}

pub fn export_page_html(
    db: &Database,
    page_id: &str,
    dest_dir: &str,
) -> Result<PathBuf, BackendError> {
    let dest = require_dest(dest_dir)?;
    let page = db.get_page(page_id.to_owned())?;
    let html = build_page_html_with_images(&page, &page_images(db, page_id)?)?;
    std::fs::create_dir_all(&dest)?;
    let path = dest.join(format!("{}.html", sanitize_name(&page_title(&page))));
    std::fs::write(&path, html)?;
    Ok(path)
}

pub fn pdf_target_path(
    db: &Database,
    page_id: &str,
    dest_dir: &str,
) -> Result<PathBuf, BackendError> {
    let dest = require_dest(dest_dir)?;
    let page = db.get_page(page_id.to_owned())?;
    std::fs::create_dir_all(&dest)?;
    Ok(dest.join(format!("{}.pdf", sanitize_name(&page_title(&page)))))
}

const NOTEBOOK_PRINT_STYLE: &str = "\
.notebook-cover{margin-bottom:24px;padding-bottom:12px;border-bottom:1px solid #cfcfca}\
.notebook-section-label{font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:0.06em;color:#666;margin-bottom:4px}\
@media print { .notebook-page + .notebook-page { break-before: page; page-break-before: always; } }";

pub fn notebook_pdf_target_path(
    db: &Database,
    notebook_id: &str,
    dest_dir: &str,
) -> Result<PathBuf, BackendError> {
    let dest = require_dest(dest_dir)?;
    let tree = db.list_tree()?;
    let notebook = tree
        .notebooks
        .iter()
        .find(|notebook| notebook.id == notebook_id)
        .ok_or_else(|| BackendError::NotFound(format!("notebook {notebook_id}")))?;
    std::fs::create_dir_all(&dest)?;
    Ok(dest.join(format!("{}.pdf", sanitize_name(&notebook.name))))
}

pub fn build_notebook_html(db: &Database, notebook_id: &str) -> Result<String, BackendError> {
    let tree = db.list_tree()?;
    let notebook = tree
        .notebooks
        .iter()
        .find(|notebook| notebook.id == notebook_id)
        .ok_or_else(|| BackendError::NotFound(format!("notebook {notebook_id}")))?;
    let mut body = format!(
        "<header class=\"notebook-cover\"><h1>{}</h1></header>\n",
        escape_html(&notebook.name)
    );
    for section in &notebook.sections {
        let escaped_section = escape_html(&section.name);
        for page in &section.pages {
            let page_data = db.get_page(page.id.clone())?;
            let images = page_images(db, &page.id)?;
            let rendered =
                render_page_with_images(&page_data, Format::Html, &LinkMap::new(), &images)?;
            body.push_str(&format!(
                "<section class=\"notebook-page\" data-section=\"{escaped_section}\"><div class=\"notebook-section-label\">{escaped_section}</div><h2>{}</h2>\n{}</section>\n",
                escape_html(&page_title(&page_data)),
                rendered.body
            ));
        }
    }
    Ok(format!(
        "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n<title>{}</title>\n<style>{HTML_STYLE}\n{NOTEBOOK_PRINT_STYLE}</style>\n</head>\n<body>\n{body}</body>\n</html>\n",
        escape_html(&notebook.name)
    ))
}
