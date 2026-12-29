#import <React/RCTBridgeModule.h>

@interface RCT_EXTERN_MODULE(SafeteedPreciseLocation, NSObject)

RCT_EXTERN_METHOD(
  requestFullAccuracy:(RCTPromiseResolveBlock)resolve
  rejecter:(RCTPromiseRejectBlock)reject
)

@end
