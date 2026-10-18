//! macOS Accessibility (AX) actuation via public ApplicationServices APIs.
//!
//! Provides a structured snapshot of an app's AX tree where each element is
//! retained and addressable by an opaque `elementId`, plus direct actuation
//! (`AXUIElementPerformAction`, `AXUIElementSetAttributeValue`) that operates a
//! target WITHOUT a coordinate and WITHOUT moving the pointer — the robust,
//! public-API path the TS layer prefers when a `findElement` target is present.
//!
//! Retained `AXUIElementRef`s are held in a per-snapshot table so the TS layer
//! can capture once (during perception) and act later. Snapshots have a TTL and
//! are garbage-collected so refs never leak.

use core_foundation::array::CFArray;
use core_foundation::base::{CFGetTypeID, CFRelease, CFRetain, CFTypeRef, TCFType};
use core_foundation::boolean::CFBoolean;
use core_foundation::number::CFNumber;
use core_foundation::string::{CFString, CFStringRef};
use napi_derive::napi;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::os::raw::c_void;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

// --- Accessibility FFI (public ApplicationServices) ---------------------------

#[allow(non_camel_case_types)]
type AXUIElementRef = *const c_void;
#[allow(non_camel_case_types)]
type AXValueRef = *const c_void;
type AXError = i32;

const K_AX_ERROR_SUCCESS: AXError = 0;

// AXValueType constants (from ApplicationServices/AXValueConstants.h).
const K_AX_VALUE_CGPOINT_TYPE: u32 = 1;
const K_AX_VALUE_CGSIZE_TYPE: u32 = 2;

#[repr(C)]
#[derive(Clone, Copy)]
struct CGPointC {
    x: f64,
    y: f64,
}
#[repr(C)]
#[derive(Clone, Copy)]
struct CGSizeC {
    width: f64,
    height: f64,
}

#[link(name = "ApplicationServices", kind = "framework")]
extern "C" {
    fn AXValueGetTypeID() -> usize;
    fn AXUIElementCreateApplication(pid: i32) -> AXUIElementRef;
    fn AXUIElementCopyAttributeValue(
        element: AXUIElementRef,
        attribute: CFStringRef,
        value: *mut CFTypeRef,
    ) -> AXError;
    fn AXUIElementPerformAction(element: AXUIElementRef, action: CFStringRef) -> AXError;
    fn AXUIElementSetAttributeValue(
        element: AXUIElementRef,
        attribute: CFStringRef,
        value: CFTypeRef,
    ) -> AXError;
    fn AXValueGetValue(value: AXValueRef, the_type: u32, value_ptr: *mut c_void) -> bool;
    fn AXIsProcessTrusted() -> bool;
}

// --- Retained element wrapper -------------------------------------------------

/// A retained AXUIElementRef. CFRetain on capture, CFRelease on drop. The raw
/// pointer is Send-safe here because access is serialized through the SNAPSHOTS
/// mutex and AX calls are thread-safe for distinct refs.
struct AxRef(AXUIElementRef);
unsafe impl Send for AxRef {}
impl Drop for AxRef {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe { CFRelease(self.0 as CFTypeRef) };
        }
    }
}

struct Snapshot {
    created: Instant,
    elements: Vec<AxRef>,
}

static SNAPSHOTS: Mutex<Option<HashMap<u32, Snapshot>>> = Mutex::new(None);
static NEXT_SNAPSHOT_ID: AtomicU32 = AtomicU32::new(1);
const SNAPSHOT_TTL: Duration = Duration::from_secs(120);

fn gc_expired(map: &mut HashMap<u32, Snapshot>) {
    let now = Instant::now();
    map.retain(|_, s| now.duration_since(s.created) < SNAPSHOT_TTL);
}

// --- CF helpers ---------------------------------------------------------------

fn cfstr(s: &str) -> CFString {
    CFString::new(s)
}

