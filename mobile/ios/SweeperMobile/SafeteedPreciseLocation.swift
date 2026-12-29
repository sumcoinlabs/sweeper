import CoreLocation
import Foundation
import React

@objc(SafeteedPreciseLocation)
final class SafeteedPreciseLocation: NSObject {
  private let manager = CLLocationManager()

  @objc static func requiresMainQueueSetup() -> Bool { true }

  @objc(requestFullAccuracy:rejecter:)
  func requestFullAccuracy(
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    if #available(iOS 14.0, *) {
      if manager.accuracyAuthorization == .fullAccuracy {
        resolve(true)
        return
      }
      manager.requestTemporaryFullAccuracyAuthorization(
        withPurposeKey: "SweepPreciseLocation"
      ) { error in
        if let error {
          reject("precise_location", error.localizedDescription, error)
          return
        }
        resolve(self.manager.accuracyAuthorization == .fullAccuracy)
      }
      return
    }
    resolve(true)
  }
}
