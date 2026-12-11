import { invoke } from '@tauri-apps/api/core';

export type ExportFormat = 'markdown' | 'pdf';
export type ExportScope = 'page' | 'notebook';

export function exportPageMarkdown(
  pageId: string,
  destDir: string,
): Promise<string> {
  return invoke<string>('export_page_markdown', { pageId, destDir });
}

export function exportNotebookMarkdown(
  notebookId: string,
  destDir: string,
): Promise<string> {
  return invoke<string>('export_notebook_markdown', { notebookId, destDir });
}

export function exportPageHtml(
  pageId: string,
  destDir: string,
): Promise<string> {
  return invoke<string>('export_page_html', { pageId, destDir });
}

export function exportPagePdf(
  pageId: string,
  destDir: string,
): Promise<string> {
  return invoke<string>('export_page_pdf', { pageId, destDir });
}

export function exportNotebookPdf(
  notebookId: string,
  destDir: string,
): Promise<string> {
  return invoke<string>('export_notebook_pdf', { notebookId, destDir });
}
