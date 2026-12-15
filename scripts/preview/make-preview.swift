// The Herdr gallery poster, preview.png at the repo's root: 1600x1000, a
// two-line headline and a row of what kessel does, the real overlay (a shot
// that scripts/preview/capture.sh takes of the mod drawing itself) as the hero
// at left, and kessel's four space scenes at right, over the Maw, darkened.
// macOS only. Run scripts/preview/make-preview.sh, which takes the shot and
// draws the scenes as PNGs with Quick Look (it keeps their blur, which AppKit's
// own SVG drawing drops), then runs this:
//   swift scripts/preview/make-preview.swift <shot.png> <folder of scene PNGs>
import AppKit
import CoreText

let repo = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().path
for f in ["Inter-Bold", "Inter-SemiBold", "Inter-Medium", "Inter-Regular"] {
  CTFontManagerRegisterFontsForURL(URL(fileURLWithPath: "\(repo)/mods/kessel/fonts/\(f).ttf") as CFURL, .process, nil)
}
guard CommandLine.arguments.count > 2, let shot = NSBitmapImageRep(data: try! Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1]))) else {
  FileHandle.standardError.write("usage: swift scripts/preview/make-preview.swift <shot.png> <scene PNGs folder>\n".data(using: .utf8)!)
  exit(1)
}
let sceneDir = CommandLine.arguments[2]
/// A scene as Quick Look drew it: <name>.svg.png.
func scene(_ name: String) -> NSImage? { NSImage(contentsOfFile: "\(sceneDir)/\(name).svg.png") }

/// The headline, in two lines. Kept agent-neutral: Herdr runs any agent.
let headline = ["Every handoff, one click", "from the clipboard."]
/// What kessel does, as one row of short facts under the headline.
let facts = ["a toast when an agent hands off", "one click per command", "Copy all stops at each wait", "every handoff kept"]
/// kessel's four scenes, with the names it gives them, and each one's dot.
let scenes: [(file: String, name: String, dot: Int)] = [
  ("nebula", "Nebula", 0xc9c0ff), ("maw", "The Maw", 0xf0a35e), ("hyperspace", "Hyperspace", 0x7fd4ff), ("asteroids", "Asteroid run", 0xd9b48a),
]

func rgb(_ hex: Int, _ a: CGFloat = 1) -> NSColor {
  NSColor(srgbRed: CGFloat((hex >> 16) & 0xff) / 255, green: CGFloat((hex >> 8) & 0xff) / 255, blue: CGFloat(hex & 0xff) / 255, alpha: a)
}
let ink = rgb(0xece9f7), soft = rgb(0xd9d4ea), muted = rgb(0xa7a1bd), accent = rgb(0x8b7bff)

/// The overlay's card in the shot: its edge is kessel's violet, found by scanning in from the sides.
func cardRect(_ r: NSBitmapImageRep) -> NSRect {
  let w = r.pixelsWide, h = r.pixelsHigh
  func edge(_ x: Int, _ y: Int) -> Bool {
    guard let c = r.colorAt(x: x, y: y)?.usingColorSpace(.sRGB) else { return false }
    return c.blueComponent > 0.25 && c.blueComponent > c.greenComponent + 0.08 && c.redComponent > c.greenComponent
  }
  let mid = h / 2
  var left = 0
  while left < w / 2 && !edge(left, mid) { left += 1 }
  let col = left + 240
  var top = 0
  while top < h / 2 && !edge(col, top) { top += 1 }
  var bottom = h - 1
  while bottom > h / 2 && !edge(col, bottom) { bottom -= 1 }
  // The card is the overlay's 720pt at the shot's 2x.
  return NSRect(x: left, y: top, width: 1440, height: bottom - top + 1)
}

let W = 1600, H = 1000
let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: W, pixelsHigh: H, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true,
                           isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
let ctx = NSGraphicsContext.current!.cgContext
// AppKit draws from the bottom left; the layout below reads from the top.
func box(_ x: CGFloat, _ top: CGFloat, _ w: CGFloat, _ h: CGFloat) -> NSRect { NSRect(x: x, y: CGFloat(H) - top - h, width: w, height: h) }

// The backdrop: the Maw, filling the poster, darkened toward the left where the words sit.
rgb(0x0b0a14).setFill()
NSRect(x: 0, y: 0, width: W, height: H).fill()
if let maw = scene("maw") {
  let s = max(CGFloat(W) / maw.size.width, CGFloat(H) / maw.size.height)
  let mw = maw.size.width * s, mh = maw.size.height * s
  maw.draw(in: NSRect(x: (CGFloat(W) - mw) / 2, y: (CGFloat(H) - mh) / 2, width: mw, height: mh), from: .zero, operation: .sourceOver, fraction: 1)
}
NSGradient(colors: [rgb(0x07060e, 0.9), rgb(0x07060e, 0.72)])!.draw(in: NSRect(x: 0, y: 0, width: W, height: H), angle: 0)

