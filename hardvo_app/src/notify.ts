import { Alert, Platform, ToastAndroid } from 'react-native';

export const notify = (msg: string) =>
  Platform.OS === 'android' ? ToastAndroid.show(msg, ToastAndroid.SHORT) : Alert.alert('HARDVO', msg);
