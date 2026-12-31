"""Observe the native audio graph and decoded PCM without replacing playback."""

from time import monotonic


def observe_audio(context):
    context.add_init_script("""(() => {
      const original = AudioBufferSourceNode.prototype.start;
      const starts = [];
      window.readAudioCues = () => starts.slice();
      AudioBufferSourceNode.prototype.start = function(...args) {
        const result = original.apply(this,args);
        const [, offset, duration] = args;
        const pcm = this.buffer.getChannelData(0);
        const rate = this.buffer.sampleRate;
        const segment = pcm.subarray(offset * rate, (offset + duration) * rate);
        const peak = segment.reduce((p,x) => Math.max(p, Math.abs(x)), 0);
        starts.push({offset, duration, peak, state:this.context.state});
        return result;
      };
    })()""")


def cues(page, expected):
    deadline = monotonic() + 6
    while True:
        rows = page.evaluate("window.readAudioCues()")
        if len(rows) >= len(expected) or monotonic() > deadline:
            break
        page.wait_for_timeout(50)
    assert [r["offset"] for r in rows] == expected, rows
    assert all(0.01 < r["peak"] < 0.30 and r["state"] == "running" for r in rows), rows
