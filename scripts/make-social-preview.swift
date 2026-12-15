// The repo's 1280x640 social preview (GitHub, Settings, Social preview):
// the full logo, the name, and the one-line description, over kessel's
// nebula. macOS only. Run from anywhere: swift scripts/make-social-preview.swift
// It writes docs/assets/social-preview.png.
import AppKit
import CoreText
let repo = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().path
for f in ["Inter-Bold", "Inter-Regular"] { CTFontManagerRegisterFontsForURL(URL(fileURLWithPath: "\(repo)/mods/kessel/fonts/\(f).ttf") as CFURL, .process, nil) }
let W = 1280, H = 640
let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: W, pixelsHigh: H, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
NSColor(red: 0x10/255, green: 0x0e/255, blue: 0x1c/255, alpha: 1).setFill()
NSRect(x: 0, y: 0, width: W, height: H).fill()
// kessel's nebula scene, faint, behind the words.
if let neb = NSImage(contentsOfFile: "\(repo)/mods/kessel/scenes/nebula.svg") {
  neb.draw(in: NSRect(x: 0, y: -320, width: 1280, height: 1280), from: .zero, operation: .sourceOver, fraction: 0.22)
}
let logo = NSImage(contentsOfFile: "\(repo)/docs/assets/kessel-logo-dark.png")!
let lh: CGFloat = 470, lw = lh * 768 / 894
logo.draw(in: NSRect(x: 110, y: (CGFloat(H) - lh) / 2, width: lw, height: lh))
let x: CGFloat = 110 + lw + 90
func text(_ s: String, _ font: String, _ size: CGFloat, _ color: NSColor, _ y: CGFloat, _ width: CGFloat, _ height: CGFloat) {
  let p = NSMutableParagraphStyle(); p.lineSpacing = size * 0.25
  NSAttributedString(string: s, attributes: [.font: NSFont(name: font, size: size)!, .foregroundColor: color, .paragraphStyle: p])
    .draw(with: NSRect(x: x, y: y, width: width, height: height), options: [.usesLineFragmentOrigin])
}
text("kessel", "Inter-Bold", 112, NSColor(red: 0xec/255, green: 0xe9/255, blue: 0xf7/255, alpha: 1), 345, 700, 140)
text("A Herdr mod and Claude Code hook: a toast when an agent hands off, opening into its commands.", "Inter-Regular", 34,
     NSColor(red: 0xd9/255, green: 0xd4/255, blue: 0xea/255, alpha: 1), 175, CGFloat(W) - x - 90, 150)
NSGraphicsContext.current = nil
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: "\(repo)/docs/assets/social-preview.png"))
