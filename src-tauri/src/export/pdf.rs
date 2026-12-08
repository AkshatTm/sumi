use std::path::Path;

use tauri::AppHandle;

use crate::error::BackendError;

const PDF_TIMEOUT_SECS: u64 = 60;

#[cfg(windows)]
pub fn print_html_to_pdf(
    app: &AppHandle,
    html_path: &Path,
    pdf_path: &Path,
) -> Result<(), BackendError> {
    use std::sync::mpsc;
    use std::time::Duration;

    use tauri::webview::PageLoadEvent;
    use tauri::{Url, WebviewUrl, WebviewWindowBuilder};

    let url = Url::from_file_path(html_path)
        .map_err(|()| BackendError::InvalidInput("export path is not a valid file path".into()))?;
    let (sender, receiver) = mpsc::channel::<Result<(), String>>();
    let load_sender = sender.clone();
    let target = pdf_path.to_string_lossy().into_owned();
    let label = format!("export-{}", ulid::Ulid::new().to_string().to_lowercase());
    let window = WebviewWindowBuilder::new(app, &label, WebviewUrl::External(url))
        .visible(false)
        .on_page_load(move |webview, payload| {
            if !matches!(payload.event(), PageLoadEvent::Finished) {
                return;
            }
            let start_sender = load_sender.clone();
            let target = target.clone();
            let dispatched = webview.with_webview(move |platform| {
                let outcome = start_print(&platform, &target, start_sender.clone());
                if let Err(message) = outcome {
                    let _ = start_sender.send(Err(message));
                }
            });
            if let Err(err) = dispatched {
                let _ = load_sender.send(Err(err.to_string()));
            }
        })
        .build()
        .map_err(|err| BackendError::InvalidInput(format!("pdf window failed: {err}")))?;
    let outcome = receiver.recv_timeout(Duration::from_secs(PDF_TIMEOUT_SECS));
    let _ = window.destroy();
    match outcome {
        Ok(Ok(())) => Ok(()),
        Ok(Err(message)) => Err(BackendError::InvalidInput(format!(
            "pdf export failed: {message}"
        ))),
        Err(_) => Err(BackendError::InvalidInput(
            "pdf export timed out".to_owned(),
        )),
    }
}

#[cfg(windows)]
fn start_print(
    platform: &tauri::webview::PlatformWebview,
    target: &str,
    sender: std::sync::mpsc::Sender<Result<(), String>>,
) -> Result<(), String> {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2PrintSettings, ICoreWebView2_7,
    };
    use webview2_com::PrintToPdfCompletedHandler;
    use windows_core::{Interface, HSTRING};

    let controller = platform.controller();
    let core = unsafe { controller.CoreWebView2() }.map_err(|err| err.to_string())?;
    let core7: ICoreWebView2_7 = core.cast().map_err(|err| err.to_string())?;
    let handler = PrintToPdfCompletedHandler::create(Box::new(move |result, succeeded| {
        let message = match result {
            Ok(()) if succeeded => Ok(()),
            Ok(()) => Err("print to pdf was not successful".to_owned()),
            Err(err) => Err(err.to_string()),
        };
        let _ = sender.send(message);
        Ok(())
    }));
    unsafe {
        core7.PrintToPdf(
            &HSTRING::from(target),
            None::<&ICoreWebView2PrintSettings>,
            &handler,
        )
    }
    .map_err(|err| err.to_string())
}

#[cfg(not(windows))]
pub fn print_html_to_pdf(
    _app: &AppHandle,
    _html_path: &Path,
    _pdf_path: &Path,
) -> Result<(), BackendError> {
    Err(BackendError::InvalidInput(
        "pdf export is only available on Windows".to_owned(),
    ))
}
