#import "FaceclawSpeaker.h"
#import <AVFoundation/AVFoundation.h>

@interface FaceclawSpeaker ()
@property (nonatomic, strong) AVSpeechSynthesizer *synthesizer;
@end

@implementation FaceclawSpeaker

+ (instancetype)shared {
    static FaceclawSpeaker *instance;
    static dispatch_once_t once;
    dispatch_once(&once, ^{
        instance = [[FaceclawSpeaker alloc] init];
    });
    return instance;
}

- (AVSpeechSynthesizer *)synthesizer {
    if (!_synthesizer) {
        _synthesizer = [[AVSpeechSynthesizer alloc] init];
    }
    return _synthesizer;
}

- (void)speak:(NSString *)text {
    [self.synthesizer stopSpeakingAtBoundary:AVSpeechBoundaryImmediate];
    [self.synthesizer speakUtterance:[AVSpeechUtterance speechUtteranceWithString:text]];
}

- (void)stop {
    [_synthesizer stopSpeakingAtBoundary:AVSpeechBoundaryImmediate];
}

@end
