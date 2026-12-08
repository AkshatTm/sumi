use ink_core::codec::decode_strokes;
use ink_core::Stroke;

use crate::error::BackendError;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RecognitionOutcome {
    Recognized(String),
    Unavailable(String),
    Empty,
}

#[cfg(windows)]
mod winrt {
    use std::ffi::c_void;
    use std::mem::{forget, transmute_copy, zeroed};
    use std::ptr::null_mut;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;

    use ink_core::Stroke;
    use windows::core::imp::{IAgileObject, RefCount, E_BOUNDS, E_NOINTERFACE, E_POINTER};
    use windows::core::{
        IInspectable, IInspectable_Vtbl, IUnknown, IUnknown_Vtbl, Interface, GUID, HRESULT, HSTRING,
    };
    use windows::Foundation::Collections::{
        IIterable, IIterable_Vtbl, IIterator, IIterator_Vtbl, IVectorView,
    };
    use windows::Foundation::Numerics::Matrix3x2;
    use windows::Foundation::Point as WinPoint;
    use windows::Win32::Foundation::RPC_E_CHANGED_MODE;
    use windows::Win32::System::WinRT::{RoInitialize, RoUninitialize, RO_INIT_MULTITHREADED};
    use windows::UI::Input::Inking::{
        InkPoint, InkRecognitionResult, InkRecognitionTarget, InkRecognizer,
        InkRecognizerContainer, InkStrokeBuilder, InkStrokeContainer,
    };

    use super::RecognitionOutcome;

    struct RoInitGuard {
        should_uninit: bool,
    }

    impl RoInitGuard {
        fn enter_mta() -> Result<Self, ()> {
            match unsafe { RoInitialize(RO_INIT_MULTITHREADED) } {
                Ok(()) => Ok(Self {
                    should_uninit: true,
                }),
                Err(err) if err.code() == RPC_E_CHANGED_MODE => Err(()),
                Err(_) => Ok(Self {
                    should_uninit: false,
                }),
            }
        }
    }

    impl Drop for RoInitGuard {
        fn drop(&mut self) {
            if self.should_uninit {
                unsafe { RoUninitialize() };
            }
        }
    }

    #[repr(C)]
    struct InkPointIterableBox {
        vtable: *const IIterable_Vtbl<InkPoint>,
        points: Arc<Vec<InkPoint>>,
        count: RefCount,
    }

    impl InkPointIterableBox {
        const VTABLE: IIterable_Vtbl<InkPoint> = IIterable_Vtbl::<InkPoint> {
            base__: IInspectable_Vtbl {
                base: IUnknown_Vtbl {
                    QueryInterface: Self::query_interface,
                    AddRef: Self::add_ref,
                    Release: Self::release,
                },
                GetIids: Self::get_iids,
                GetRuntimeClassName: Self::get_runtime_class_name,
                GetTrustLevel: Self::get_trust_level,
            },
            First: Self::first,
            T: std::marker::PhantomData::<InkPoint>,
        };

        fn into_interface(points: Vec<InkPoint>) -> IIterable<InkPoint> {
            let boxed = Box::new(Self {
                vtable: &Self::VTABLE,
                points: Arc::new(points),
                count: RefCount::new(1),
            });
            let raw = Box::into_raw(boxed).cast::<c_void>();
            unsafe { IIterable::<InkPoint>::from_raw(raw) }
        }

        unsafe extern "system" fn query_interface(
            this: *mut c_void,
            iid: *const GUID,
            interface: *mut *mut c_void,
        ) -> HRESULT {
            if iid.is_null() || interface.is_null() {
                return E_POINTER;
            }
            let obj = this.cast::<Self>();
            let target = *iid;
            let matched = target == <IIterable<InkPoint> as Interface>::IID
                || target == <IInspectable as Interface>::IID
                || target == <IUnknown as Interface>::IID
                || target == <IAgileObject as Interface>::IID;
            if matched {
                *interface = this;
                (*obj).count.add_ref();
                HRESULT(0)
            } else {
                *interface = null_mut();
                E_NOINTERFACE
            }
        }

        unsafe extern "system" fn add_ref(this: *mut c_void) -> u32 {
            let obj = this.cast::<Self>();
            (*obj).count.add_ref()
        }

