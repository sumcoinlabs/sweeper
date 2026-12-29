#import <React/RCTBridgeModule.h>

@interface RCT_EXTERN_MODULE(SafeteedPhotoSaver, NSObject)

RCT_EXTERN_METHOD(
  savePhoto:(NSString *)path
  resolver:(RCTPromiseResolveBlock)resolve
  rejecter:(RCTPromiseRejectBlock)reject
)

@end
