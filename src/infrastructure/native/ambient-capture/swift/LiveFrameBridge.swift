// Native macOS ScreenCaptureKit RAM ring-buffer, CoreImage JPEG crop/scale,
// and Apple Vision on-device OCR bridge for Lilka Handoff.
// Zero disk writes: retains only the latest CVPixelBuffer in RAM under NSLock.

import Foundation
import CoreGraphics
import CoreImage
import CoreMedia
import CoreVideo
import ImageIO
import ScreenCaptureKit
import Vision

private let lumaThumbW = 64
private let lumaThumbH = 36
private let lumaThumbLen = lumaThumbW * lumaThumbH

private struct OcrBlockPayload: Codable {
    let text: String
    let x: Double
    let y: Double
    let width: Double
    let height: Double
    let confidence: Float
}

private let sharedCiContext = CIContext(options: [
    .useSoftwareRenderer: false,
    .cacheIntermediates: false,
])

private final class LiveFrameSession: NSObject, SCStreamOutput, SCStreamDelegate, @unchecked Sendable {
    private var stream: SCStream?
    private let sampleQueue = DispatchQueue(label: "com.lilka.live-screen.samples", qos: .userInitiated)
    private let stateLock = NSLock()
    private var isStopping = false

    private var latestPixelBuffer: CVPixelBuffer?
    private var frameSeq: UInt64 = 0
    private var latestTimestampMs: UInt64 = 0
    private var displayBounds: CGRect = .zero
    private var scaleFactor: Double = 1.0

    private var cachedLumaSeq: UInt64 = 0
    private var cachedLuma: [UInt8] = [UInt8](repeating: 0, count: lumaThumbLen)

    func start(displayId: UInt32, excludePid: Int32) throws {
        let contentSem = DispatchSemaphore(value: 0)
        var fetchedContent: SCShareableContent?
        var fetchErr: Error?

        SCShareableContent.getExcludingDesktopWindows(false, onScreenWindowsOnly: true) { content, err in
            fetchedContent = content
            fetchErr = err
            contentSem.signal()
        }

        if contentSem.wait(timeout: .now() + .seconds(5)) == .timedOut {
            throw NSError(
                domain: "LilkaLiveScreen",
                code: 1,
                userInfo: [NSLocalizedDescriptionKey: "Timed out querying macOS displays"]
            )
        }
        if let fetchErr = fetchErr {
            throw fetchErr
        }
        guard let content = fetchedContent else {
            throw NSError(
                domain: "LilkaLiveScreen",
                code: 2,
                userInfo: [NSLocalizedDescriptionKey: "No shareable displays available"]
            )
        }

        let targetDisplay: SCDisplay
        if displayId != 0, let matched = content.displays.first(where: { $0.displayID == displayId }) {
            targetDisplay = matched
        } else if let mainMatched = content.displays.first(where: { $0.displayID == CGMainDisplayID() }) {
            targetDisplay = mainMatched
        } else if let first = content.displays.first {
            targetDisplay = first
        } else {
            throw NSError(
                domain: "LilkaLiveScreen",
                code: 3,
                userInfo: [NSLocalizedDescriptionKey: "No display found"]
            )
        }

        let excludedApps: [SCRunningApplication]
        if excludePid > 0 {
            excludedApps = content.applications.filter { $0.processID == excludePid }
        } else {
            excludedApps = []
        }

        let cgBounds = CGDisplayBounds(targetDisplay.displayID)
        let resolvedBounds = (cgBounds.width > 0 && cgBounds.height > 0) ? cgBounds : targetDisplay.frame
        var resolvedScale = 1.0
        if let mode = CGDisplayCopyDisplayMode(targetDisplay.displayID), mode.width > 0 {
            resolvedScale = max(1.0, Double(mode.pixelWidth) / Double(mode.width))
        }

        // Capture native Retina pixels (capped at 3840px long edge) so 1:1 crops stay crisp on 4K displays.
        let rawPixelW = max(2, Int((Double(resolvedBounds.width) * resolvedScale).rounded()))
        let rawPixelH = max(2, Int((Double(resolvedBounds.height) * resolvedScale).rounded()))
        let capScale = min(1.0, 3840.0 / Double(max(rawPixelW, rawPixelH)))
        let capW = max(2, (Int((Double(rawPixelW) * capScale).rounded()) / 2) * 2)
        let capH = max(2, (Int((Double(rawPixelH) * capScale).rounded()) / 2) * 2)

        let filter = SCContentFilter(
            display: targetDisplay,
            excludingApplications: excludedApps,
            exceptingWindows: []
        )

        let config = SCStreamConfiguration()
        config.width = capW
        config.height = capH
        config.minimumFrameInterval = CMTime(value: 1, timescale: 10)
        config.pixelFormat = kCVPixelFormatType_32BGRA
        config.showsCursor = true
        config.queueDepth = 2
        if #available(macOS 13.0, *) {
            config.capturesAudio = false
        }