        unsafe extern "system" fn release(this: *mut c_void) -> u32 {
            let obj = this.cast::<Self>();
            let remaining = (*obj).count.release();
            if remaining == 0 {
                drop(Box::from_raw(obj));
            }
            remaining
        }

        unsafe extern "system" fn get_iids(
            _: *mut c_void,
            count: *mut u32,
            values: *mut *mut GUID,
        ) -> HRESULT {
            if count.is_null() || values.is_null() {
                return E_POINTER;
            }
            *count = 0;
            *values = null_mut();
            HRESULT(0)
        }

        unsafe extern "system" fn get_runtime_class_name(
            _: *mut c_void,
            value: *mut *mut c_void,
        ) -> HRESULT {
            if value.is_null() {
                return E_POINTER;
            }
            let name = HSTRING::from("Windows.Foundation.Collections.IIterable");
            *value = transmute_copy(&name);
            forget(name);
            HRESULT(0)
        }

        unsafe extern "system" fn get_trust_level(_: *mut c_void, value: *mut i32) -> HRESULT {
            if value.is_null() {
                return E_POINTER;
            }
            *value = 0;
            HRESULT(0)
        }

        unsafe extern "system" fn first(this: *mut c_void, result: *mut *mut c_void) -> HRESULT {
            if result.is_null() {
                return E_POINTER;
            }
            let obj = this.cast::<Self>();
            let iterator = InkPointIteratorBox::into_interface(Arc::clone(&(*obj).points));
            *result = iterator.into_raw();
            HRESULT(0)
        }
    }

    #[repr(C)]
    struct InkPointIteratorBox {
        vtable: *const IIterator_Vtbl<InkPoint>,
        points: Arc<Vec<InkPoint>>,
        index: AtomicUsize,
        count: RefCount,
    }

    impl InkPointIteratorBox {
        const VTABLE: IIterator_Vtbl<InkPoint> = IIterator_Vtbl::<InkPoint> {
            base__: IInspectable_Vtbl {
                base: IUnknown_Vtbl {
                    QueryInterface: Self::query_interface,
                    AddRef: Self::add_ref,
                    Release: Self::release,
                },
                GetIids: Self::get_iids,
                GetRuntimeClassName: Self::get_runtime_class_name,
                GetTrustLevel: Self::get_trust_level,
            },
            Current: Self::current,
            HasCurrent: Self::has_current,
            MoveNext: Self::move_next,
            GetMany: Self::get_many,
            T: std::marker::PhantomData::<InkPoint>,
        };

        fn into_interface(points: Arc<Vec<InkPoint>>) -> IIterator<InkPoint> {
            let boxed = Box::new(Self {
                vtable: &Self::VTABLE,
                points,
                index: AtomicUsize::new(0),
                count: RefCount::new(1),
            });
            let raw = Box::into_raw(boxed).cast::<c_void>();
            unsafe { IIterator::<InkPoint>::from_raw(raw) }
        }

        unsafe extern "system" fn query_interface(
            this: *mut c_void,
            iid: *const GUID,
            interface: *mut *mut c_void,
        ) -> HRESULT {
            if iid.is_null() || interface.is_null() {
                return E_POINTER;
            }
            let obj = this.cast::<Self>();
            let target = *iid;
            let matched = target == <IIterator<InkPoint> as Interface>::IID
                || target == <IInspectable as Interface>::IID
                || target == <IUnknown as Interface>::IID
                || target == <IAgileObject as Interface>::IID;
            if matched {
                *interface = this;
                (*obj).count.add_ref();
                HRESULT(0)
            } else {
                *interface = null_mut();
                E_NOINTERFACE
            }
        }

        unsafe extern "system" fn add_ref(this: *mut c_void) -> u32 {
            let obj = this.cast::<Self>();
            (*obj).count.add_ref()
        }

        unsafe extern "system" fn release(this: *mut c_void) -> u32 {
            let obj = this.cast::<Self>();
            let remaining = (*obj).count.release();
            if remaining == 0 {
                drop(Box::from_raw(obj));
            }
            remaining
        }

