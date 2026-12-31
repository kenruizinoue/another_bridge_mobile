import Foundation

/// The sound so far in a WAV that is still being recorded: 16-bit, one
/// channel. Its header gives no length until the recording ends, so
/// everything after the start of the data counts.
enum OpenWav {
  static func samples(_ file: Data) -> [Float]? {
    let bytes = [UInt8](file)
    func number(_ at: Int, _ size: Int) -> Int {
      (0..<size).reduce(0) { $0 | Int(bytes[at + $1]) << (8 * $1) }
    }
    func name(_ at: Int) -> String { String(decoding: bytes[at..<at + 4], as: UTF8.self) }
    guard bytes.count > 12, name(0) == "RIFF", name(8) == "WAVE" else { return nil }
    var at = 12
    var isRight = false
    while at + 8 <= bytes.count {
      let size = number(at + 4, 4)
      let body = at + 8
      if name(at) == "fmt ", body + 16 <= bytes.count {
        isRight = number(body + 2, 2) == 1 && number(body + 4, 4) == 16000 && number(body + 14, 2) == 16
      }
      if name(at) == "data" {
        guard isRight else { return nil }
        let count = (bytes.count - body) / 2
        return bytes.withUnsafeBytes { raw in
          (0..<count).map { Float(Int16(littleEndian: raw.loadUnaligned(fromByteOffset: body + 2 * $0, as: Int16.self))) / 32768 }
        }
      }
      at = body + size + size % 2
    }
    return nil
  }
}
