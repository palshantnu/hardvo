import AVFoundation
import React
import Speech

@objc(VoiceSearch)
class VoiceSearchModule: RCTEventEmitter {
  private var audioEngine: AVAudioEngine?
  private var recognitionRequest: SFSpeechAudioBufferRecognitionRequest?
  private var recognitionTask: SFSpeechRecognitionTask?

  override static func requiresMainQueueSetup() -> Bool { true }

  override func supportedEvents() -> [String]! {
    ["VoiceSearchResult", "VoiceSearchError"]
  }

  @objc(startListening:resolver:rejecter:)
  func startListening(
    _ locale: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    SFSpeechRecognizer.requestAuthorization { [weak self] status in
      guard status == .authorized else {
        reject("permission", "Allow speech recognition to use voice search.", nil)
        return
      }

      AVAudioSession.sharedInstance().requestRecordPermission { granted in
        guard granted else {
          reject("permission", "Allow microphone access to use voice search.", nil)
          return
        }
        DispatchQueue.main.async {
          self?.beginRecognition(locale: locale, resolve: resolve, reject: reject)
        }
      }
    }
  }

  private func beginRecognition(
    locale: String,
    resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    finishRecognition(cancelTask: true)

    guard let recognizer = SFSpeechRecognizer(locale: Locale(identifier: locale)), recognizer.isAvailable else {
      reject("unavailable", "Speech recognition is not available for this language right now.", nil)
      return
    }

    let engine = AVAudioEngine()
    let request = SFSpeechAudioBufferRecognitionRequest()
    request.shouldReportPartialResults = true

    do {
      let session = AVAudioSession.sharedInstance()
      try session.setCategory(.record, mode: .measurement, options: .duckOthers)
      try session.setActive(true, options: .notifyOthersOnDeactivation)

      let input = engine.inputNode
      input.installTap(onBus: 0, bufferSize: 1_024, format: input.outputFormat(forBus: 0)) { buffer, _ in
        request.append(buffer)
      }
      engine.prepare()
      try engine.start()

      audioEngine = engine
      recognitionRequest = request
      recognitionTask = recognizer.recognitionTask(with: request) { [weak self] result, error in
        if let result {
          self?.sendEvent(withName: "VoiceSearchResult", body: [
            "transcript": result.bestTranscription.formattedString,
            "isFinal": result.isFinal,
          ])
        }
        if error != nil {
          self?.sendEvent(withName: "VoiceSearchError", body: ["message": "Could not recognize speech. Please try again."])
        }
        if error != nil || result?.isFinal == true {
          DispatchQueue.main.async { self?.finishRecognition(cancelTask: false) }
        }
      }
      resolve(nil)
    } catch {
      finishRecognition(cancelTask: true)
      reject("voice_start", "Could not start voice search. Please try again.", error)
    }
  }

  @objc(stopListening:rejecter:)
  func stopListening(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    recognitionRequest?.endAudio()
    audioEngine?.stop()
    audioEngine?.inputNode.removeTap(onBus: 0)
    resolve(nil)
  }

  @objc
  func destroy() {
    finishRecognition(cancelTask: true)
  }

  private func finishRecognition(cancelTask: Bool) {
    audioEngine?.stop()
    audioEngine?.inputNode.removeTap(onBus: 0)
    recognitionRequest?.endAudio()
    if cancelTask { recognitionTask?.cancel() }
    audioEngine = nil
    recognitionRequest = nil
    recognitionTask = nil
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
  }
}