        unsafe extern "system" fn get_iids(
            _: *mut c_void,
            count: *mut u32,
            values: *mut *mut GUID,
        ) -> HRESULT {
            if count.is_null() || values.is_null() {
                return E_POINTER;
            }
            *count = 0;
            *values = null_mut();
            HRESULT(0)
        }

        unsafe extern "system" fn get_runtime_class_name(
            _: *mut c_void,
            value: *mut *mut c_void,
        ) -> HRESULT {
            if value.is_null() {
                return E_POINTER;
            }
            let name = HSTRING::from("Windows.Foundation.Collections.IIterator");
            *value = transmute_copy(&name);
            forget(name);
            HRESULT(0)
        }

        unsafe extern "system" fn get_trust_level(_: *mut c_void, value: *mut i32) -> HRESULT {
            if value.is_null() {
                return E_POINTER;
            }
            *value = 0;
            HRESULT(0)
        }

        unsafe extern "system" fn current(this: *mut c_void, result: *mut *mut c_void) -> HRESULT {
            if result.is_null() {
                return E_POINTER;
            }
            let obj = &*this.cast::<Self>();
            let idx = obj.index.load(Ordering::Relaxed);
            if let Some(point) = obj.points.get(idx) {
                let cloned = point.clone();
                *result = cloned.into_raw();
                HRESULT(0)
            } else {
                *result = null_mut();
                E_BOUNDS
            }
        }

        unsafe extern "system" fn has_current(this: *mut c_void, result: *mut bool) -> HRESULT {
            if result.is_null() {
                return E_POINTER;
            }
            let obj = &*this.cast::<Self>();
            let idx = obj.index.load(Ordering::Relaxed);
            *result = idx < obj.points.len();
            HRESULT(0)
        }

        unsafe extern "system" fn move_next(this: *mut c_void, result: *mut bool) -> HRESULT {
            if result.is_null() {
                return E_POINTER;
            }
            let obj = &*this.cast::<Self>();
            let idx = obj.index.load(Ordering::Relaxed);
            if idx < obj.points.len() {
                let next = idx + 1;
                obj.index.store(next, Ordering::Relaxed);
                *result = next < obj.points.len();
            } else {
                *result = false;
            }
            HRESULT(0)
        }

        unsafe extern "system" fn get_many(
            this: *mut c_void,
            capacity: u32,
            items: *mut *mut c_void,
            actual_count: *mut u32,
        ) -> HRESULT {
            if actual_count.is_null() {
                return E_POINTER;
            }
            if capacity > 0 && items.is_null() {
                return E_POINTER;
            }
            let obj = &*this.cast::<Self>();
            let start = obj.index.load(Ordering::Relaxed);
            let remaining = obj.points.len().saturating_sub(start);
            let count = remaining.min(capacity as usize);
            for offset in 0..count {
                let cloned = obj.points[start + offset].clone();
                items.add(offset).write(cloned.into_raw());
            }
            obj.index.store(start + count, Ordering::Relaxed);
            *actual_count = count as u32;
            HRESULT(0)
        }
    }

    fn run_in_mta<T, F>(task: F) -> T
    where
        T: Send + 'static,
        F: FnOnce() -> T + Send + 'static,
    {
        match RoInitGuard::enter_mta() {
            Ok(_guard) => task(),
            Err(()) => match std::thread::spawn(move || {
                let _guard = RoInitGuard::enter_mta();
                task()
            })
            .join()
            {
                Ok(value) => value,
                Err(_) => unreachable_fallback_panic_value(),
            },
        }
    }

    fn unreachable_fallback_panic_value<T>() -> T {
        std::process::abort()
    }

    fn format_win_error(prefix: &str, err: &windows::core::Error) -> String {
        format!(
            "{prefix}: {} (0x{:08X})",
            err.message(),
            err.code().0 as u32
        )
    }

