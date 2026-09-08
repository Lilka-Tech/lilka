fn main() {
    napi_build::setup();
    // Link the public macOS frameworks used for AX + Quartz event actuation.
    // ApplicationServices umbrella exposes the Accessibility (AXUIElement*) API;
    // CoreGraphics exposes CGEvent*. Both are public, App Store-safe frameworks.
    #[cfg(target_os = "macos")]
    {
        println!("cargo:rustc-link-lib=framework=ApplicationServices");
        println!("cargo:rustc-link-lib=framework=CoreGraphics");
        println!("cargo:rustc-link-lib=framework=CoreFoundation");
    }
}
