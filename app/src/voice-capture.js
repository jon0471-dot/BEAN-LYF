// Web Audio supplies mono Float32 frames resampled by the audio context.
// Convert only the transport format here. Detection and recognition run in Rust.
class VoiceCapture extends AudioWorkletProcessor {
  process(inputs) {
    const channel = inputs[0]?.[0];
    if (channel?.length) {
      const bytes = new ArrayBuffer(channel.length * 2);
      const pcm = new DataView(bytes);
      for (let i = 0; i < channel.length; i++) {
        const sample = Math.max(-1, Math.min(1, channel[i]));
        pcm.setInt16(i * 2, Math.round(sample * (sample < 0 ? 32768 : 32767)), true);
      }
      this.port.postMessage(bytes, [bytes]);
    }
    return true;
  }
}
registerProcessor("bean-mono-pcm", VoiceCapture);
