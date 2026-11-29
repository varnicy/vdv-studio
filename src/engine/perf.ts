/**
 * Lightweight device capability & touch/mobile detection (includes iPadOS desktop-mode Safari!).
 */
export function detectMobileOrTouch(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isIPadDesktopUA = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  const isMobileUA = /iPad|iPhone|iPod|Android|Mobile|Silk|Kindle/i.test(ua);
  const isCoarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  return isIPadDesktopUA || isMobileUA || (isCoarsePointer && navigator.maxTouchPoints > 0);
}

export const IS_MOBILE_OR_TOUCH = detectMobileOrTouch();
