import AVFoundation
import Speech

/// One microphone for every turn. Behind another app iOS keeps an open one
/// going and refuses each new one (error 560557684, December 31,
/// 2026), so a turn only starts and ends the writing, never the sound.
/// Its events are the ones of expo-speech-recognition, so the app can use
/// either. On the main thread, except `heard`.
final class TurnMic {
  var send: ((String, [String: Any?]) -> Void)?
  /// The sound moved (car Bluetooth): did the mic come back?
  var onMoved: ((Bool) -> Void)?
  private(set) var cancelsEcho = false
  private var moves: [Date] = []
  /// Why echo cancelling is off though it should be on.
  private(set) var why = ""

  private var engine: AVAudioEngine?
  private var watcher: NSObjectProtocol?
  private var recognizer: SFSpeechRecognizer?
  private var task: SFSpeechRecognitionTask?
  private var count = 0
  private let lock = NSLock()
  private var turn: Turn?

  var inTurn: Bool { current() != nil }
  var isOpen: Bool { engine?.isRunning == true }

  private func current() -> Turn? {
    lock.lock()
    defer { lock.unlock() }
    return turn
  }

  private func set(_ next: Turn?) {
    lock.lock()
    turn = next
    lock.unlock()
  }

  // MARK: the sound

  /// The phone's own voice comes out next to the mic here.
  private static var isLoud: Bool {
    let loud: [AVAudioSession.Port] = [.builtInSpeaker, .builtInReceiver, .carAudio]
    return AVAudioSession.sharedInstance().currentRoute.outputs.contains { loud.contains($0.portType) }
  }

  /// With echo cancelling when the phone's own voice comes out of a speaker
  /// next to the mic: it covered Ken's words, and he couldn't cut in. Not
  /// with headphones or Bluetooth, where it would spoil the music.
  func open(cancelling: Bool = true) throws {
    close()
    let next = AVAudioEngine()
    var echo = false
    if cancelling, Self.isLoud {
      do {
        try next.inputNode.setVoiceProcessingEnabled(true)
        // It lowers every other sound, the phone's own voice too.
        next.inputNode.voiceProcessingOtherAudioDuckingConfiguration =
          AVAudioVoiceProcessingOtherAudioDuckingConfiguration(enableAdvancedDucking: false, duckingLevel: .min)
        _ = next.mainMixerNode // it needs an output too
        echo = true
      } catch {
        why = "not enabled: \(error.localizedDescription)"
        return try open(cancelling: false)
      }
    }
    do {
      try run(next)
    } catch {
      next.stop()
      guard echo else { throw error }
      why = "not started: \(error.localizedDescription)"
      return try open(cancelling: false)
    }
    engine = next
    cancelsEcho = echo
    watcher = NotificationCenter.default.addObserver(
      forName: .AVAudioEngineConfigurationChange, object: next, queue: .main
    ) { [weak self] _ in self?.moved() }
  }

