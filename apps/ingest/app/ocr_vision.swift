import Foundation
import Vision
import AppKit

guard CommandLine.arguments.count > 1 else {
    fputs("Usage: ocr_vision <image_path>\n", stderr)
    exit(1)
}

let path = CommandLine.arguments[1]
let url = URL(fileURLWithPath: path)
guard let image = NSImage(contentsOf: url),
      let cgImage = image.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
    fputs("Failed to load image\n", stderr)
    exit(2)
}

let semaphore = DispatchSemaphore(value: 0)
var lines: [String] = []
var ocrError: Error?

let request = VNRecognizeTextRequest { req, err in
    defer { semaphore.signal() }
    if let err = err {
        ocrError = err
        return
    }
    let observations = req.results as? [VNRecognizedTextObservation] ?? []
    for obs in observations {
        if let top = obs.topCandidates(1).first {
            lines.append(top.string)
        }
    }
}
request.recognitionLevel = .accurate
request.usesLanguageCorrection = false

let handler = VNImageRequestHandler(cgImage: cgImage, options: [:])
do {
    try handler.perform([request])
    semaphore.wait()
} catch {
    fputs("Vision error: \(error)\n", stderr)
    exit(3)
}

if let err = ocrError {
    fputs("OCR error: \(err)\n", stderr)
    exit(4)
}

print(lines.joined(separator: "\n"))