        let stream = SCStream(filter: filter, configuration: config, delegate: self)
        try stream.addStreamOutput(self, type: .screen, sampleHandlerQueue: sampleQueue)

        stateLock.lock()
        self.stream = stream
        self.isStopping = false
        self.latestPixelBuffer = nil
        self.frameSeq = 0
        self.latestTimestampMs = 0
        self.cachedLumaSeq = 0
        self.displayBounds = resolvedBounds
        self.scaleFactor = resolvedScale
        stateLock.unlock()

        let startSem = DispatchSemaphore(value: 0)
        var startErr: Error?
        stream.startCapture { err in
            startErr = err
            startSem.signal()
        }
        if startSem.wait(timeout: .now() + .seconds(5)) == .timedOut {
            throw NSError(
                domain: "LilkaLiveScreen",
                code: 4,
                userInfo: [NSLocalizedDescriptionKey: "Timed out starting ScreenCaptureKit live stream"]
            )
        }
        if let startErr = startErr {
            throw startErr
        }
    }

    func stream(
        _ stream: SCStream,
        didOutputSampleBuffer sampleBuffer: CMSampleBuffer,
        of type: SCStreamOutputType
    ) {
        guard type == .screen, CMSampleBufferIsValid(sampleBuffer) else { return }
        guard let attachments = CMSampleBufferGetSampleAttachmentsArray(sampleBuffer, createIfNecessary: false) as? [[SCStreamFrameInfo: Any]],
              let statusRaw = attachments.first?[.status] as? Int,
              let status = SCFrameStatus(rawValue: statusRaw),
              status == .complete else {
            return
        }
        guard let pixelBuffer = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }

        let nowMs = UInt64(Date().timeIntervalSince1970 * 1000.0)
        stateLock.lock()
        if !isStopping {
            latestPixelBuffer = pixelBuffer
            frameSeq &+= 1
            latestTimestampMs = nowMs
        }
        stateLock.unlock()
    }

    func stream(_ stream: SCStream, didStopWithError error: Error) {
        stateLock.lock()
        isStopping = true
        stateLock.unlock()
    }

    func stop() -> Int32 {
        stateLock.lock()
        let alreadyStopping = isStopping
        isStopping = true
        let streamRef = stream
        stream = nil
        stateLock.unlock()

        if !alreadyStopping, let streamRef = streamRef {
            let stopSem = DispatchSemaphore(value: 0)
            streamRef.stopCapture { _ in
                stopSem.signal()
            }
            _ = stopSem.wait(timeout: .now() + .seconds(3))
        }

        sampleQueue.sync {}

        stateLock.lock()
        latestPixelBuffer = nil
        let finalCount = frameSeq
        stateLock.unlock()
        return Int32(min(finalCount, UInt64(Int32.max)))
    }

    func pollLuma(
        outFrameSeq: UnsafeMutablePointer<UInt64>,
        outTimestampMs: UnsafeMutablePointer<UInt64>,
        outDisplayX: UnsafeMutablePointer<Double>,
        outDisplayY: UnsafeMutablePointer<Double>,
        outDisplayW: UnsafeMutablePointer<Double>,
        outDisplayH: UnsafeMutablePointer<Double>,
        outScale: UnsafeMutablePointer<Double>,
        outLuma64x36: UnsafeMutablePointer<UInt8>
    ) -> Int32 {
        stateLock.lock()
        let pb = latestPixelBuffer
        let seq = frameSeq
        let tsMs = latestTimestampMs
        let bounds = displayBounds
        let scale = scaleFactor
        let cacheHit = (cachedLumaSeq == seq && seq > 0)
        let cachedCopy = cacheHit ? cachedLuma : []
        stateLock.unlock()

        guard let pixelBuffer = pb, seq > 0 else {
            outFrameSeq.pointee = 0
            outTimestampMs.pointee = 0
            outDisplayX.pointee = Double(bounds.origin.x)
            outDisplayY.pointee = Double(bounds.origin.y)
            outDisplayW.pointee = Double(bounds.size.width)
            outDisplayH.pointee = Double(bounds.size.height)
            outScale.pointee = scale
            return 0
        }

        let luma: [UInt8]
        if cacheHit {
            luma = cachedCopy
        } else {
            luma = computeLuma64x36(from: pixelBuffer)
            stateLock.lock()
            if frameSeq == seq {
                cachedLuma = luma
                cachedLumaSeq = seq
            }
            stateLock.unlock()
        }

        outFrameSeq.pointee = seq
        outTimestampMs.pointee = tsMs
        outDisplayX.pointee = Double(bounds.origin.x)
        outDisplayY.pointee = Double(bounds.origin.y)
        outDisplayW.pointee = Double(bounds.size.width)
        outDisplayH.pointee = Double(bounds.size.height)
        outScale.pointee = scale
        luma.withUnsafeBufferPointer { buf in
            if let base = buf.baseAddress {
                outLuma64x36.update(from: base, count: lumaThumbLen)
            }
        }
        return 1
    }

    func grabJpegBase64(
        maxWidth: UInt32,
        quality: Double,
        cropX: Double,
        cropY: Double,
        cropW: Double,
        cropH: Double,
        outWidth: UnsafeMutablePointer<UInt32>,
        outHeight: UnsafeMutablePointer<UInt32>
    ) throws -> String {
        stateLock.lock()
        let pb = latestPixelBuffer
        stateLock.unlock()

        guard let pixelBuffer = pb else {
            throw NSError(
                domain: "LilkaLiveScreen",
                code: 5,
                userInfo: [NSLocalizedDescriptionKey: "No live frame available yet"]
            )
        }

        var ciImage = CIImage(cvPixelBuffer: pixelBuffer)
        let fullExtent = ciImage.extent

        if cropW > 0.0 && cropH > 0.0 {
            let cx = max(0.0, min(1.0, cropX))
            let cy = max(0.0, min(1.0, cropY))
            let cw = max(0.0, min(1.0 - cx, cropW))
            let ch = max(0.0, min(1.0 - cy, cropH))
            if cw > 0.0 && ch > 0.0 {
                // Convert normalized top-left [cx, cy, cw, ch] into CoreImage bottom-left pixel rect.
                let rx = fullExtent.origin.x + floor(cx * Double(fullExtent.width))
                let rw = max(1.0, (cw * Double(fullExtent.width)).rounded())
                let rh = max(1.0, (ch * Double(fullExtent.height)).rounded())
                let ry = fullExtent.origin.y + floor((1.0 - cy - ch) * Double(fullExtent.height))
                let rect = CGRect(x: rx, y: ry, width: rw, height: rh).intersection(fullExtent)
                if !rect.isEmpty {
                    ciImage = ciImage.cropped(to: rect)
                    ciImage = ciImage.transformed(
                        by: CGAffineTransform(translationX: -ciImage.extent.origin.x, y: -ciImage.extent.origin.y)
                    )
                }
            }
        }

        let targetMaxW = maxWidth == 0 ? 1280.0 : Double(maxWidth)
        if Double(ciImage.extent.width) > targetMaxW {
            let scale = targetMaxW / Double(ciImage.extent.width)
            if let lanczos = CIFilter(name: "CILanczosScaleTransform") {
                lanczos.setValue(ciImage, forKey: kCIInputImageKey)
                lanczos.setValue(scale, forKey: kCIInputScaleKey)
                lanczos.setValue(1.0, forKey: kCIInputAspectRatioKey)
                if let output = lanczos.outputImage {
                    ciImage = output
                } else {
                    ciImage = ciImage.transformed(by: CGAffineTransform(scaleX: scale, y: scale))
                }
            } else {
                ciImage = ciImage.transformed(by: CGAffineTransform(scaleX: scale, y: scale))
            }
            if ciImage.extent.origin != .zero {
                ciImage = ciImage.transformed(
                    by: CGAffineTransform(translationX: -ciImage.extent.origin.x, y: -ciImage.extent.origin.y)
                )
            }
        }

        let renderRect = ciImage.extent.integral
        guard !renderRect.isEmpty,
              let cgImage = sharedCiContext.createCGImage(ciImage, from: renderRect) else {
            throw NSError(
                domain: "LilkaLiveScreen",
                code: 6,
                userInfo: [NSLocalizedDescriptionKey: "Failed rendering CGImage from live CVPixelBuffer"]
            )
        }

        let data = NSMutableData()
        guard let dest = CGImageDestinationCreateWithData(data as CFMutableData, "public.jpeg" as CFString, 1, nil) else {
            throw NSError(
                domain: "LilkaLiveScreen",
                code: 7,
                userInfo: [NSLocalizedDescriptionKey: "Failed creating JPEG destination"]
            )
        }

        let normalizedQuality: Double
        if quality <= 0.0 {
            normalizedQuality = 0.8
        } else if quality > 1.0 {
            normalizedQuality = min(1.0, quality / 100.0)
        } else {
            normalizedQuality = max(0.1, min(1.0, quality))
        }

        let props: [CFString: Any] = [
            kCGImageDestinationLossyCompressionQuality: normalizedQuality
        ]
        CGImageDestinationAddImage(dest, cgImage, props as CFDictionary)
        guard CGImageDestinationFinalize(dest) else {
            throw NSError(
                domain: "LilkaLiveScreen",
                code: 8,
                userInfo: [NSLocalizedDescriptionKey: "Failed finalizing JPEG image"]
            )
        }

        outWidth.pointee = UInt32(cgImage.width)
        outHeight.pointee = UInt32(cgImage.height)
        return (data as Data).base64EncodedString()
    }

    func ocrJson(cropX: Double, cropY: Double, cropW: Double, cropH: Double) throws -> String {
        stateLock.lock()
        let pb = latestPixelBuffer
        stateLock.unlock()

        guard let pixelBuffer = pb else {
            throw NSError(
                domain: "LilkaLiveScreen",
                code: 9,
                userInfo: [NSLocalizedDescriptionKey: "No live frame available yet"]
            )
        }

        var originX = 0.0
        var originY = 0.0
        var spanW = 1.0
        var spanH = 1.0

        let handler: VNImageRequestHandler
        if cropW > 0.0 && cropH > 0.0 {
            let cx = max(0.0, min(1.0, cropX))
            let cy = max(0.0, min(1.0, cropY))
            let cw = max(0.0, min(1.0 - cx, cropW))
            let ch = max(0.0, min(1.0 - cy, cropH))
            if cw > 0.0 && ch > 0.0 {
                let fullCi = CIImage(cvPixelBuffer: pixelBuffer)
                let extent = fullCi.extent
                let rx = extent.origin.x + floor(cx * Double(extent.width))
                let rw = max(1.0, (cw * Double(extent.width)).rounded())
                let rh = max(1.0, (ch * Double(extent.height)).rounded())
                let ry = extent.origin.y + floor((1.0 - cy - ch) * Double(extent.height))
                let rect = CGRect(x: rx, y: ry, width: rw, height: rh).intersection(extent)
                if !rect.isEmpty,
                   let croppedCg = sharedCiContext.createCGImage(fullCi.cropped(to: rect), from: rect) {
                    originX = Double(rect.origin.x - extent.origin.x) / max(1.0, Double(extent.width))
                    originY = Double(extent.maxY - rect.maxY) / max(1.0, Double(extent.height))
                    spanW = Double(rect.width) / max(1.0, Double(extent.width))
                    spanH = Double(rect.height) / max(1.0, Double(extent.height))
                    handler = VNImageRequestHandler(cgImage: croppedCg, options: [:])
                } else {
                    handler = VNImageRequestHandler(cvPixelBuffer: pixelBuffer, options: [:])
                }
            } else {
                handler = VNImageRequestHandler(cvPixelBuffer: pixelBuffer, options: [:])
            }
        } else {
            handler = VNImageRequestHandler(cvPixelBuffer: pixelBuffer, options: [:])
        }

        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .fast
        request.usesLanguageCorrection = true
        if #available(macOS 13.0, *) {
            request.automaticallyDetectsLanguage = true
        }

        try handler.perform([request])

        var blocks: [OcrBlockPayload] = []
        if let observations = request.results {
            blocks.reserveCapacity(observations.count)
            for obs in observations {
                guard let candidate = obs.topCandidates(1).first else { continue }
                let trimmed = candidate.string.trimmingCharacters(in: .whitespacesAndNewlines)
                if trimmed.isEmpty { continue }

                // Vision boundingBox is normalized bottom-left [0..1]; convert to top-left [0..1] full-frame.
                let bb = obs.boundingBox
                let localX = Double(bb.origin.x)
                let localY = Double(1.0 - bb.origin.y - bb.size.height)
                let localW = Double(bb.size.width)
                let localH = Double(bb.size.height)

                let fullX = max(0.0, min(1.0, originX + localX * spanW))
                let fullY = max(0.0, min(1.0, originY + localY * spanH))
                let fullW = max(0.0, min(1.0 - fullX, localW * spanW))
                let fullH = max(0.0, min(1.0 - fullY, localH * spanH))

                blocks.append(OcrBlockPayload(
                    text: trimmed,
                    x: fullX,
                    y: fullY,
                    width: fullW,
                    height: fullH,
                    confidence: candidate.confidence
                ))
            }
        }

        let encoded = try JSONEncoder().encode(blocks)
        return String(decoding: encoded, as: UTF8.self)
    }
}

