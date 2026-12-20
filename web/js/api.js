// The Android app talks to the native watch service; any browser gets the demo.
import { createDemo } from './demo.js';

const Cap = globalThis.Capacitor;
export const native = Boolean(Cap?.isNativePlatform?.());

function nativeApi() {
  const p = Cap.registerPlugin('SeatWatch');
  return {
    config: () => p.config(),
    saveSettings: (s) => p.saveSettings(s),
    theatre: (date) => p.theatre({ date }),
    start: (w) => p.start(w),
    stop: () => p.stop(),
    status: () => p.status(),
    silence: () => p.silence(),
    testAlarm: () => p.testAlarm(),
    permissions: () => p.permissions(),
    requestNotifications: () => p.requestNotifications(),
    openSettings: (what) => p.openSettings({ what }),
    openUrl: (url) => p.openUrl({ url }),
    setAppearance: (a) => p.setAppearance(a),
    setBack: (enabled) => p.setBack({ enabled }),
    haptic: (kind) => p.haptic({ kind }),
    lastCrash: () => p.lastCrash(),
    clearCrash: () => p.clearCrash(),
    shareCrash: () => p.shareCrash(),
    on: (event, fn) => p.addListener(event, fn),
  };
}

export default native ? nativeApi() : createDemo();
