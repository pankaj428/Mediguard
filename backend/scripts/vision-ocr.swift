import Foundation
import Vision
import AppKit

guard CommandLine.arguments.count > 1 else {
  fputs("Usage: vision-ocr <image-path>\n", stderr)
  exit(1)
}

let path = CommandLine.arguments[1]
guard let image = NSImage(contentsOfFile: path),
      let cgImage = image.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
  fputs("Failed to load image\n", stderr)
  exit(1)
}

let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.usesLanguageCorrection = false

let handler = VNImageRequestHandler(cgImage: cgImage, options: [:])
do {
  try handler.perform([request])
  for obs in request.results ?? [] {
    if let candidate = obs.topCandidates(1).first {
      print(candidate.string)
    }
  }
} catch {
  fputs("Vision OCR failed: \(error)\n", stderr)
  exit(2)
}
