#import <Foundation/Foundation.h>

/** Reads text aloud with AVSpeechSynthesizer. Speaking replaces what is being read. */
@interface FaceclawSpeaker : NSObject
+ (instancetype)shared;
- (void)speak:(NSString *)text;
- (void)stop;
@end
