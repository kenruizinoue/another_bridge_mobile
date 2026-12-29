import ExpoModulesCore
import UIKit

public class NeonModule: Module {
  public func definition() -> ModuleDefinition {
    Name("Neon")

    View(NeonView.self) {
      Prop("light") { (view: NeonView, value: String) in view.light = value }
      Prop("frame") { (view: NeonView, value: String) in view.frameStyle = value }
      Prop("tint") { (view: NeonView, value: UIColor?) in view.tint = value }
      Prop("corner") { (view: NeonView, value: Double) in view.corner = value }
      Prop("line") { (view: NeonView, value: Double) in view.line = value }
      Prop("seconds") { (view: NeonView, value: Double) in view.seconds = value }
      Prop("halo") { (view: NeonView, value: Double) in view.halo = value }

      OnViewDidUpdateProps { view in view.rebuild() }
    }
  }
}

/// The neon ring of Anothertask (anothertask_web, src/index.css, NEON MODE):
/// an angular gradient that turns inside a ring, over a faint or lit still
/// ring, with the same light blurred outside a card. The numbers are the
/// site's. Core Animation turns it, so it costs the app's JavaScript nothing.
final class NeonView: ExpoView {
  var light = "none"
  var frameStyle = "none"
  var tint: UIColor?
  var corner = 0.0
  var line = 2.0
  var seconds = 2.6
  var halo = 0.0

  private static let blue = UIColor(red: 127 / 255, green: 150 / 255, blue: 1, alpha: 1)  // --glow-a
  private static let pink = UIColor(red: 232 / 255, green: 121 / 255, blue: 249 / 255, alpha: 1)  // --glow-b
  private static let haloBlur = 12.0