private func computeLuma64x36(from pixelBuffer: CVPixelBuffer) -> [UInt8] {
    var out = [UInt8](repeating: 0, count: lumaThumbLen)
    let lockResult = CVPixelBufferLockBaseAddress(pixelBuffer, .readOnly)
    guard lockResult == kCVReturnSuccess else {
        return out
    }
    defer {
        CVPixelBufferUnlockBaseAddress(pixelBuffer, .readOnly)
    }

    guard let baseAddress = CVPixelBufferGetBaseAddress(pixelBuffer) else {
        return out
    }
    let width = CVPixelBufferGetWidth(pixelBuffer)
    let height = CVPixelBufferGetHeight(pixelBuffer)
    let bytesPerRow = CVPixelBufferGetBytesPerRow(pixelBuffer)
    guard width > 0, height > 0, bytesPerRow >= width * 4 else {
        return out
    }

    let rawPtr = baseAddress.assumingMemoryBound(to: UInt8.self)
    for y in 0..<lumaThumbH {
        let sy = min(height - 1, ((2 * y + 1) * height) / (2 * lumaThumbH))
        let rowOffset = sy * bytesPerRow
        for x in 0..<lumaThumbW {
            let sx = min(width - 1, ((2 * x + 1) * width) / (2 * lumaThumbW))
            let off = rowOffset + sx * 4
            // kCVPixelFormatType_32BGRA byte layout: [0]=B, [1]=G, [2]=R, [3]=A
            let b = Int(rawPtr[off])
            let g = Int(rawPtr[off + 1])
            let r = Int(rawPtr[off + 2])
            let luma = (2126 * r + 7152 * g + 722 * b + 5000) / 10000
            out[y * lumaThumbW + x] = UInt8(max(0, min(255, luma)))
        }
    }
    return out
}