/// Copy a CFString attribute as a Rust String, if present.
unsafe fn copy_string_attr(element: AXUIElementRef, attr: &str) -> Option<String> {
    let mut value: CFTypeRef = std::ptr::null();
    let err = AXUIElementCopyAttributeValue(element, cfstr(attr).as_concrete_TypeRef(), &mut value);
    if err != K_AX_ERROR_SUCCESS || value.is_null() {
        return None;
    }
    copied_value_to_string(value)
}

/// AXValue is polymorphic. Never reinterpret a CFBoolean/CFNumber as CFString:
/// Foundation raises an Objective-C exception that Rust cannot catch.
unsafe fn copied_value_to_string(value: CFTypeRef) -> Option<String> {
    let kind = CFGetTypeID(value);
    if kind == CFString::type_id() {
        return Some(CFString::wrap_under_create_rule(value as CFStringRef).to_string());
    }
    if kind == CFBoolean::type_id() {
        return Some(bool::from(CFBoolean::wrap_under_create_rule(value as _)).to_string());
    }
    if kind == CFNumber::type_id() {
        let number = CFNumber::wrap_under_create_rule(value as _);
        return number
            .to_i64()
            .map(|number| number.to_string())
            .or_else(|| {
                number
                    .to_f64()
                    .filter(|number| number.is_finite())
                    .map(|number| number.to_string())
            });
    }
    CFRelease(value);
    None
}

/// Copy a CGPoint/CGSize AXValue attribute pair (position + size) into bounds.
unsafe fn copy_bounds(element: AXUIElementRef) -> Option<(f64, f64, f64, f64)> {
    let mut pos_ref: CFTypeRef = std::ptr::null();
    let mut size_ref: CFTypeRef = std::ptr::null();
    let e1 = AXUIElementCopyAttributeValue(
        element,
        cfstr("AXPosition").as_concrete_TypeRef(),
        &mut pos_ref,
    );
    let e2 = AXUIElementCopyAttributeValue(
        element,
        cfstr("AXSize").as_concrete_TypeRef(),
        &mut size_ref,
    );
    if e1 != K_AX_ERROR_SUCCESS
        || e2 != K_AX_ERROR_SUCCESS
        || pos_ref.is_null()
        || size_ref.is_null()
    {
        if !pos_ref.is_null() {
            CFRelease(pos_ref);
        }
        if !size_ref.is_null() {
            CFRelease(size_ref);
        }
        return None;
    }
    if CFGetTypeID(pos_ref) != AXValueGetTypeID() || CFGetTypeID(size_ref) != AXValueGetTypeID() {
        CFRelease(pos_ref);
        CFRelease(size_ref);
        return None;
    }
    let mut point = CGPointC { x: 0.0, y: 0.0 };
    let mut size = CGSizeC {
        width: 0.0,
        height: 0.0,
    };
    let ok1 = AXValueGetValue(
        pos_ref as AXValueRef,
        K_AX_VALUE_CGPOINT_TYPE,
        &mut point as *mut _ as *mut c_void,
    );
    let ok2 = AXValueGetValue(
        size_ref as AXValueRef,
        K_AX_VALUE_CGSIZE_TYPE,
        &mut size as *mut _ as *mut c_void,
    );
    CFRelease(pos_ref);
    CFRelease(size_ref);
    if ok1 && ok2 {
        Some((point.x, point.y, size.width, size.height))
    } else {
        None
    }
}

/// Copy the AXChildren array as raw retained refs (each already +1 by AX copy).
unsafe fn copy_children(element: AXUIElementRef) -> Vec<AXUIElementRef> {
    let mut value: CFTypeRef = std::ptr::null();
    let err = AXUIElementCopyAttributeValue(
        element,
        cfstr("AXChildren").as_concrete_TypeRef(),
        &mut value,
    );
    if err != K_AX_ERROR_SUCCESS || value.is_null() {
        return Vec::new();
    }
    if CFGetTypeID(value) != CFArray::<CFTypeRef>::type_id() {
        CFRelease(value);
        return Vec::new();
    }
    let array: CFArray = CFArray::wrap_under_create_rule(value as _);
    let mut out = Vec::new();
    for i in 0..array.len() {
        if let Some(item) = array.get(i) {
            let ptr = *item as AXUIElementRef;
            if !ptr.is_null() {
                // Retain so the ref outlives the CFArray drop below.
                CFRetain(ptr as CFTypeRef);
                out.push(ptr);
            }
        }
    }
    out
}

