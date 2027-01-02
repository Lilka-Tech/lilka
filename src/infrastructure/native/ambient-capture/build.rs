use std::path::PathBuf;
use std::process::Command;

fn main() {
    napi_build::setup();
    println!("cargo::rustc-check-cfg=cfg(lilka_apple_intelligence)");
    println!("cargo::rustc-check-cfg=cfg(lilka_screen_recorder)");
    println!("cargo::rustc-check-cfg=cfg(lilka_live_screen)");

    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("macos") {
        return;
    }

    println!("cargo:rustc-link-lib=framework=AppKit");
    println!("cargo:rustc-link-lib=framework=ApplicationServices");
    println!("cargo:rustc-link-lib=framework=AVFoundation");
    println!("cargo:rustc-link-lib=framework=CoreAudio");
    println!("cargo:rustc-link-lib=framework=CoreFoundation");
    println!("cargo:rustc-link-lib=framework=CoreGraphics");
    println!("cargo:rustc-link-lib=framework=CoreImage");
    println!("cargo:rustc-link-lib=framework=CoreMedia");
    println!("cargo:rustc-link-lib=framework=CoreVideo");
    println!("cargo:rustc-link-lib=framework=Foundation");
    println!("cargo:rustc-link-lib=framework=ImageIO");
    println!("cargo:rustc-link-lib=framework=IOKit");
    println!("cargo:rustc-link-lib=framework=ScreenCaptureKit");
    println!("cargo:rustc-link-lib=framework=Vision");

    compile_swift_bridges();
}

fn compile_swift_bridges() {
    let manifest_dir = PathBuf::from(std::env::var_os("CARGO_MANIFEST_DIR").unwrap());
    let output_dir = PathBuf::from(std::env::var_os("OUT_DIR").unwrap());
    let ai_source = manifest_dir.join("swift/AppleIntelligenceBridge.swift");
    let rec_source = manifest_dir.join("swift/ScreenRecorderBridge.swift");
    let live_source = manifest_dir.join("swift/LiveFrameBridge.swift");
    println!("cargo:rerun-if-changed={}", ai_source.display());
    println!("cargo:rerun-if-changed={}", rec_source.display());
    println!("cargo:rerun-if-changed={}", live_source.display());

    let sdk_output = match Command::new("xcrun")
        .args(["--sdk", "macosx", "--show-sdk-path"])
        .output()
    {
        Ok(out) if out.status.success() => out,
        _ => return,
    };
    let sdk_path = String::from_utf8_lossy(&sdk_output.stdout).trim().to_owned();

    let target = match std::env::var("TARGET").as_deref() {
        Ok("aarch64-apple-darwin") => "arm64-apple-macosx15.0",
        Ok("x86_64-apple-darwin") => "x86_64-apple-macosx15.0",
        _ => return,
    };

    let object = output_dir.join("lilka_swift_bridges.o");
    let status = Command::new("xcrun")
        .args([
            "swiftc",
            "-parse-as-library",
            "-whole-module-optimization",
            "-O",
            "-emit-object",
            "-module-name",
            "LilkaSwiftBridges",
            "-sdk",
            &sdk_path,
            "-target",
            target,
            "-Xfrontend",
            "-disable-autolink-framework",
            "-Xfrontend",
            "FoundationModels",
        ])
        .arg(&ai_source)
        .arg(&rec_source)
        .arg(&live_source)
        .arg("-o")
        .arg(&object)
        .status();

    match status {
        Ok(s) if s.success() => {
            println!("cargo:rustc-cfg=lilka_apple_intelligence");
            println!("cargo:rustc-cfg=lilka_screen_recorder");
            println!("cargo:rustc-cfg=lilka_live_screen");
            println!("cargo:rustc-link-arg={}", object.display());
            println!("cargo:rustc-link-arg=-Wl,-weak_framework,FoundationModels");
            println!("cargo:rustc-link-arg=-Wl,-rpath,/usr/lib/swift");
            if let Ok(dev) = Command::new("xcode-select").arg("-p").output() {
                if dev.status.success() {
                    let dev_dir = String::from_utf8_lossy(&dev.stdout).trim().to_owned();
                    for runtime in ["swift-5.5/macosx", "swift/macosx"] {
                        println!(
                            "cargo:rustc-link-arg=-Wl,-rpath,{dev_dir}/Toolchains/XcodeDefault.xctoolchain/usr/lib/{runtime}"
                        );
                    }
                }
            }
        }
        _ => {
            println!("cargo:warning=Swift bridges unavailable; falling back to non-Swift paths");
        }
    }
}
