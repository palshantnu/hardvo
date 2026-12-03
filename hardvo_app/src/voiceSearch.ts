import { NativeEventEmitter, NativeModules, PermissionsAndroid, Platform } from 'react-native';

type VoiceSearchNative = {
  startListening: (locale: string) => Promise<void>;
  stopListening: () => Promise<void> | void;
  destroy: () => void;
};

export type VoiceResult = { transcript: string; isFinal: boolean };
export type VoiceError = { message: string };

const native = NativeModules.VoiceSearch as VoiceSearchNative | undefined;
export const voiceSearchEvents = native ? new NativeEventEmitter(native as any) : null;

export async function startVoiceSearch() {
  if (!native) throw new Error('Voice search is unavailable. Rebuild the app and try again.');
  if (Platform.OS === 'android') {
    const permission = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO, {
      title: 'Microphone access',
      message: 'HARDVO uses your microphone to search for products when you speak.',
      buttonPositive: 'Allow',
      buttonNegative: 'Cancel',
    });
    if (permission !== PermissionsAndroid.RESULTS.GRANTED) {
      throw new Error('Allow microphone access to use voice search.');
    }
  }
  await native.startListening('en-IN');
}

export const stopVoiceSearch = () => native?.stopListening();
export const destroyVoiceSearch = () => native?.destroy();
