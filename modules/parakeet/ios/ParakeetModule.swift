import ExpoModulesCore
import FluidAudio
import Foundation

/// Parakeet TDT v3 on the phone. The model is downloaded once (about 480 MB)
/// into the app's Application Support folder and loaded on the first use.
public class ParakeetModule: Module {
  private let engine = ParakeetEngine()

  public func definition() -> ModuleDefinition {
    Name("Parakeet")

    Events("progress")

    Function("isDownloaded") { () -> Bool in
      ParakeetEngine.isDownloaded()
    }

    AsyncFunction("download") { () async throws -> Void in
      // FluidAudio reports no progress, so the bytes on disk are counted.
      let watcher = Task { [weak self] in
        while !Task.isCancelled {
          self?.sendEvent("progress", ["fraction": ParakeetEngine.downloadedFraction()])
          try? await Task.sleep(nanoseconds: 500_000_000)
        }
      }
      defer { watcher.cancel() }
      try await AsrModels.download(version: .v3)
    }

    AsyncFunction("transcribe") { (uri: String) async throws -> String in
      try await self.engine.transcribe(uri)
    }

    AsyncFunction("remove") { () async throws -> Void in
      await self.engine.unload()
      let folder = AsrModels.defaultCacheDirectory(for: .v3)
      if FileManager.default.fileExists(atPath: folder.path) {
        try FileManager.default.removeItem(at: folder)
      }
    }
  }
}

/// One loaded model, one transcription at a time.
actor ParakeetEngine {
  /// Preprocessor, Encoder, Decoder, JointDecision and the vocabulary.
  private static let expectedBytes: Double = 483_000_000
  private var manager: AsrManager?

  static func isDownloaded() -> Bool {
    AsrModels.modelsExist(at: AsrModels.defaultCacheDirectory(for: .v3), version: .v3)
  }

  /// What is on disk so far: the model folder plus the file iOS is still
  /// downloading into its temporary folder. Never 1 before it is done.
  static func downloadedFraction() -> Double {
    let files = FileManager.default
    var bytes: Double = 0
    let folder = AsrModels.defaultCacheDirectory(for: .v3)
    if let all = files.enumerator(at: folder, includingPropertiesForKeys: [.fileSizeKey]) {
      for case let file as URL in all {
        bytes += Double((try? file.resourceValues(forKeys: [.fileSizeKey]))?.fileSize ?? 0)
      }
    }
    let temporary = files.temporaryDirectory
    if let waiting = try? files.contentsOfDirectory(at: temporary, includingPropertiesForKeys: [.fileSizeKey]) {
      for file in waiting where file.lastPathComponent.hasPrefix("CFNetworkDownload") {
        bytes += Double((try? file.resourceValues(forKeys: [.fileSizeKey]))?.fileSize ?? 0)
      }
    }
    return min(bytes / expectedBytes, 0.99)
  }

  func transcribe(_ uri: String) async throws -> String {
    let url = uri.hasPrefix("file://") ? (URL(string: uri) ?? URL(fileURLWithPath: uri)) : URL(fileURLWithPath: uri)
    let asr = try await loaded()
    let result = try await asr.transcribe(url, source: .system)
    return result.text
  }

  func unload() {
    manager?.cleanup()
    manager = nil
  }

  private func loaded() async throws -> AsrManager {
    if let manager { return manager }
    let models = try await AsrModels.load(from: AsrModels.defaultCacheDirectory(for: .v3), version: .v3)
    let asr = AsrManager(config: .default)
    try await asr.initialize(models: models)
    manager = asr
    return asr
  }
}
