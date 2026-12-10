import { Capacitor } from '@capacitor/core';

export function isNativeApp(): boolean {
  return Capacitor.isNativePlatform();
}

export function getDefaultDeviceLabel(): string {
  if (isNativeApp()) return 'Android App';
  const ua = navigator.userAgent;
  if (/Windows/i.test(ua)) return 'Windows Edge App';
  if (/Mac/i.test(ua)) return 'macOS Web';
  if (/Android/i.test(ua)) return 'Android Browser';
  return 'Web Client';
}
