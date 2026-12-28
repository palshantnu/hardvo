/**
 * @format
 */

import { AppRegistry } from 'react-native';
import App from './App';
import { name as appName } from './app.json';

// FCM background/quit handler. Notification-payload messages are shown by the OS automatically;
// this registers the handler (data messages) and is a no-op until the app is rebuilt with messaging.
try {
  const { getApp } = require('@react-native-firebase/app');
  const { getMessaging, setBackgroundMessageHandler } = require('@react-native-firebase/messaging');
  setBackgroundMessageHandler(getMessaging(getApp()), async () => {});
} catch (e) {
  // messaging native module not present yet — ignore
}

AppRegistry.registerComponent(appName, () => App);
