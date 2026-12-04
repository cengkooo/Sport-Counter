/**
 * AudioWorkletProcessor untuk meneruskan frame PCM mono dari thread audio ke main thread.
 */
class PcmFrameProcessor extends AudioWorkletProcessor {
  process(inputs) {
    const input = inputs[0];
    const channel = input && input[0];
    if (channel && channel.length > 0) {
      const copy = new Float32Array(channel);
      this.port.postMessage(copy, [copy.buffer]);
    }
    return true;
  }
}

registerProcessor("pcm-frame-processor", PcmFrameProcessor);
