package com.faceclaw.app

import android.content.Context
import android.speech.tts.TextToSpeech

/**
 * Reads text aloud with the phone's text to speech. The engine starts on the
 * first call; text that arrives before it is ready is spoken once it is.
 * Called from app/native/speech-out.ts.
 */
class FaceclawSpeaker private constructor() {
    companion object {
        private const val UTTERANCE_ID = "faceclaw-reply"

        private var engine: TextToSpeech? = null
        private var ready = false
        private var pending: String? = null

        @JvmStatic
        fun speak(context: Context, text: String) {
            val current = engine ?: createEngine(context)
            if (ready) {
                current.speak(text, TextToSpeech.QUEUE_FLUSH, null, UTTERANCE_ID)
            } else {
                pending = text
            }
        }

        @JvmStatic
        fun stop() {
            pending = null
            engine?.stop()
        }

        private fun createEngine(context: Context): TextToSpeech {
            val created = TextToSpeech(context.applicationContext) { status ->
                if (status == TextToSpeech.SUCCESS) {
                    ready = true
                    pending?.let { engine?.speak(it, TextToSpeech.QUEUE_FLUSH, null, UTTERANCE_ID) }
                    pending = null
                }
            }
            engine = created
            return created
        }
    }
}
