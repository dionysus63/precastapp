/**
 * The two sounds the PC makes for a scan, so the dispatcher can keep looking
 * at the book: a short high beep when a product was added, a longer low one
 * when nothing was. Made with the browser's own tone generator, no files.
 */

export type ScanSound = "added" | "nothing-added";

type AudioWindow = Window & { webkitAudioContext?: typeof AudioContext };

let context: AudioContext | null = null;

function audioContext(): AudioContext | null {
  if (typeof window === "undefined") {
    return null;
  }
  if (!context) {
    const Constructor =
      window.AudioContext ?? (window as AudioWindow).webkitAudioContext;
    if (!Constructor) {
      return null;
    }
    context = new Constructor();
  }
  return context;
}

function tone(
  audio: AudioContext,
  frequency: number,
  startsIn: number,
  seconds: number,
  type: OscillatorType,
) {
  const oscillator = audio.createOscillator();
  const gain = audio.createGain();
  const start = audio.currentTime + startsIn;
  oscillator.type = type;
  oscillator.frequency.value = frequency;
  // A quick fade in and out: a tone cut off square clicks.
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(0.2, start + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
  oscillator.connect(gain);
  gain.connect(audio.destination);
  oscillator.start(start);
  oscillator.stop(start + seconds + 0.02);
}

/** Never throws: a PC with no sound still scans. */
export function playScanSound(sound: ScanSound): void {
  try {
    const audio = audioContext();
    if (!audio) {
      return;
    }
    if (audio.state === "suspended") {
      void audio.resume();
    }
    if (sound === "added") {
      tone(audio, 1320, 0, 0.09, "sine");
    } else {
      tone(audio, 200, 0, 0.22, "square");
      tone(audio, 160, 0.26, 0.3, "square");
    }
  } catch {
    // No sound device, or the browser refused: the screen still shows it.
  }
}