// --- Public napi surface ------------------------------------------------------

/// Whether this process is a trusted Accessibility client. The TS layer uses
/// this to decide whether AX actuation can work at all before attempting it.
#[napi(catch_unwind)]
pub fn ax_is_trusted() -> bool {
    unsafe { AXIsProcessTrusted() }
}

/// Capture the AX tree of `pid` up to `max_depth`, retaining each element under
/// an opaque `elementId`. Returns JSON:
///   { "snapshotId": <u32>, "elements": [ { elementId, role, name?, value?,
///     actionable, bounds? }, ... ] }
/// Elements are returned pre-order; `actionable` is derived on the TS side from
/// the role (reusing role-normalization), so here we return the raw AX role.
#[napi(catch_unwind)]
pub fn get_ax_elements(pid: i32, max_depth: u32) -> napi::Result<String> {
    if !unsafe { AXIsProcessTrusted() } {
        return Err(napi::Error::from_reason(
            "Accessibility permission not granted",
        ));
    }
    let app = unsafe { AXUIElementCreateApplication(pid) };
    if app.is_null() {
        return Err(napi::Error::from_reason(
            "Failed to create AX application element",
        ));
    }

    let mut refs: Vec<AxRef> = Vec::new();
    let mut nodes: Vec<Value> = Vec::new();

    // Iterative pre-order walk with an explicit stack of (ref, depth). The app
    // ref is index 0. Every ref pushed here is +1 retained and owned by `refs`.
    unsafe {
        let mut stack: Vec<(AXUIElementRef, u32)> = vec![(app, 0)];
        while let Some((element, depth)) = stack.pop() {
            let element_id = refs.len() as u32;
            let role = copy_string_attr(element, "AXRole");
            let name = copy_string_attr(element, "AXTitle")
                .filter(|name| !name.trim().is_empty())
                .or_else(|| {
                    copy_string_attr(element, "AXDescription")
                        .filter(|name| !name.trim().is_empty())
                });
            let value = copy_string_attr(element, "AXValue");
            let bounds = copy_bounds(element);

            let mut node = json!({ "elementId": element_id, "role": role });
            if let Some(n) = name {
                node["name"] = json!(n);
            }
            if let Some(v) = value {
                node["value"] = json!(v);
            }
            if let Some((x, y, w, h)) = bounds {
                node["bounds"] = json!({ "x": x, "y": y, "width": w, "height": h });
            }
            nodes.push(node);

            if depth < max_depth {
                let children = copy_children(element);
                // Push children so they pop in document order.
                for child in children.into_iter().rev() {
                    stack.push((child, depth + 1));
                }
            }
            refs.push(AxRef(element));
            // Cap the snapshot so a pathological tree can't exhaust memory.
            // Any children still on the stack were CFRetain'd in copy_children
            // but not yet wrapped in an AxRef, so release them here to avoid a
            // leak when we stop early.
            if refs.len() >= 5000 {
                for (leftover, _) in stack.drain(..) {
                    if !leftover.is_null() {
                        CFRelease(leftover as CFTypeRef);
                    }
                }
                break;
            }
        }
    }

    let snapshot_id = NEXT_SNAPSHOT_ID.fetch_add(1, Ordering::SeqCst);
    {
        let mut guard = SNAPSHOTS.lock().unwrap_or_else(|e| e.into_inner());
        let map = guard.get_or_insert_with(HashMap::new);
        gc_expired(map);
        map.insert(
            snapshot_id,
            Snapshot {
                created: Instant::now(),
                elements: refs,
            },
        );
    }

    Ok(json!({ "snapshotId": snapshot_id, "elements": nodes }).to_string())
}