private let liveScreenLock = NSLock()
private var activeLiveScreen: LiveFrameSession?

private func liveDupCString(_ str: String) -> UnsafeMutablePointer<CChar>? {
    return strdup(str)
}

@_cdecl("lilka_live_screen_start")
public func lilkaLiveScreenStart(
    _ displayId: UInt32,
    _ excludePid: Int32,
    _ errOut: UnsafeMutablePointer<UnsafeMutablePointer<CChar>?>?
) -> Int32 {
    liveScreenLock.lock()
    let previous = activeLiveScreen
    activeLiveScreen = nil
    liveScreenLock.unlock()

    if let previous = previous {
        _ = previous.stop()
    }

    let session = LiveFrameSession()
    do {
        try session.start(displayId: displayId, excludePid: excludePid)
        liveScreenLock.lock()
        activeLiveScreen = session
        liveScreenLock.unlock()
        return 0
    } catch {
        errOut?.pointee = liveDupCString(error.localizedDescription)
        return -1
    }
}

@_cdecl("lilka_live_screen_stop")
public func lilkaLiveScreenStop() -> Int32 {
    liveScreenLock.lock()
    let session = activeLiveScreen
    activeLiveScreen = nil
    liveScreenLock.unlock()

    guard let session = session else {
        return 0
    }
    return session.stop()
}

