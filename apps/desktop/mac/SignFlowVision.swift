// One user-selected crop of one checked window. Even for a display the
// caller submits each visible window separately with its own occlusion mask.
import CoreGraphics
import CoreText
import Foundation
import Vision

private struct VisionMask: Decodable {
    let x, y, width, height: CGFloat
    var rect: CGRect { CGRect(x: x, y: y, width: width, height: height) }
}

private struct Crop {
    let area: CGRect
    let window: CGWindowID
    let blocked: [CGRect]

    private static func valid(_ r: CGRect) -> Bool {
        r.size.width > 0 && r.size.height > 0 &&
        [r.minX, r.minY, r.maxX, r.maxY].allSatisfy { $0.isFinite && abs($0) < 1_000_000 }
    }

    init(_ args: [String]) throws {
        guard args.count == 3, let id = CGWindowID(args[1]), id != kCGNullWindowID,
              args[2].utf8.count <= 131072 else { throw Refusal.unsafe }
        let parts = args[0].components(separatedBy: ",")
        let values = parts.compactMap { Double($0) }
        guard parts.count == 4, values.count == 4 else { throw Refusal.unsafe }
        let r = CGRect(x: values[0], y: values[1], width: values[2], height: values[3])
        guard Self.valid(r), r.width * r.height <= 24_000_000,
              r.width <= 16384, r.height <= 16384 else { throw Refusal.unsafe }
        // Round inwards, never extending a user's crop by a fractional point.
        area = CGRect(x: ceil(r.minX), y: ceil(r.minY),
                      width: floor(r.maxX) - ceil(r.minX), height: floor(r.maxY) - ceil(r.minY))
        guard area.size.width >= 2, area.size.height >= 2 else { throw Refusal.unsafe }
        let masks = try JSONDecoder().decode([VisionMask].self, from: Data(args[2].utf8))
        guard masks.count <= 1024, masks.allSatisfy({ Self.valid($0.rect) }) else { throw Refusal.unsafe }
        blocked = masks.map { $0.rect.insetBy(dx: -1, dy: -1) }
        window = id
    }

    private func ownerAndBounds() throws -> (Int, CGRect) {
        guard let rows = CGWindowListCopyWindowInfo(.optionIncludingWindow, window) as? [[String: Any]],
              rows.count == 1, let row = rows.first,
              row[kCGWindowNumber as String] as? CGWindowID == window,
              row[kCGWindowIsOnscreen as String] as? Bool == true,
              let owner = row[kCGWindowOwnerPID as String] as? Int, owner > 0,
              let sharing = row[kCGWindowSharingState as String] as? Int, sharing != 0,
              let bounds = row[kCGWindowBounds as String] as? [String: CGFloat],
              let x = bounds["X"], let y = bounds["Y"],
              let w = bounds["Width"], let h = bounds["Height"] else { throw Refusal.unsafe }
        let frame = CGRect(x: x, y: y, width: w, height: h)
        guard Self.valid(frame), frame.contains(area) else { throw Refusal.unsafe }
        return (owner, frame)
    }

    // Bitmap contexts and Vision use a lower-left origin. AX and Electron
    // coordinates are global points measured from the upper left.
    func bitmapRect(_ r: CGRect, pixels: CGSize) -> CGRect {
        let sx = pixels.width / area.width, sy = pixels.height / area.height
        return CGRect(x: (r.minX - area.minX) * sx, y: (area.maxY - r.maxY) * sy,
                      width: r.width * sx, height: r.height * sy).integral
    }

    func screenRect(_ box: CGRect) -> CGRect? {
        let r = CGRect(x: area.minX + box.minX * area.width,
                       y: area.minY + (1 - box.maxY) * area.height,
                       width: box.width * area.width, height: box.height * area.height)
        guard Self.valid(r), area.contains(r), !blocked.contains(where: { $0.intersects(r) }) else { return nil }
        return r
    }

    func capture() throws -> CGImage {
        guard CGPreflightScreenCaptureAccess() else { throw Refusal.unsafe }
        let before = try ownerAndBounds()
        guard let image = CGWindowListCreateImage(area, .optionIncludingWindow, window,
                                                   [.boundsIgnoreFraming, .bestResolution]),
              image.width * image.height <= 64_000_000, try ownerAndBounds() == before
        else { throw Refusal.unsafe }
        return try masked(image)
    }