  private func run(_ engine: AVAudioEngine) throws {
    engine.inputNode.removeTap(onBus: 0)
    let format = engine.inputNode.outputFormat(forBus: 0)
    guard format.sampleRate > 0, format.channelCount > 0 else {
      throw NSError(domain: "Mic", code: 1, userInfo: [NSLocalizedDescriptionKey: "the input is busy"])
    }
    engine.inputNode.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak self] buffer, _ in
      self?.heard(buffer)
    }
    engine.prepare()
    do {
      try engine.start()
    } catch {
      engine.inputNode.removeTap(onBus: 0)
      throw error
    }
  }

  /// The sound goes another way now (car Bluetooth), or echo cancelling just
  /// went on: both stop the engine. The same one starts again. A new one each
  /// time moved the sound again, until echo cancelling was given up 0.6 s
  /// into the talk (1.40.0).
  private func moved() {
    guard let engine, !engine.isRunning else { return }
    let now = Date()
    moves = moves.filter { now.timeIntervalSince($0) < 5 } + [now]
    let tooMany = moves.count > 8
    if tooMany { why = "moved too often" }
    do {
      if tooMany || cancelsEcho != Self.isLoud {
        try open(cancelling: !tooMany)
      } else {
        do {
          try run(engine)
        } catch {
          why = "not started again: \(error.localizedDescription)"
          try open(cancelling: false)
        }
      }
      onMoved?(true)
    } catch {
      close()
      fail("interrupted")
      onMoved?(false)
    }
  }

  func close() {
    if let watcher { NotificationCenter.default.removeObserver(watcher) }
    watcher = nil
    engine?.inputNode.removeTap(onBus: 0)
    engine?.stop()
    engine = nil
    cancelsEcho = false
  }

  /// On the sound's own thread.
  private func heard(_ sound: AVAudioPCMBuffer) {
    guard let turn = current(), let buffer = Self.first(sound) else { return }
    turn.request.append(buffer)
    turn.file?.write(buffer)
    if let level = turn.level(buffer) {
      DispatchQueue.main.async { [weak self] in
        if self?.current() === turn { self?.send?("volumechange", ["value": level]) }
      }
    }
  }

  /// Echo cancelling gives several channels, the clean one first.
  private static func first(_ sound: AVAudioPCMBuffer) -> AVAudioPCMBuffer? {
    guard sound.format.channelCount > 1 else { return sound }
    guard let from = sound.floatChannelData?[0],
      let format = AVAudioFormat(standardFormatWithSampleRate: sound.format.sampleRate, channels: 1),
      let one = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: sound.frameLength),
      let to = one.floatChannelData?[0]
    else { return nil }
    one.frameLength = sound.frameLength
    for i in 0..<Int(sound.frameLength) { to[i] = from[i * sound.stride] }
    return one
  }

  // MARK: a turn

  func start(language: String, record: Bool) {
    if inTurn { finish() }
    guard engine != nil else { return refuse("audio-capture") }
    if recognizer?.locale.identifier != Locale(identifier: language).identifier {
      recognizer = SFSpeechRecognizer(locale: Locale(identifier: language))
    }
    guard let recognizer, recognizer.isAvailable, recognizer.supportsOnDeviceRecognition else {
      return refuse("service-not-allowed")
    }
    let request = SFSpeechAudioBufferRecognitionRequest()
    request.shouldReportPartialResults = true
    request.requiresOnDeviceRecognition = true
    request.taskHint = .dictation
    request.addsPunctuation = true
    // Two names in turn: a new one tells Parakeet that a new turn began.
    count += 1
    let mine = Turn(request: request, file: record ? TurnFile(name: "talk-turn-\(count % 2).wav") : nil)
    set(mine)
    task = recognizer.recognitionTask(with: request) { [weak self] result, error in
      DispatchQueue.main.async { self?.wrote(mine, result, error) }
    }
    send?("start", [:])
    send?("audiostart", ["uri": mine.file?.url.absoluteString])
  }

  /// His turn is over: the last words still come, then the end.
  func stop() {
    guard let turn = current() else { return }
    turn.request.endAudio()
    task?.finish()
  }

  func abort() {
    guard inTurn else { return }
    fail("aborted")
  }

  private func refuse(_ error: String) {
    send?("error", ["error": error])
  }

  private func fail(_ error: String) {
    guard inTurn else { return }
    send?("error", ["error": error])
    finish()
  }

  private func finish() {
    guard let turn = current() else { return }
    set(nil)
    task?.cancel()
    task = nil
    turn.file?.close()
    send?("end", [:])
  }

  private func wrote(_ mine: Turn, _ result: SFSpeechRecognitionResult?, _ error: Error?) {
    guard current() === mine else { return }
    if let result {
      let text = result.bestTranscription.formattedString
      // Since iOS 18 a pause ends a part, and only this says so.
      let ended = result.isFinal || (result.speechRecognitionMetadata?.speechDuration ?? 0) > 0
      if !text.isEmpty { send?("result", ["isFinal": ended, "results": [["transcript": text]]]) }
      if result.isFinal { return finish() }
    }
    if let error {
      let code = (error as NSError).code
      fail(code == 1110 ? "no-speech" : "recognizer \(code)")
    }
  }
}

private final class Turn {
  let request: SFSpeechAudioBufferRecognitionRequest
  let file: TurnFile?
  private var top: Float = 0
  private var frames = 0

  init(request: SFSpeechAudioBufferRecognitionRequest, file: TurnFile?) {
    self.request = request
    self.file = file
  }

  /// The loudest moment of each tenth of a second, as the library gives it:
  /// -2 to 10 for -60 to 0 dB.
  func level(_ buffer: AVAudioPCMBuffer) -> Float? {
    guard let samples = buffer.floatChannelData?[0] else { return nil }
    for i in stride(from: 0, to: Int(buffer.frameLength) * buffer.stride, by: buffer.stride) {
      top = max(top, samples[i])
    }
    frames += Int(buffer.frameLength)
    guard Double(frames) >= buffer.format.sampleRate / 10 else { return nil }
    let db = min(max(20 * log10(max(top, 1e-7)), -60), 0)
    top = 0
    frames = 0
    return (db + 60) / 60 * 12 - 2
  }
}

/// The turn's recording, 16 kHz, 16 bit, one channel: what Parakeet reads.
final class TurnFile {
  let url: URL
  private var file: ExtAudioFileRef?
  private var from: AVAudioFormat?
  private let lock = NSLock()

  init?(name: String) {
    url = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent(name)
    guard let format = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16_000, channels: 1, interleaved: true),
      ExtAudioFileCreateWithURL(
        url as CFURL, kAudioFileWAVEType, format.streamDescription, nil,
        AudioFileFlags.eraseFile.rawValue, &file) == noErr
    else { return nil }
  }

  func write(_ buffer: AVAudioPCMBuffer) {
    lock.lock()
    defer { lock.unlock() }
    guard let file else { return }
    if from != buffer.format {
      var client = buffer.format.streamDescription.pointee
      guard ExtAudioFileSetProperty(
        file, kExtAudioFileProperty_ClientDataFormat,
        UInt32(MemoryLayout<AudioStreamBasicDescription>.size), &client) == noErr
      else { return }
      from = buffer.format
    }
    ExtAudioFileWrite(file, buffer.frameLength, buffer.audioBufferList)
  }

  func close() {
    lock.lock()
    defer { lock.unlock() }
    if let file { ExtAudioFileDispose(file) }
    file = nil
  }

  deinit { close() }
}