/// Resolve a retained ref for (snapshot, element) and validate it is still live
/// by reading AXRole. Returns the raw ref pointer or a structured error.
fn with_live_ref<T>(
    snapshot_id: u32,
    element_id: u32,
    f: impl FnOnce(AXUIElementRef) -> Result<T, String>,
) -> Result<T, String> {
    let guard = SNAPSHOTS.lock().unwrap_or_else(|e| e.into_inner());
    let map = guard.as_ref().ok_or_else(|| "No snapshots".to_string())?;
    let snapshot = map
        .get(&snapshot_id)
        .ok_or_else(|| "Snapshot not found or expired".to_string())?;
    let ax = snapshot
        .elements
        .get(element_id as usize)
        .ok_or_else(|| "Element not found in snapshot".to_string())?;
    let element = ax.0;
    // Staleness check: a dead ref returns an error on any attribute read.
    let role = unsafe { copy_string_attr(element, "AXRole") };
    if role.is_none() {
        return Err("Element is stale (UI changed since snapshot)".to_string());
    }
    f(element)
}

/// Perform an AX action (default "AXPress") on a retained element. This actuates
/// the target directly — no coordinate, no pointer movement.
#[napi(catch_unwind)]
pub fn ax_perform_action(snapshot_id: u32, element_id: u32, action: String) -> napi::Result<()> {
    with_live_ref(snapshot_id, element_id, |element| {
        let act = if action.is_empty() {
            "AXPress".to_string()
        } else {
            action
        };
        let err = unsafe { AXUIElementPerformAction(element, cfstr(&act).as_concrete_TypeRef()) };
        if err != K_AX_ERROR_SUCCESS {
            return Err(format!(
                "AXUIElementPerformAction failed (AXError {err}) for action {act}"
            ));
        }
        Ok(())
    })
    .map_err(napi::Error::from_reason)
}

/// Set the AXValue of a retained element (e.g. fill a text field) without typing
/// globally.
#[napi(catch_unwind)]
pub fn ax_set_value(snapshot_id: u32, element_id: u32, value: String) -> napi::Result<()> {
    with_live_ref(snapshot_id, element_id, |element| {
        let cf = cfstr(&value);
        let err = unsafe {
            AXUIElementSetAttributeValue(
                element,
                cfstr("AXValue").as_concrete_TypeRef(),
                cf.as_concrete_TypeRef() as CFTypeRef,
            )
        };
        if err != K_AX_ERROR_SUCCESS {
            return Err(format!(
                "AXUIElementSetAttributeValue failed (AXError {err})"
            ));
        }
        Ok(())
    })
    .map_err(napi::Error::from_reason)
}

/// Release a snapshot's retained refs. Idempotent. Also GCs expired snapshots.
#[napi(catch_unwind)]
pub fn release_snapshot(snapshot_id: u32) {
    let mut guard = SNAPSHOTS.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(map) = guard.as_mut() {
        map.remove(&snapshot_id);
        gc_expired(map);
    }
}

/// Test/diagnostic: number of live snapshots retained.
#[napi(catch_unwind)]
pub fn ax_snapshot_count() -> u32 {
    let guard = SNAPSHOTS.lock().unwrap_or_else(|e| e.into_inner());
    guard.as_ref().map(|m| m.len() as u32).unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn polymorphic_ax_values_do_not_reinterpret_foreign_cf_types() {
        unsafe {
            let text = CFString::new("QA ação 日本語");
            assert_eq!(
                copied_value_to_string(CFRetain(text.as_CFTypeRef())),
                Some("QA ação 日本語".to_string())
            );
            let boolean = CFBoolean::true_value();
            assert_eq!(
                copied_value_to_string(CFRetain(boolean.as_CFTypeRef())),
                Some("true".to_string())
            );
            let number = CFNumber::from(42_i64);
            assert_eq!(
                copied_value_to_string(CFRetain(number.as_CFTypeRef())),
                Some("42".to_string())
            );
            let unsupported = CFArray::from_CFTypes(&[text]);
            assert_eq!(
                copied_value_to_string(CFRetain(unsupported.as_CFTypeRef())),
                None
            );
        }
    }
}