  // Ring: the still gradient and the turning light, cut to the border.
  private let ring = CALayer()
  private let ringMask = CAShapeLayer()
  private let still = CAGradientLayer()
  private let ringLight = CAGradientLayer()
  // Halo: the light cut to a blurred copy of the card, then to its outside.
  private let haloOutside = CALayer()
  private let outsideMask = CAShapeLayer()
  private let haloSoft = CALayer()
  private let softMask = CALayer()
  private let haloLight = CAGradientLayer()
  // Line: the shimmer under a tab, two repeats of it so it never ends.
  private let shimmerClip = CALayer()
  private let shimmer = CAGradientLayer()
  private var builtFor = CGSize.zero

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    isUserInteractionEnabled = false
    clipsToBounds = false
    ringMask.fillRule = .evenOdd
    outsideMask.fillRule = .evenOdd
    for gradient in [ringLight, haloLight] {
      gradient.type = .conic
      gradient.startPoint = CGPoint(x: 0.5, y: 0.5)
      gradient.endPoint = CGPoint(x: 0.5, y: 0)  // 0 degrees at the top, clockwise, as in CSS
    }
    ring.mask = ringMask
    ring.addSublayer(still)
    ring.addSublayer(ringLight)
    haloSoft.mask = softMask
    haloSoft.addSublayer(haloLight)
    haloOutside.mask = outsideMask
    haloOutside.addSublayer(haloSoft)
    layer.addSublayer(haloOutside)
    layer.addSublayer(ring)
    shimmer.startPoint = CGPoint(x: 0, y: 0.5)
    shimmer.endPoint = CGPoint(x: 1, y: 0.5)
    shimmerClip.masksToBounds = true
    shimmerClip.addSublayer(shimmer)
    layer.addSublayer(shimmerClip)
    NotificationCenter.default.addObserver(
      self, selector: #selector(turn), name: UIAccessibility.reduceMotionStatusDidChangeNotification, object: nil)
    NotificationCenter.default.addObserver(
      self, selector: #selector(turn), name: UIApplication.didBecomeActiveNotification, object: nil)
  }

  deinit { NotificationCenter.default.removeObserver(self) }

  override func layoutSubviews() {
    super.layoutSubviews()
    if bounds.size != builtFor { rebuild() }
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window != nil { turn() }
  }

  /// Color stops of each light, as degrees around the circle.
  private var stops: [(Double, UIColor)] {
    let pink = Self.pink, blue = Self.blue
    let none = { (color: UIColor) in color.withAlphaComponent(0) }
    switch light {
    case "card":
      return [
        (0, none(pink)), (70, none(pink)), (170, pink.withAlphaComponent(0.45)), (245, pink), (305, blue),
        (336, .white), (348, UIColor.white.withAlphaComponent(0.4)), (360, none(.white)),
      ]
    case "button":
      return [
        (0, none(pink)), (100, none(pink)), (200, pink.withAlphaComponent(0.45)), (262, pink), (318, blue),
        (342, .white), (360, none(.white)),
      ]
    case "track":
      let color = tint ?? blue
      return [
        (0, none(color)), (140, none(color)), (240, color.withAlphaComponent(0.45)), (315, color), (348, .white),
        (360, none(.white)),
      ]
    case "loader":
      return [
        (0, none(pink)), (80, none(pink)), (190, pink.withAlphaComponent(0.45)), (255, pink), (318, blue),
        (350, .white), (360, none(.white)),
      ]
    default:
      return []
    }
  }

  func rebuild() {
    let size = bounds.size
    guard size.width > 0, size.height > 0 else { return }
    builtFor = size
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    defer { CATransaction.commit() }

    let isLine = light == "line"
    shimmerClip.isHidden = !isLine
    ring.isHidden = isLine
    if isLine {
      let one = [Self.pink, Self.blue, .white, Self.blue].map(\.cgColor)
      shimmerClip.frame = bounds
      shimmer.colors = one + one + [Self.pink.cgColor]
      shimmer.frame = CGRect(x: -size.width * 2, y: 0, width: size.width * 4, height: size.height)
      shimmer.removeAnimation(forKey: "turn")  // its distance follows the width
    }

    let radius = min(corner, min(size.width, size.height) / 2)
    let border = UIBezierPath(roundedRect: bounds, cornerRadius: radius)
    let inside = bounds.insetBy(dx: line, dy: line)
    if inside.width > 0, inside.height > 0 {
      border.append(UIBezierPath(roundedRect: inside, cornerRadius: max(0, radius - line)))
    }
    for part in [ring, ringMask, still] { part.frame = bounds }
    ringMask.path = border.cgPath
    layoutStill()

    // Turning a square that covers the corners is the same as turning the
    // gradient's angle, which is what the site does.
    let list = stops
    let colors = list.map { $0.1.cgColor }
    let places = list.map { NSNumber(value: $0.0 / 360) }
    let room = Self.haloBlur * 3
    let side = hypot(size.width, size.height) + room * 2
    for gradient in [ringLight, haloLight] {
      gradient.bounds = CGRect(x: 0, y: 0, width: side, height: side)
      gradient.colors = colors
      gradient.locations = places
      gradient.isHidden = list.isEmpty
    }
    ringLight.position = CGPoint(x: bounds.midX, y: bounds.midY)

    haloOutside.isHidden = halo <= 0 || list.isEmpty
    if !haloOutside.isHidden {
      let around = bounds.insetBy(dx: -room, dy: -room)
      haloOutside.frame = around
      haloSoft.frame = haloOutside.bounds
      softMask.frame = haloOutside.bounds
      haloLight.position = CGPoint(x: around.width / 2, y: around.height / 2)
      let card = UIBezierPath(roundedRect: bounds.offsetBy(dx: room, dy: room), cornerRadius: radius)
      let outside = UIBezierPath(rect: haloOutside.bounds)
      outside.append(card)
      outsideMask.frame = haloOutside.bounds
      outsideMask.path = outside.cgPath
      softMask.shadowPath = card.cgPath
      softMask.shadowColor = UIColor.black.cgColor
      softMask.shadowOffset = .zero
      softMask.shadowRadius = Self.haloBlur
      softMask.shadowOpacity = 1
      haloOutside.opacity = Float(halo)
    }
    turn()
  }

  private func layoutStill() {
    let pink = Self.pink, blue = Self.blue
    still.isHidden = frameStyle == "none"
    still.startPoint = CGPoint(x: 0.5, y: 0)
    still.endPoint = CGPoint(x: 0.5, y: 1)
    switch (frameStyle, light) {
    case ("lit", _):
      // A picked row: pink to blue, left to right.
      still.startPoint = CGPoint(x: 0, y: 0.5)
      still.endPoint = CGPoint(x: 1, y: 0.5)
      still.colors = [pink.cgColor, blue.cgColor]
    case (_, "track"):
      let color = (tint ?? blue).withAlphaComponent(0.28).cgColor
      still.colors = [color, color]
    case (_, "loader"):
      let color = blue.withAlphaComponent(0.16).cgColor
      still.colors = [color, color]
    case (_, "button"):
      still.colors = [blue.withAlphaComponent(0.35).cgColor, pink.withAlphaComponent(0.28).cgColor]
    default:
      still.colors = [blue.withAlphaComponent(0.38).cgColor, pink.withAlphaComponent(0.30).cgColor]
    }
  }

  /// With Reduce Motion on, the light shows but stands still.
  @objc private func turn() {
    let moving = light != "none" && seconds > 0 && !UIAccessibility.isReduceMotionEnabled
    if light == "line", moving, shimmer.animation(forKey: "turn") == nil {
      let run = CABasicAnimation(keyPath: "transform.translation.x")
      run.fromValue = 0
      run.toValue = bounds.width * 2
      run.duration = seconds
      run.repeatCount = .infinity
      run.isRemovedOnCompletion = false
      shimmer.add(run, forKey: "turn")
    } else if light != "line" || !moving {
      shimmer.removeAnimation(forKey: "turn")
    }
    for gradient in [ringLight, haloLight] {
      guard moving, light != "line" else {
        gradient.removeAnimation(forKey: "turn")
        continue
      }
      if let current = gradient.animation(forKey: "turn"), current.duration == seconds { continue }
      let lap = CABasicAnimation(keyPath: "transform.rotation.z")
      lap.fromValue = 0
      lap.toValue = Double.pi * 2
      lap.duration = seconds
      lap.repeatCount = .infinity
      lap.isRemovedOnCompletion = false
      gradient.add(lap, forKey: "turn")
    }
  }
}
