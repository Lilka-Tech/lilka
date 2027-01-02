// Adapted from anomalyco/hex (MIT License, Copyright (c) 2026 Christopher Langton)
// On-device Apple Intelligence (FoundationModels, macOS 26+) bridge for Lilka transcript cleanup.

import Foundation
#if canImport(FoundationModels)
import FoundationModels
#endif

private struct BridgeError: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}

private struct BridgeText: Codable {
    let text: String
}

private let contextWindowMarker = "context-window:"
private let refusalMarker = "refused:"
private let prewarmHoldNanoseconds: UInt64 = 6_000_000_000

private final class BlockingResult<Value: Sendable>: @unchecked Sendable {
    private let lock = NSLock()
    private var value: Result<Value, Error>?

    func store(_ value: Result<Value, Error>) {
        lock.withLock { self.value = value }
    }

    func take() -> Result<Value, Error> {
        lock.withLock { value! }
    }
}

private func blocking<Value: Sendable>(
    timeout: TimeInterval,
    priority: TaskPriority = .userInitiated,
    _ operation: @escaping @Sendable () async throws -> Value
) -> Result<Value, Error> {
    let semaphore = DispatchSemaphore(value: 0)
    let result = BlockingResult<Value>()
    let task = Task.detached(priority: priority) {
        do {
            result.store(.success(try await operation()))
        } catch {
            result.store(.failure(error))
        }
        semaphore.signal()
    }
    guard semaphore.wait(timeout: .now() + timeout) == .success else {
        task.cancel()
        return .failure(BridgeError("Apple Intelligence timed out."))
    }
    return result.take()
}

private func writeError(
    _ error: Error,
    to destination: UnsafeMutablePointer<UnsafeMutablePointer<CChar>?>?
) {
    destination?.pointee = strdup(
        (error as? LocalizedError)?.errorDescription ?? error.localizedDescription
    )
}

#if canImport(FoundationModels)
@available(macOS 26.0, *)
private func respondText(
    instructions: String,
    prompt: String,
    temperature: Double,
    maximumResponseTokens: Int
) async throws -> String {
    let model = SystemLanguageModel(
        useCase: .general,
        guardrails: .permissiveContentTransformations
    )
    let session = LanguageModelSession(model: model, instructions: instructions)
    do {
        return try await session.respond(
            to: prompt,
            options: GenerationOptions(
                temperature: temperature,
                maximumResponseTokens: maximumResponseTokens
            )
        ).content
    } catch LanguageModelSession.GenerationError.exceededContextWindowSize(let context) {
        throw BridgeError("\(contextWindowMarker) \(context.debugDescription)")
    } catch LanguageModelSession.GenerationError.refusal(_, let context) {
        throw BridgeError("\(refusalMarker) \(context.debugDescription)")
    } catch LanguageModelSession.GenerationError.guardrailViolation(let context) {
        throw BridgeError("\(refusalMarker) \(context.debugDescription)")
    }
}
#endif

/// Availability codes:
/// 0 available, 1 device_not_eligible, 2 not_enabled, 3 model_not_ready,
/// 4 unsupported_macos, 5 unknown.
@_cdecl("lilka_ai_availability")
public func lilkaAiAvailability() -> Int32 {
    #if canImport(FoundationModels)
    guard #available(macOS 26.0, *) else { return 4 }
    switch SystemLanguageModel.default.availability {
    case .available:
        return 0
    case .unavailable(.deviceNotEligible):
        return 1
    case .unavailable(.appleIntelligenceNotEnabled):
        return 2
    case .unavailable(.modelNotReady):
        return 3
    case .unavailable:
        return 5
    }
    #else
    return 4
    #endif
}

@_cdecl("lilka_ai_clean_text")
public func lilkaAiCleanText(
    _ instructions: UnsafePointer<CChar>?,
    _ prompt: UnsafePointer<CChar>?,
    _ temperature: Double,
    _ timeoutMs: UInt64,
    _ errorOutput: UnsafeMutablePointer<UnsafeMutablePointer<CChar>?>?
) -> UnsafeMutablePointer<CChar>? {
    #if canImport(FoundationModels)
    guard #available(macOS 26.0, *), let instructions, let prompt else {
        writeError(BridgeError("Apple Intelligence requires macOS 26 or later."), to: errorOutput)
        return nil
    }
    let instructionText = String(cString: instructions)
    let promptText = String(cString: prompt)
    let result = blocking(timeout: TimeInterval(max(timeoutMs, 200)) / 1_000.0) {
        try await respondText(
            instructions: instructionText,
            prompt: promptText,
            temperature: temperature,
            maximumResponseTokens: 1024
        )
    }
    switch result {
    case .success(let text):
        do {
            let data = try JSONEncoder().encode(BridgeText(text: text))
            return strdup(String(decoding: data, as: UTF8.self))
        } catch {
            writeError(error, to: errorOutput)
            return nil
        }
    case .failure(let failure):
        writeError(failure, to: errorOutput)
        return nil
    }
    #else
    writeError(BridgeError("Apple Intelligence requires macOS 26 or later."), to: errorOutput)
    return nil
    #endif
}

@_cdecl("lilka_ai_prewarm")
public func lilkaAiPrewarm(_ instructions: UnsafePointer<CChar>?) {
    #if canImport(FoundationModels)
    guard #available(macOS 26.0, *), let instructions else { return }
    let instructionText = String(cString: instructions)
    Task.detached(priority: .userInitiated) {
        let session = LanguageModelSession(
            model: SystemLanguageModel(
                useCase: .general,
                guardrails: .permissiveContentTransformations
            ),
            instructions: instructionText
        )
        session.prewarm()
        try? await Task.sleep(nanoseconds: prewarmHoldNanoseconds)
        withExtendedLifetime(session) {}
    }
    #endif
}

@_cdecl("lilka_ai_free_string")
public func lilkaAiFreeString(_ string: UnsafeMutablePointer<CChar>?) {
    free(string)
}