func text(_ s: String, _ font: String, _ size: CGFloat, _ color: NSColor, _ x: CGFloat, _ top: CGFloat, _ kern: CGFloat = 0) -> CGFloat {
  let a = NSAttributedString(string: s, attributes: [.font: NSFont(name: font, size: size)!, .foregroundColor: color, .kern: kern])
  let sz = a.size()
  a.draw(at: NSPoint(x: x, y: CGFloat(H) - top - sz.height))
  return sz.width
}

// The headline and the row of facts.
let left: CGFloat = 72
_ = text(headline[0], "Inter-Bold", 62, ink, left, 56, -1.2)
_ = text(headline[1], "Inter-Bold", 62, ink, left, 130, -1.2)
var fx = left
for (i, f) in facts.enumerated() {
  if i > 0 { fx += 26 }
  accent.setFill()
  NSBezierPath(ovalIn: box(fx, 230, 10, 10)).fill()
  fx += 20
  fx += text(f, "Inter-Medium", 22, soft, fx, 220)
}

// The hero: the overlay as kessel drew it, with its rounded corners and a soft shadow.
let card = cardRect(shot)
let heroTop: CGFloat = 292, heroH: CGFloat = 652
let heroW = heroH * card.width / card.height
let hero = box(left, heroTop, heroW, heroH)
let radius: CGFloat = 26 * heroW / 720
NSGraphicsContext.saveGraphicsState()
let shadow = NSShadow(); shadow.shadowColor = NSColor.black.withAlphaComponent(0.6); shadow.shadowBlurRadius = 40; shadow.shadowOffset = NSSize(width: 0, height: -12)
shadow.set()
rgb(0x100e1c).setFill()
NSBezierPath(roundedRect: hero, xRadius: radius, yRadius: radius).fill()
NSGraphicsContext.restoreGraphicsState()
NSGraphicsContext.saveGraphicsState()
NSBezierPath(roundedRect: hero, xRadius: radius, yRadius: radius).addClip()
if let cg = shot.cgImage?.cropping(to: CGRect(x: card.minX, y: card.minY, width: card.width, height: card.height)) {
  ctx.interpolationQuality = .high
  ctx.draw(cg, in: hero)
}
NSGraphicsContext.restoreGraphicsState()

// The scenes, two by two, each labeled with its dot and name.
let gx = left + heroW + 56, gw = CGFloat(W) - gx - left, gap: CGFloat = 24
let tw = (gw - gap) / 2, label: CGFloat = 40, th = (heroH - gap) / 2 - label
for (i, sc) in scenes.enumerated() {
  let x = gx + CGFloat(i % 2) * (tw + gap), top = heroTop + CGFloat(i / 2) * (th + label + gap)
  let r = box(x, top, tw, th)
  NSGraphicsContext.saveGraphicsState()
  let clip = NSBezierPath(roundedRect: r, xRadius: 16, yRadius: 16)
  clip.addClip()
  if let img = scene(sc.file) {
    let s = max(tw / img.size.width, th / img.size.height)
    let iw = img.size.width * s, ih = img.size.height * s
    img.draw(in: NSRect(x: r.midX - iw / 2, y: r.midY - ih / 2, width: iw, height: ih), from: .zero, operation: .sourceOver, fraction: 1)
  }
  NSGraphicsContext.restoreGraphicsState()
  rgb(0xffffff, 0.14).setStroke()
  let edge = NSBezierPath(roundedRect: r.insetBy(dx: 0.5, dy: 0.5), xRadius: 16, yRadius: 16); edge.lineWidth = 1; edge.stroke()
  rgb(sc.dot).setFill()
  NSBezierPath(ovalIn: box(x + 4, top + th + 16, 10, 10)).fill()
  _ = text(sc.name, "Inter-SemiBold", 20, ink, x + 22, top + th + 9)
}

// kessel's name, small, at the top right.
let nameW = NSAttributedString(string: "kessel", attributes: [.font: NSFont(name: "Inter-Bold", size: 28)!]).size().width
_ = text("kessel", "Inter-Bold", 28, muted, CGFloat(W) - left - nameW, 66)

NSGraphicsContext.current = nil
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: "\(repo)/preview.png"))
print("\(repo)/preview.png")
