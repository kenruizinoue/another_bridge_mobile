import AVFoundation
import ExpoModulesCore
import UIKit

/// Talk mode's one mic. iOS lets an app go on listening behind Waze or Maps
/// but not start to, and talk mode began a new mic every turn. So one opens
/// when the talk starts, serves every turn in front and behind (TurnMic), and
/// closes when the talk ends.
public class MicModule: Module {
  private let keeper = MicKeeper()

  public func definition() -> ModuleDefinition {
    Name("Mic")

    Events("change", "start", "audiostart", "volumechange", "result", "error", "end")

    OnCreate {
      self.keeper.mic.send = { [weak self] name, body in self?.sendEvent(name, body) }
      self.keeper.onChange = { [weak self] what, detail in
        let session = AVAudioSession.sharedInstance()
        self?.sendEvent("change", [
          "what": what,
          "detail": detail,
          "otherAudio": session.isOtherAudioPlaying,
          "route": session.currentRoute.outputs.map(\.portType.rawValue).joined(separator: ","),
          "echoCancelling": self?.keeper.mic.cancelsEcho ?? false,
          "why": self?.keeper.mic.why ?? "",
        ])
      }
    }

    AsyncFunction("arm") { (on: Bool) in
      self.keeper.arm(on)
    }.runOnQueue(.main)

    Function("held") { () -> Bool in
      self.keeper.held
    }

    Function("clean") { () -> Bool in
      self.keeper.clean
    }

    Function("start") { (language: String, record: Bool) in
      DispatchQueue.main.async { self.keeper.mic.start(language: language, record: record) }
    }

    Function("stop") {
      DispatchQueue.main.async { self.keeper.mic.stop() }
    }

    Function("abort") {
      DispatchQueue.main.async { self.keeper.mic.abort() }
    }

    OnDestroy {
      let keeper = self.keeper
      DispatchQueue.main.async { keeper.arm(false) }
    }
  }
}

/// Used on the main thread; `held` and `clean` may be read from any.
final class MicKeeper {
  var onChange: ((String, String) -> Void)?
  let mic = TurnMic()
  private var observers: [NSObjectProtocol] = []
  private let lock = NSLock()
  private var isHeld = false
  private var isClean = false

  init() {
    mic.onMoved = { [weak self] back in
      self?.setHeld(back)
      self?.onChange?(back ? "held" : "lost", "the sound moved")
    }
  }

  var held: Bool {
    lock.lock()
    defer { lock.unlock() }
    return isHeld
  }

  /// The mic takes the phone's own voice out.
  var clean: Bool {
    lock.lock()
    defer { lock.unlock() }
    return isClean
  }

  private func setHeld(_ value: Bool) {
    let cancels = value && mic.cancelsEcho
    lock.lock()
    isHeld = value
    isClean = cancels
    lock.unlock()
  }

  func arm(_ on: Bool) {
    guard on else {
      observers.forEach(NotificationCenter.default.removeObserver)
      observers = []
      let was = held
      setHeld(false)
      mic.abort()
      mic.close()
      if was { onChange?("released", "") }
      return
    }
    if observers.isEmpty {
      let center = NotificationCenter.default
      // It closed meanwhile: these are the moments iOS allows a new start.
      watch(center, UIApplication.willResignActiveNotification) { [weak self] _ in self?.hold("left") }
      watch(center, UIApplication.didBecomeActiveNotification) { [weak self] _ in self?.hold("back") }
      watch(center, AVAudioSession.interruptionNotification) { [weak self] note in self?.interrupted(note) }
    }
    hold("talk")
  }

  private func watch(
    _ center: NotificationCenter, _ name: Notification.Name, _ then: @escaping (Notification) -> Void
  ) {
    observers.append(center.addObserver(forName: name, object: nil, queue: .main, using: then))
  }

  private func hold(_ why: String) {
    if mic.isOpen { return }
    guard AVAudioApplication.shared.recordPermission == .granted else { return }
    do {
      try AVAudioSession.sharedInstance().setActive(true)
      try mic.open()
      setHeld(true)
      onChange?("held", why)
    } catch {
      mic.close()
      setHeld(false)
      onChange?("refused", "\(why): \(error.localizedDescription)")
    }
  }

  /// A phone call took the audio. After it iOS lets this app go on.
  private func interrupted(_ note: Notification) {
    guard let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
      let type = AVAudioSession.InterruptionType(rawValue: raw)
    else { return }
    if type == .began {
      setHeld(false)
      mic.abort()
      mic.close()
      onChange?("interrupted", "")
    } else {
      hold("after a call")
    }
  }
}