@_cdecl("lilka_live_screen_poll_luma")
public func lilkaLiveScreenPollLuma(
    _ outFrameSeq: UnsafeMutablePointer<UInt64>,
    _ outTimestampMs: UnsafeMutablePointer<UInt64>,
    _ outDisplayX: UnsafeMutablePointer<Double>,
    _ outDisplayY: UnsafeMutablePointer<Double>,
    _ outDisplayW: UnsafeMutablePointer<Double>,
    _ outDisplayH: UnsafeMutablePointer<Double>,
    _ outScale: UnsafeMutablePointer<Double>,
    _ outLuma64x36: UnsafeMutablePointer<UInt8>
) -> Int32 {
    liveScreenLock.lock()
    let session = activeLiveScreen
    liveScreenLock.unlock()

    guard let session = session else {
        outFrameSeq.pointee = 0
        outTimestampMs.pointee = 0
        outDisplayX.pointee = 0
        outDisplayY.pointee = 0
        outDisplayW.pointee = 0
        outDisplayH.pointee = 0
        outScale.pointee = 1.0
        return 0
    }

    return session.pollLuma(
        outFrameSeq: outFrameSeq,
        outTimestampMs: outTimestampMs,
        outDisplayX: outDisplayX,
        outDisplayY: outDisplayY,
        outDisplayW: outDisplayW,
        outDisplayH: outDisplayH,
        outScale: outScale,
        outLuma64x36: outLuma64x36
    )
}

