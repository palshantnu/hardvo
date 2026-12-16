/**
 * First launch (Zepto-style): Welcome / login → (OTP → account type) → delivery address (GPS or typed) → Home.
 * Shown once per install; "Skip" anywhere goes on to the next step, so nobody gets stuck.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Route } from './nav';

const KEY = 'hardvo.firstRun.v1';
let pending = false;

/** Reads the flag once at launch (before the first screen is chosen). */
export async function loadFirstRun() {
  try {
    pending = !(await AsyncStorage.getItem(KEY));
  } catch {
    pending = false;
  }
  return pending;
}

export const isFirstRun = () => pending;

export function finishFirstRun() {
  pending = false;
  AsyncStorage.setItem(KEY, '1').catch(() => undefined);
}

/**
 * Where to go after login / skip when there's no screen to return to:
 * first launch → the address step (Home underneath, so back lands on Home); afterwards → Home.
 */
export const homeRoutes = (): Route[] =>
  pending ? [{ name: 'Home' }, { name: 'Location', params: { setup: true } }] : [{ name: 'Home' }];
