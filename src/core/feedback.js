let audio
const tones = { set: [523, 659], timer: [587, 784], restStart: [440, 392], countdown: [523], restEnd: [523, 659, 784], section: [659, 784, 880], finish: [523, 659, 784, 1047] }

export function unlockAudio() {
  const Audio = window.AudioContext || window.webkitAudioContext
  if (!Audio) return
  try {
    audio ??= new Audio()
    if (audio.state === 'suspended') audio.resume().catch(() => {})
  } catch {
    // Audio is an optional enhancement.
  }
}
export function feedback(type, prefs, announcement = '', delay = 0) {
  if (prefs.vibrate && type !== 'countdown' && delay === 0) navigator.vibrate?.(type === 'finish' ? [35, 65, 45] : 35)
  if (prefs.muted) return
  if (prefs.voice && announcement && 'speechSynthesis' in window) {
    const phrase = new SpeechSynthesisUtterance(announcement)
    phrase.volume = prefs.volume
    phrase.rate = 0.95
    speechSynthesis.cancel()
    speechSynthesis.speak(phrase)
  }
  if (!audio || audio.state !== 'running' || !prefs.sounds[type] || !tones[type]) return
  for (const [index, frequency] of tones[type].entries()) {
    const start = audio.currentTime + delay + index * 0.09
    const oscillator = audio.createOscillator()
    const gain = audio.createGain()
    oscillator.type = 'sine'
    oscillator.frequency.value = frequency
    gain.gain.setValueAtTime(0, start)
    gain.gain.linearRampToValueAtTime(prefs.volume * 0.18, start + 0.025)
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.18)
    oscillator.connect(gain).connect(audio.destination)
    oscillator.start(start)
    oscillator.stop(start + 0.2)
  }
}
