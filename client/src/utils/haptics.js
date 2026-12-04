export function haptic(pattern = 8) {
  navigator.vibrate?.(pattern);
}
