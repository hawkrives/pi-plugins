// The microphone as 16 kHz 16-bit mono PCM. ScriptProcessorNode is deprecated but needs no worklet module, and
// every browser has it.

const RATE = 16_000;

/** Stops the capture, having given out what was left. */
export type Capture = () => void;

/** Calls `onAudio` about four times a second. Rejects when there is no microphone or it isn't allowed. */
export async function capture(onAudio: (base64: string) => void): Promise<Capture> {
	const media = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true } });
	const context = new AudioContext();
	const source = context.createMediaStreamSource(media);
	const processor = context.createScriptProcessor(4096, 1, 1);
	let samples: number[] = [];
	const flush = () => {
		if (samples.length === 0) return;
		const bytes = new Uint8Array(Int16Array.from(samples).buffer);
		samples = [];
		onAudio(btoa(String.fromCharCode(...bytes)));
	};
	const step = context.sampleRate / RATE;
	processor.onaudioprocess = (event) => {
		const input = event.inputBuffer.getChannelData(0);
		// Each output sample is the mean of the input samples it covers.
		for (let at = 0; at < input.length; at += step) {
			const from = Math.floor(at);
			const to = Math.max(from + 1, Math.min(input.length, Math.floor(at + step)));
			let sum = 0;
			for (let i = from; i < to; i++) sum += input[i]!;
			samples.push(Math.max(-1, Math.min(1, sum / (to - from))) * 0x7fff);
		}
		if (samples.length >= RATE / 4) flush();
	};
	source.connect(processor);
	processor.connect(context.destination);
	return () => {
		processor.onaudioprocess = null;
		source.disconnect();
		processor.disconnect();
		for (const track of media.getTracks()) track.stop();
		void context.close();
		flush();
	};
}