@_cdecl("lilka_live_screen_grab_jpeg")
public func lilkaLiveScreenGrabJpeg(
    _ maxWidth: UInt32,
    _ quality: Double,
    _ cropX: Double,
    _ cropY: Double,
    _ cropW: Double,
    _ cropH: Double,
    _ outWidth: UnsafeMutablePointer<UInt32>,
    _ outHeight: UnsafeMutablePointer<UInt32>,
    _ errOut: UnsafeMutablePointer<UnsafeMutablePointer<CChar>?>?
) -> UnsafeMutablePointer<CChar>? {
    liveScreenLock.lock()
    let session = activeLiveScreen
    liveScreenLock.unlock()

    guard let session = session else {
        errOut?.pointee = liveDupCString("Live screen watch is not active")
        return nil
    }

    do {
        let base64 = try session.grabJpegBase64(
            maxWidth: maxWidth,
            quality: quality,
            cropX: cropX,
            cropY: cropY,
            cropW: cropW,
            cropH: cropH,
            outWidth: outWidth,
            outHeight: outHeight
        )
        return liveDupCString(base64)
    } catch {
        errOut?.pointee = liveDupCString(error.localizedDescription)
        return nil
    }
}

@_cdecl("lilka_live_screen_ocr_json")
public func lilkaLiveScreenOcrJson(
    _ cropX: Double,
    _ cropY: Double,
    _ cropW: Double,
    _ cropH: Double,
    _ errOut: UnsafeMutablePointer<UnsafeMutablePointer<CChar>?>?
) -> UnsafeMutablePointer<CChar>? {
    liveScreenLock.lock()
    let session = activeLiveScreen
    liveScreenLock.unlock()

    guard let session = session else {
        errOut?.pointee = liveDupCString("Live screen watch is not active")
        return nil
    }

    do {
        let json = try session.ocrJson(cropX: cropX, cropY: cropY, cropW: cropW, cropH: cropH)
        return liveDupCString(json)
    } catch {
        errOut?.pointee = liveDupCString(error.localizedDescription)
        return nil
    }
}

@_cdecl("lilka_live_screen_free_string")
public func lilkaLiveScreenFreeString(_ ptr: UnsafeMutablePointer<CChar>?) {
    if let ptr = ptr {
        free(ptr)
    }
}
