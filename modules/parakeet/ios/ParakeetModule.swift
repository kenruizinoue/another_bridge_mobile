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

    // Loading takes seconds the first time; talk mode does it while Ken talks.
    AsyncFunction("warm") { () async throws -> Void in
      try await self.engine.warm()
    }

    AsyncFunction("transcribe") { (uri: String) async throws -> String in
      try await self.engine.transcribe(uri)
    }

    // The same for a recording that still goes on: its words so far.
    AsyncFunction("transcribeOpen") { (uri: String) async throws -> String in
      try await self.engine.transcribeOpen(uri)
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
  private var loading: Task<AsrManager, Error>?
  private var turn = OpenTurn(uri: "")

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

  private static func url(_ uri: String) -> URL {
    uri.hasPrefix("file://") ? (URL(string: uri) ?? URL(fileURLWithPath: uri)) : URL(fileURLWithPath: uri)
  }

  func transcribeOpen(_ uri: String) async throws -> String {
    guard let samples = OpenWav.samples(try Data(contentsOf: Self.url(uri))) else { return "" }
    let asr = try await loaded()
    if turn.uri != uri || turn.from > samples.count { turn = OpenTurn(uri: uri) }
    let mine = turn
    guard let part = mine.open(samples) else { return mine.text }
    let words = try await asr.transcribe(part, source: .system).text
    // Another look may have moved on meanwhile.
    if turn == mine { turn = mine.next(samples, words) }
    return mine.joined(words)
  }

  func transcribe(_ uri: String) async throws -> String {
    let url = Self.url(uri)
    let asr = try await loaded()
    let result = try await asr.transcribe(url, source: .system)
    return result.text
  }

  func warm() async throws {
    _ = try await loaded()
  }

  func unload() {
    loading?.cancel()
    loading = nil
    manager?.cleanup()
    manager = nil
  }

  private func loaded() async throws -> AsrManager {
    if let manager { return manager }
    // A turn can end while the model still loads: wait for that same load.
    let task = loading ?? Task {
      let models = try await AsrModels.load(from: AsrModels.defaultCacheDirectory(for: .v3), version: .v3)
      let asr = AsrManager(config: .default)
      try await asr.initialize(models: models)
      return asr
    }
    loading = task
    defer { loading = nil }
    let asr = try await task.value
    manager = asr
    return asr
  }
}