    fn check_availability_inner() -> (bool, Option<String>) {
        let container = match InkRecognizerContainer::new() {
            Ok(container) => container,
            Err(err) => {
                return (
                    false,
                    Some(format_win_error("InkRecognizerContainer unavailable", &err)),
                );
            }
        };

        let recognizers: IVectorView<InkRecognizer> = match container.GetRecognizers() {
            Ok(list) => list,
            Err(err) => {
                return (false, Some(format_win_error("GetRecognizers failed", &err)));
            }
        };

        let count = recognizers.Size().unwrap_or(0);
        if count == 0 {
            return (
                false,
                Some("No Windows handwriting recognizer is installed".to_owned()),
            );
        }

        let mut names = Vec::new();
        for idx in 0..count {
            if let Ok(rec) = recognizers.GetAt(idx) {
                if let Ok(name) = rec.Name() {
                    names.push(name.to_string_lossy());
                }
            }
        }
        let message = if names.is_empty() {
            Some(format!(
                "{count} Windows handwriting recognizer(s) available"
            ))
        } else {
            Some(names.join(", "))
        };
        (true, message)
    }

    pub fn check_recognition_availability() -> (bool, Option<String>) {
        run_in_mta(check_availability_inner)
    }

    fn find_english_recognizer(recognizers: &IVectorView<InkRecognizer>) -> Option<InkRecognizer> {
        let count = recognizers.Size().unwrap_or(0);
        for idx in 0..count {
            if let Ok(rec) = recognizers.GetAt(idx) {
                if let Ok(name) = rec.Name() {
                    let text = name.to_string_lossy();
                    if text.contains("English") {
                        return Some(rec);
                    }
                }
            }
        }
        None
    }

    fn compute_bounds(strokes: &[Stroke]) -> Option<(f32, f32, f32, f32)> {
        let mut min_x = f32::INFINITY;
        let mut min_y = f32::INFINITY;
        let mut max_x = f32::NEG_INFINITY;
        let mut max_y = f32::NEG_INFINITY;
        let mut found = false;
        for stroke in strokes {
            for pt in &stroke.points {
                if pt.x.is_finite() && pt.y.is_finite() {
                    min_x = min_x.min(pt.x);
                    min_y = min_y.min(pt.y);
                    max_x = max_x.max(pt.x);
                    max_y = max_y.max(pt.y);
                    found = true;
                }
            }
        }
        found.then_some((min_x, min_y, max_x, max_y))
    }

