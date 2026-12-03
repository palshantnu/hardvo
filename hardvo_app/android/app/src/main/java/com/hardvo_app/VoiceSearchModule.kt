package com.hardvo_app

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import androidx.core.content.ContextCompat
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager
import com.facebook.react.modules.core.DeviceEventManagerModule

class VoiceSearchModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  private val mainHandler = Handler(Looper.getMainLooper())
  private var recognizer: SpeechRecognizer? = null

  override fun getName() = "VoiceSearch"

  @ReactMethod
  fun startListening(locale: String, promise: Promise) {
    if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
      promise.reject("permission", "Allow microphone access to use voice search.")
      return
    }

    mainHandler.post {
      if (!SpeechRecognizer.isRecognitionAvailable(context)) {
        promise.reject("unavailable", "Speech recognition is not available on this device.")
        return@post
      }

      try {
        recognizer?.destroy()
        val next = SpeechRecognizer.createSpeechRecognizer(context)
        recognizer = next
        next.setRecognitionListener(object : RecognitionListener {
          override fun onReadyForSpeech(params: Bundle?) = Unit
          override fun onBeginningOfSpeech() = Unit
          override fun onRmsChanged(rmsdB: Float) = Unit
          override fun onBufferReceived(buffer: ByteArray?) = Unit
          override fun onEndOfSpeech() = Unit
          override fun onEvent(eventType: Int, params: Bundle?) = Unit

          override fun onPartialResults(results: Bundle?) {
            val transcript = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull().orEmpty()
            if (transcript.isNotBlank()) emitResult(transcript, false)
          }

          override fun onResults(results: Bundle?) {
            val transcript = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull().orEmpty()
            if (transcript.isBlank()) emitError("No words were recognized. Try again.")
            else emitResult(transcript, true)
            releaseRecognizer()
          }

          override fun onError(error: Int) {
            emitError(
              when (error) {
                SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "Allow microphone access to use voice search."
                SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "No words were recognized. Try again."
                else -> "Voice search stopped. Please try again."
              },
            )
            releaseRecognizer()
          }
        })

        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
          putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
          putExtra(RecognizerIntent.EXTRA_LANGUAGE, locale)
          putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, locale)
          putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
          putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
        }
        next.startListening(intent)
        promise.resolve(null)
      } catch (error: Exception) {
        recognizer?.destroy()
        recognizer = null
        promise.reject("voice_start", "Could not start voice search. Please try again.", error)
      }
    }
  }

  @ReactMethod
  fun stopListening() {
    mainHandler.post { recognizer?.stopListening() }
  }

  @ReactMethod
  fun destroy() {
    mainHandler.post {
      recognizer?.destroy()
      recognizer = null
    }
  }

  @ReactMethod
  fun addListener(eventName: String) = Unit

  @ReactMethod
  fun removeListeners(count: Int) = Unit

  private fun emitResult(transcript: String, isFinal: Boolean) {
    val event = Arguments.createMap().apply {
      putString("transcript", transcript)
      putBoolean("isFinal", isFinal)
    }
    context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java).emit("VoiceSearchResult", event)
  }

  private fun emitError(message: String) {
    val event = Arguments.createMap().apply { putString("message", message) }
    context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java).emit("VoiceSearchError", event)
  }

  private fun releaseRecognizer() {
    mainHandler.post {
      recognizer?.destroy()
      recognizer = null
    }
  }
}

class VoiceSearchPackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> = listOf(VoiceSearchModule(context))

  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}
