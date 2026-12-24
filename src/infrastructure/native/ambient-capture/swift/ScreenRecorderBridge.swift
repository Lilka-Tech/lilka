import Foundation
import AVFoundation
import CoreGraphics
import CoreMedia
import CoreVideo
import ScreenCaptureKit

private final class ScreenRecorderSession: NSObject, SCStreamOutput, SCStreamDelegate, @unchecked Sendable {
    private var stream: SCStream?
    private var writer: AVAssetWriter?
    private var videoInput: AVAssetWriterInput?
    private var sessionStarted = false
    private let sampleQueue = DispatchQueue(label: "com.lilka.screen-recorder.samples", qos: .userInitiated)
    private let stateLock = NSLock()
    private var isStopping = false
    private var frameCount: Int = 0

    func start(outputPath: String, displayId: UInt32, excludePid: Int32) throws {
        let outputURL = URL(fileURLWithPath: outputPath)
        let dirURL = outputURL.deletingLastPathComponent()
        try FileManager.default.createDirectory(at: dirURL, withIntermediateDirectories: true)
        if FileManager.default.fileExists(atPath: outputPath) {
            try FileManager.default.removeItem(at: outputURL)
        }

        let contentSem = DispatchSemaphore(value: 0)
        var fetchedContent: SCShareableContent?
        var fetchErr: Error?

        SCShareableContent.getExcludingDesktopWindows(false, onScreenWindowsOnly: true) { content, err in
            fetchedContent = content
            fetchErr = err
            contentSem.signal()
        }

        if contentSem.wait(timeout: .now() + .seconds(5)) == .timedOut {
            throw NSError(domain: "LilkaScreenRecorder", code: 1, userInfo: [NSLocalizedDescriptionKey: "Timed out querying macOS displays"])
        }
        if let fetchErr = fetchErr {
            throw fetchErr
        }
        guard let content = fetchedContent else {
            throw NSError(domain: "LilkaScreenRecorder", code: 2, userInfo: [NSLocalizedDescriptionKey: "No shareable displays available"])
        }

        let targetDisplay: SCDisplay
        if displayId != 0, let matched = content.displays.first(where: { $0.displayID == displayId }) {
            targetDisplay = matched
        } else if let first = content.displays.first {
            targetDisplay = first
        } else {
            throw NSError(domain: "LilkaScreenRecorder", code: 3, userInfo: [NSLocalizedDescriptionKey: "No display found"])
        }

        let excludedApps: [SCRunningApplication]
        if excludePid > 0 {
            excludedApps = content.applications.filter { $0.processID == excludePid }
        } else {
            excludedApps = []
        }

        let filter = SCContentFilter(display: targetDisplay, excludingApplications: excludedApps, exceptingWindows: [])

        // Cap long edge at 2560px (even dimensions required by H.264) to keep ultrawide/Retina UI text sharp.
        let srcW = max(2, targetDisplay.width)
        let srcH = max(2, targetDisplay.height)
        let scale = min(1.0, 2560.0 / Double(max(srcW, srcH)))
        let outW = max(2, (Int(Double(srcW) * scale) / 2) * 2)
        let outH = max(2, (Int(Double(srcH) * scale) / 2) * 2)

        let config = SCStreamConfiguration()
        config.width = outW
        config.height = outH
        config.minimumFrameInterval = CMTime(value: 1, timescale: 30)
        config.pixelFormat = kCVPixelFormatType_32BGRA
        config.showsCursor = true
        config.queueDepth = 4
        if #available(macOS 13.0, *) {
            config.capturesAudio = false
        }

        let writer = try AVAssetWriter(outputURL: outputURL, fileType: .mp4)
        let videoSettings: [String: Any] = [
            AVVideoCodecKey: AVVideoCodecType.h264,
            AVVideoWidthKey: outW,
            AVVideoHeightKey: outH,
            AVVideoCompressionPropertiesKey: [
                AVVideoAverageBitRateKey: 8_000_000,
                AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel,
            ],
        ]
        let input = AVAssetWriterInput(mediaType: .video, outputSettings: videoSettings)
        input.expectsMediaDataInRealTime = true
        guard writer.canAdd(input) else {
            throw NSError(domain: "LilkaScreenRecorder", code: 4, userInfo: [NSLocalizedDescriptionKey: "AVAssetWriter cannot add H.264 video input"])
        }
        writer.add(input)
        guard writer.startWriting() else {
            throw writer.error ?? NSError(domain: "LilkaScreenRecorder", code: 5, userInfo: [NSLocalizedDescriptionKey: "AVAssetWriter failed to start"])
        }