    fn recognize_strokes_inner(strokes: &[Stroke]) -> RecognitionOutcome {
        let Some((min_x, min_y, max_x, max_y)) = compute_bounds(strokes) else {
            return RecognitionOutcome::Empty;
        };

        let container = match InkRecognizerContainer::new() {
            Ok(container) => container,
            Err(err) => {
                return RecognitionOutcome::Unavailable(format_win_error(
                    "InkRecognizerContainer unavailable",
                    &err,
                ));
            }
        };

        let recognizers = match container.GetRecognizers() {
            Ok(list) => list,
            Err(err) => {
                return RecognitionOutcome::Unavailable(format_win_error(
                    "GetRecognizers failed",
                    &err,
                ));
            }
        };
        if recognizers.Size().unwrap_or(0) == 0 {
            return RecognitionOutcome::Unavailable(
                "No Windows handwriting recognizer is installed".to_owned(),
            );
        }
        if let Some(english) = find_english_recognizer(&recognizers) {
            let _ = container.SetDefaultRecognizer(&english);
        }

        let builder = match InkStrokeBuilder::new() {
            Ok(builder) => builder,
            Err(err) => {
                return RecognitionOutcome::Unavailable(format_win_error(
                    "InkStrokeBuilder unavailable",
                    &err,
                ));
            }
        };

        let stroke_container = match InkStrokeContainer::new() {
            Ok(sc) => sc,
            Err(err) => {
                return RecognitionOutcome::Unavailable(format_win_error(
                    "InkStrokeContainer unavailable",
                    &err,
                ));
            }
        };

        let height = (max_y - min_y).max(1.0);
        let _width = (max_x - min_x).max(1.0);
        let scale = if height < 36.0 { 48.0 / height } else { 1.0 };
        let offset_x = 16.0 - min_x * scale;
        let offset_y = 16.0 - min_y * scale;
        let transform = Matrix3x2::identity();

        let mut added_strokes = 0usize;
        for stroke in strokes {
            let mut ink_points = Vec::with_capacity(stroke.points.len());
            for pt in &stroke.points {
                if !pt.x.is_finite() || !pt.y.is_finite() {
                    continue;
                }
                let position = WinPoint {
                    X: pt.x * scale + offset_x,
                    Y: pt.y * scale + offset_y,
                };
                match InkPoint::CreateInkPoint(position, 0.5) {
                    Ok(ink_pt) => ink_points.push(ink_pt),
                    Err(err) => {
                        return RecognitionOutcome::Unavailable(format_win_error(
                            "CreateInkPoint failed",
                            &err,
                        ));
                    }
                }
            }
            if ink_points.is_empty() {
                continue;
            }
            if ink_points.len() == 1 {
                if let Some(first) = ink_points.first().cloned() {
                    ink_points.push(first);
                }
            }
            let iterable = InkPointIterableBox::into_interface(ink_points);
            match builder.CreateStrokeFromInkPoints(&iterable, transform) {
                Ok(win_stroke) => {
                    if let Err(err) = stroke_container.AddStroke(&win_stroke) {
                        return RecognitionOutcome::Unavailable(format_win_error(
                            "AddStroke failed",
                            &err,
                        ));
                    }
                    added_strokes += 1;
                }
                Err(err) => {
                    return RecognitionOutcome::Unavailable(format_win_error(
                        "CreateStrokeFromInkPoints failed",
                        &err,
                    ));
                }
            }
        }

        if added_strokes == 0 {
            return RecognitionOutcome::Empty;
        }

        let async_op = match container.RecognizeAsync(&stroke_container, InkRecognitionTarget::All)
        {
            Ok(op) => op,
            Err(err) => {
                return RecognitionOutcome::Unavailable(format_win_error(
                    "RecognizeAsync failed",
                    &err,
                ));
            }
        };

        let results: IVectorView<InkRecognitionResult> = match async_op.get() {
            Ok(res) => res,
            Err(err) => {
                return RecognitionOutcome::Unavailable(format_win_error(
                    "RecognizeAsync wait failed",
                    &err,
                ));
            }
        };

        let mut words = Vec::new();
        let count = results.Size().unwrap_or(0);
        for idx in 0..count {
            let Ok(item) = results.GetAt(idx) else {
                continue;
            };
            let Ok(candidates) = item.GetTextCandidates() else {
                continue;
            };
            if candidates.Size().unwrap_or(0) > 0 {
                if let Ok(top) = candidates.GetAt(0) {
                    let word = top.to_string_lossy();
                    let trimmed = word.trim();
                    if !trimmed.is_empty() {
                        words.push(trimmed.to_owned());
                    }
                }
            }
        }

        if words.is_empty() {
            RecognitionOutcome::Empty
        } else {
            RecognitionOutcome::Recognized(words.join(" "))
        }
    }

    pub fn recognize_strokes(strokes: &[Stroke]) -> RecognitionOutcome {
        if strokes.iter().all(|s| s.points.is_empty()) {
            return RecognitionOutcome::Empty;
        }
        let owned = strokes.to_vec();
        run_in_mta(move || recognize_strokes_inner(&owned))
    }

    #[allow(dead_code)]
    fn assert_unused_types() -> usize {
        std::mem::size_of_val(&unsafe { zeroed::<Matrix3x2>() })
    }
}

#[cfg(not(windows))]
mod winrt {
    use ink_core::Stroke;

    use super::RecognitionOutcome;

    pub fn check_recognition_availability() -> (bool, Option<String>) {
        (
            false,
            Some("Windows ink recognition requires Windows".to_owned()),
        )
    }

    pub fn recognize_strokes(_strokes: &[Stroke]) -> RecognitionOutcome {
        RecognitionOutcome::Unavailable("Windows ink recognition requires Windows".to_owned())
    }
}

pub fn check_recognition_availability() -> (bool, Option<String>) {
    winrt::check_recognition_availability()
}

pub fn recognize_strokes(strokes: &[Stroke]) -> RecognitionOutcome {
    winrt::recognize_strokes(strokes)
}

pub fn recognize_blob(strokes_blob: &[u8]) -> Result<RecognitionOutcome, BackendError> {
    let strokes = decode_strokes(strokes_blob)?;
    Ok(recognize_strokes(&strokes))
}
