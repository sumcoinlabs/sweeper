import Foundation
import Photos
import React

@objc(SafeteedPhotoSaver)
final class SafeteedPhotoSaver: NSObject {
  @objc static func requiresMainQueueSetup() -> Bool { false }

  @objc(savePhoto:resolver:rejecter:)
  func savePhoto(
    _ path: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    let clean = path.hasPrefix("file://") ? String(path.dropFirst(7)) : path
    guard FileManager.default.fileExists(atPath: clean) else {
      reject("missing_file", "This photo is no longer available.", nil)
      return
    }
    let url = URL(fileURLWithPath: clean)

    // Add-only access is requested only after the user taps Save to Photos.
    PHPhotoLibrary.requestAuthorization(for: .addOnly) { status in
      guard status == .authorized || status == .limited else {
        reject("permission_denied", "Allow Safeteed to add photos in Settings.", nil)
        return
      }
      PHPhotoLibrary.shared().performChanges({
        PHAssetCreationRequest.forAsset().addResource(with: .photo, fileURL: url, options: nil)
      }) { success, error in
        if success {
          resolve(true)
        } else {
          reject("save_failed", error?.localizedDescription ?? "Could not save to Photos.", error)
        }
      }
    }
  }
}