        let stream = SCStream(filter: filter, configuration: config, delegate: self)
        try stream.addStreamOutput(self, type: .screen, sampleHandlerQueue: sampleQueue)

        self.writer = writer
        self.videoInput = input
        self.stream = stream
        self.sessionStarted = false
        self.isStopping = false
        self.frameCount = 0

        let startSem = DispatchSemaphore(value: 0)
        var startErr: Error?
        stream.startCapture { err in
            startErr = err
            startSem.signal()
        }
        if startSem.wait(timeout: .now() + .seconds(5)) == .timedOut {
            throw NSError(domain: "LilkaScreenRecorder", code: 6, userInfo: [NSLocalizedDescriptionKey: "Timed out starting ScreenCaptureKit stream"])
        }
        if let startErr = startErr {
            writer.cancelWriting()
            throw startErr
        }
    }

    func stream(_ stream: SCStream, didOutputSampleBuffer sampleBuffer: CMSampleBuffer, of type: SCStreamOutputType) {
        guard type == .screen, CMSampleBufferIsValid(sampleBuffer) else { return }
        guard let attachments = CMSampleBufferGetSampleAttachmentsArray(sampleBuffer, createIfNecessary: false) as? [[SCStreamFrameInfo: Any]],
              let statusRaw = attachments.first?[.status] as? Int,
              let status = SCFrameStatus(rawValue: statusRaw),
              status == .complete else {
            return
        }

        stateLock.lock()
        let stopping = isStopping
        let writerRef = writer
        let inputRef = videoInput
        stateLock.unlock()
        if stopping { return }

        guard let writerRef = writerRef, let inputRef = inputRef, writerRef.status == .writing else { return }
        let pts = CMSampleBufferGetPresentationTimeStamp(sampleBuffer)
        if !sessionStarted {
            writerRef.startSession(atSourceTime: pts)
            sessionStarted = true
        }
        if inputRef.isReadyForMoreMediaData {
            if inputRef.append(sampleBuffer) {
                frameCount += 1
            }
        }
    }

    func stop() -> Int32 {
        stateLock.lock()
        if isStopping {
            stateLock.unlock()
            return Int32(frameCount)
        }
        isStopping = true
        let streamRef = stream
        let writerRef = writer
        let inputRef = videoInput
        stateLock.unlock()

        if let streamRef = streamRef {
            let stopSem = DispatchSemaphore(value: 0)
            streamRef.stopCapture { _ in
                stopSem.signal()
            }
            _ = stopSem.wait(timeout: .now() + .seconds(3))
        }

        // Flush any queued sample callbacks before closing the writer.
        sampleQueue.sync {}

        if let writerRef = writerRef, let inputRef = inputRef {
            if sessionStarted && writerRef.status == .writing {
                inputRef.markAsFinished()
                let finSem = DispatchSemaphore(value: 0)
                writerRef.finishWriting {
                    finSem.signal()
                }
                _ = finSem.wait(timeout: .now() + .seconds(5))
            } else {
                writerRef.cancelWriting()
            }
        }

        stream = nil
        writer = nil
        videoInput = nil
        return Int32(frameCount)
    }
}

private let recorderLock = NSLock()
private var activeRecorder: ScreenRecorderSession?

private func dupCString(_ str: String) -> UnsafeMutablePointer<CChar>? {
    return strdup(str)
}

@_cdecl("lilka_screen_rec_start")
public func lilkaScreenRecStart(
    _ outputPathPtr: UnsafePointer<CChar>,
    _ displayId: UInt32,
    _ excludePid: Int32,
    _ errOut: UnsafeMutablePointer<UnsafeMutablePointer<CChar>?>?
) -> Int32 {
    let outputPath = String(cString: outputPathPtr)
    recorderLock.lock()
    defer { recorderLock.unlock() }

    if let existing = activeRecorder {
        _ = existing.stop()
        activeRecorder = nil
    }

    let session = ScreenRecorderSession()
    do {
        try session.start(outputPath: outputPath, displayId: displayId, excludePid: excludePid)
        activeRecorder = session
        return 0
    } catch {
        errOut?.pointee = dupCString(error.localizedDescription)
        return -1
    }
}

@_cdecl("lilka_screen_rec_stop")
public func lilkaScreenRecStop() -> Int32 {
    recorderLock.lock()
    let session = activeRecorder
    activeRecorder = nil
    recorderLock.unlock()

    guard let session = session else {
        return 0
    }
    return session.stop()
}

@_cdecl("lilka_screen_rec_free_string")
public func lilkaScreenRecFreeString(_ ptr: UnsafeMutablePointer<CChar>?) {
    if let ptr = ptr {
        free(ptr)
    }
}
