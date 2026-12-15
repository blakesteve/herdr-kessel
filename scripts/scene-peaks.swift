// The brightest 12x12 px patch of each scene, by mean color: the worst
// background a line of text can sit on (a single star pixel is smaller than
// a letter). test/scenes.test.mjs checks contrast against these. macOS only:
//
//   qlmanage -t -s 960 -o /tmp/scenes mods/kessel/scenes/*.svg
//   swift scripts/scene-peaks.swift /tmp/scenes/*.png
//
// Rerun it after changing a scene, and paste the colors into the test.
import AppKit
let K = 12
for path in CommandLine.arguments.dropFirst() {
  let rep = NSBitmapImageRep(data: NSImage(contentsOfFile: path)!.tiffRepresentation!)!
  let w = rep.pixelsWide, h = rep.pixelsHigh
  var px = [[Double]](repeating: [0, 0, 0], count: w * h)
  for y in 0..<h { for x in 0..<w { let c = rep.colorAt(x: x, y: y)!.usingColorSpace(.sRGB)!; px[y * w + x] = [c.redComponent * 255, c.greenComponent * 255, c.blueComponent * 255] } }
  var best = -1.0; var bc = [0.0, 0, 0]
  for y in stride(from: 0, to: h - K, by: 3) { for x in stride(from: 0, to: w - K, by: 3) {
    var s = [0.0, 0, 0]
    for dy in 0..<K { for dx in 0..<K { let p = px[(y + dy) * w + x + dx]; s[0] += p[0]; s[1] += p[1]; s[2] += p[2] } }
    let m = s.map { $0 / Double(K * K) }
    let l = 0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]
    if l > best { best = l; bc = m }
  } }
  print((path as NSString).lastPathComponent, String(format: "#%02x%02x%02x", Int(bc[0]), Int(bc[1]), Int(bc[2])))
}
