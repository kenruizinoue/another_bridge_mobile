import Foundation

/// What is already written of a recording that still goes on (1.38.0). In a
/// long turn the words up to a pause are kept, so each look only writes what
/// came after it. Before, 100 seconds of talk took 1.7 s at every pause.
struct OpenTurn: Equatable {
  static let rate = 16_000
  /// The model refuses less than a second.
  static let least = rate + rate / 5
  /// Long enough to have its context, short enough to be quick.
  static let keepAfter = 12 * rate
  /// Without a full stop in all this time, a pause is enough.
  static let keepAnyway = 25 * rate

  var uri: String
  var text = ""
  var from = 0

  /// The sound that isn't written yet, long enough for the model, or nil
  /// when nobody spoke in it.
  func open(_ samples: [Float]) -> [Float]? {
    guard from < samples.count else { return nil }
    var part = Array(samples[from...])
    if from > 0, Self.loudness(part[...]) < 0.003 { return nil }
    if part.count < Self.least { part += [Float](repeating: 0, count: Self.least - part.count) }
    return part
  }

  func joined(_ words: String) -> String {
    [text, words.trimmingCharacters(in: .whitespacesAndNewlines)].filter { !$0.isEmpty }.joined(separator: " ")
  }

  /// The turn after `words` were written for `samples`. They are kept only at
  /// a real pause, so no word is cut in two.
  func next(_ samples: [Float], _ words: String) -> OpenTurn {
    let part = samples[min(from, samples.count)...]
    let ended = words.trimmingCharacters(in: .whitespacesAndNewlines).last.map { ".!?".contains($0) } ?? false
    guard part.count >= (ended ? Self.keepAfter : Self.keepAnyway) else { return self }
    let tail = part.suffix(Self.rate / 4)
    guard Self.loudness(tail) < 0.15 * Self.loudness(part) else { return self }
    return OpenTurn(uri: uri, text: joined(words), from: samples.count - Self.rate / 10)
  }

  private static func loudness(_ part: ArraySlice<Float>) -> Float {
    part.isEmpty ? 0 : (part.reduce(0) { $0 + $1 * $1 } / Float(part.count)).squareRoot()
  }
}
