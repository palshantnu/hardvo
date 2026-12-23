/**
 * Text-to-speech for spoken assistant replies.
 *
 * Deliberately talks to the native `TextToSpeech` module (what react-native-tts registers) through
 * NativeModules, so the JS bundle has no hard dependency: it compiles and runs today and simply stays
 * silent until react-native-tts is installed and the app is rebuilt. See docs/AI_ASSISTANT.md.
 */
import { NativeModules } from 'react-native';

const Tts: any = (NativeModules as any).TextToSpeech ?? null;

/** True only when the native TTS module is actually linked in this build. */
export const ttsAvailable = !!Tts;

// react-native-tts's native methods return Promises (trailing Promise arg); swallow sync throws AND
// async rejections so a failed utterance never surfaces an unhandled-rejection warning.
const quiet = (fn: () => any) => {
  try {
    const p = fn();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch {
    /* ignore */
  }
};

let initedFor: string | null = null;
function ensureInit(lang: string) {
  if (!Tts || initedFor === lang) return;
  initedFor = lang;
  quiet(() => Tts.setDefaultLanguage?.(lang));
  quiet(() => Tts.setDefaultRate?.(0.5, true));
}

/** Speak `text`. Cancels anything already speaking first. No-op when TTS isn't available. */
export function speak(text: string, lang = 'en-IN') {
  if (!Tts || !text.trim()) return;
  ensureInit(lang);
  quiet(() => Tts.stop?.());
  quiet(() => {
    try {
      return Tts.speak(text, { androidParams: { KEY_PARAM_PAN: 0, KEY_PARAM_VOLUME: 1, KEY_PARAM_STREAM: 'STREAM_MUSIC' }, iosVoiceId: '', rate: 0.5 });
    } catch {
      return Tts.speak(text);
    }
  });
}

export function stopSpeaking() {
  if (!Tts) return;
  quiet(() => Tts.stop?.());
}