    func masked(_ image: CGImage) throws -> CGImage {
        guard let context = CGContext(data: nil, width: image.width, height: image.height,
                                      bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
                                      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
        else { throw Refusal.unsafe }
        let pixels = CGSize(width: image.width, height: image.height)
        let bounds = CGRect(origin: .zero, size: pixels)
        context.setShouldAntialias(false)
        context.setFillColor(gray: 0, alpha: 1)
        context.fill(bounds)
        context.draw(image, in: bounds)
        for mask in blocked where mask.intersects(area) {
            context.fill(bitmapRect(mask.intersection(area), pixels: pixels))
        }
        guard let masked = context.makeImage() else { throw Refusal.unsafe }
        return masked
    }
}

private struct OCRLine: Encodable {
    let text: String
    let x, y, width, height: CGFloat
}

private struct OCRResult: Encodable {
    let text: String
    let lines: [OCRLine]
}

private func recognize(_ image: CGImage, in crop: Crop, cpuOnly: Bool = false) throws -> OCRResult {
    let request = VNRecognizeTextRequest()
    if cpuOnly { request.usesCPUOnly = true }
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = false
    request.minimumTextHeight = 0.002
    let handler = VNImageRequestHandler(cgImage: image, options: [:])
    try handler.perform([request])
    var lines = [OCRLine]()
    for item in request.results ?? [] {
        guard let r = crop.screenRect(item.boundingBox), let candidate = item.topCandidates(1).first,
              candidate.confidence >= 0.5, FieldPolicy.source(candidate.string) else { continue }
        lines.append(OCRLine(text: candidate.string, x: r.minX, y: r.minY, width: r.width, height: r.height))
        guard lines.count <= 160 else { throw Refusal.unsafe }
    }
    lines.sort { $0.y == $1.y ? $0.x < $1.x : $0.y < $1.y }
    let text = lines.map { $0.text }.joined(separator: "\n")
    guard !text.isEmpty, text.utf16.count <= 16384 else { throw Refusal.unsafe }
    return OCRResult(text: text, lines: lines)
}

// A 2x in-memory bitmap exercises Vision without a display, camera or TCC
// prompt. Recognize the masked pixels with an empty exclusion list so that
// filtering the OCR results cannot conceal a misplaced or missing pixel mask.
private func testRecognition() throws {
    guard let canvas = CGContext(data: nil, width: 960, height: 400, bitsPerComponent: 8,
                                 bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
                                 bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
    else { throw Refusal.unsafe }
    canvas.setFillColor(gray: 1, alpha: 1)
    canvas.fill(CGRect(x: 0, y: 0, width: 960, height: 400))
    let attributes: [NSAttributedString.Key: Any] = [
        NSAttributedString.Key(kCTFontAttributeName as String): CTFontCreateWithName("Helvetica" as CFString, 80, nil),
        NSAttributedString.Key(kCTForegroundColorAttributeName as String): CGColor(gray: 0, alpha: 1)
    ]
    for (text, y) in [("Summer garden", 270), ("Winter forest", 70)] {
        let line = NSAttributedString(string: text, attributes: attributes)
        canvas.textPosition = CGPoint(x: 80, y: y)
        CTLineDraw(CTLineCreateWithAttributedString(line as CFAttributedString), canvas)
    }
    guard let image = canvas.makeImage() else { throw Refusal.unsafe }
    let rect = "-100,10,480,200"
    let full = try Crop([rect, "5", "[]"])
    let clipped = try Crop([rect, "5", #"[{"x":-100,"y":110,"width":480,"height":100}]"#])
    let both = try recognize(full.masked(image), in: full, cpuOnly: true)
    guard both.text.lowercased().contains("summer"), both.text.lowercased().contains("winter")
    else { throw Refusal.unsafe }
    let top = try recognize(clipped.masked(image), in: full, cpuOnly: true)
    guard top.text.lowercased().contains("summer"), !top.text.lowercased().contains("winter"),
          top.lines.allSatisfy({ $0.y + $0.height < 110 }) else { throw Refusal.unsafe }
    print("PASS Vision read two rendered lines and excluded the masked line before recognition")
}

private func selfTest() throws {
    let mask = #"[{"x":-160,"y":40,"width":20,"height":10}]"#
    let crop = try Crop(["-200.1,19.8,200.2,100.3", "5", mask])
    precondition(crop.area == CGRect(x: -200, y: 20, width: 200, height: 100))
    let privacy = CGRect(x: -160, y: 40, width: 20, height: 10)
    precondition(crop.bitmapRect(privacy, pixels: CGSize(width: 400, height: 200)) ==
                 CGRect(x: 80, y: 140, width: 40, height: 20))
    precondition(crop.screenRect(CGRect(x: 0.2, y: 0.7, width: 0.1, height: 0.1)) == nil)
    precondition(crop.screenRect(CGRect(x: 0.5, y: 0.25, width: 0.25, height: 0.25)) ==
                 CGRect(x: -100, y: 70, width: 50, height: 25))
    for args in [["0,0,10,10", "0", "[]"], ["nan,0,5,5", "5", "[]"], ["0,0,-5,5", "5", "[]"],
                 ["1,2,3,4", "5"], ["0,0,1,1", "5", mask], ["0,0,5,5", "5", "[{}]"]] {
        precondition((try? Crop(args)) == nil)
    }
    try testRecognition()
}

@main struct SignFlowVision {
    static func main() {
        let args = Array(CommandLine.arguments.dropFirst())
        do {
            if args == ["--request"] {
                let granted = CGPreflightScreenCaptureAccess() || CGRequestScreenCaptureAccess()
                FileHandle.standardOutput.write(try JSONEncoder().encode(["granted": granted]))
                exit(granted ? 0 : 1)
            }
            if args == ["--self-test"] { try selfTest(); return }
            let crop = try Crop(args)
            let result = try recognize(crop.capture(), in: crop)
            FileHandle.standardOutput.write(try JSONEncoder().encode(result))
        } catch {
            if args == ["--self-test"] {
                FileHandle.standardError.write(Data("Vision self-test failed: \(error)\n".utf8))
            }
            exit(1)
        }
    }
}
