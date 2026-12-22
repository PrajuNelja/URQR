let audioContext: AudioContext | undefined;

export function primeKitchenAudio() {
  try {
    audioContext ??= new AudioContext();
    if (audioContext.state === "suspended") void audioContext.resume();
  } catch {
    // Browser audio may be unavailable in the current environment.
  }
}

/** Plays the same two-note Web Audio chime used by the standalone kitchen screen. */
export function playKitchenChime() {
  try {
    audioContext ??= new AudioContext();
    if (audioContext.state === "suspended") void audioContext.resume();
    const startAt = audioContext.currentTime;
    [880, 1174.66].forEach((frequency, index) => {
      const oscillator = audioContext!.createOscillator();
      const gain = audioContext!.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, startAt + index * 0.1);
      gain.gain.exponentialRampToValueAtTime(0.12, startAt + index * 0.1 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + index * 0.1 + 0.22);
      oscillator.connect(gain);
      gain.connect(audioContext!.destination);
      oscillator.start(startAt + index * 0.1);
      oscillator.stop(startAt + index * 0.1 + 0.24);
    });
  } catch {
    // Browser audio can be unavailable until the user interacts with the page.
  }
}

/** A louder, repeating alert reserved for newly received kitchen orders. */
export function playKitchenOrderAlert() {
  try {
    audioContext ??= new AudioContext();
    if (audioContext.state === "suspended") void audioContext.resume();
    const startAt = audioContext.currentTime;
    const notes = [
      { frequency: 880, offset: 0 },
      { frequency: 1174.66, offset: 0.17 },
      { frequency: 880, offset: 0.58 },
      { frequency: 1174.66, offset: 0.75 },
      { frequency: 1567.98, offset: 0.92 },
    ];
    notes.forEach(({ frequency, offset }) => {
      const oscillator = audioContext!.createOscillator();
      const gain = audioContext!.createGain();
      const noteStart = startAt + offset;
      oscillator.type = "triangle";
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, noteStart);
      gain.gain.exponentialRampToValueAtTime(0.38, noteStart + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, noteStart + 0.31);
      oscillator.connect(gain);
      gain.connect(audioContext!.destination);
      oscillator.start(noteStart);
      oscillator.stop(noteStart + 0.33);
    });
  } catch {
    // Browser audio can be unavailable until the user interacts with the page.
  }
}
