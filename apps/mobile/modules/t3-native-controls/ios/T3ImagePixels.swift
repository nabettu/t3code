import UIKit

enum T3ImagePixels {
  /// RGBA bytes, not premultiplied, of the image scaled to `size` by `size` pixels.
  static func rgba(of image: UIImage, size: Int) throws -> Data {
    var bytes = [UInt8](repeating: 0, count: size * size * 4)
    let drawn = bytes.withUnsafeMutableBytes { buffer -> Bool in
      guard
        let context = CGContext(
          data: buffer.baseAddress, width: size, height: size, bitsPerComponent: 8,
          bytesPerRow: size * 4, space: CGColorSpaceCreateDeviceRGB(),
          bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        )
      else { return false }
      UIGraphicsPushContext(context)
      image.draw(in: CGRect(x: 0, y: 0, width: size, height: size))
      UIGraphicsPopContext()
      return true
    }
    guard drawn else { throw CocoaError(.coderInvalidValue) }
    for pixel in stride(from: 0, to: bytes.count, by: 4) {
      let alpha = Int(bytes[pixel + 3])
      guard alpha > 0, alpha < 255 else { continue }
      for channel in pixel..<(pixel + 3) {
        bytes[channel] = UInt8(min(255, Int(bytes[channel]) * 255 / alpha))
      }
    }
    return Data(bytes)
  }
}
