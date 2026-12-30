const test = require('node:test');
const assert = require('node:assert/strict');

test('Linux prioritizes motion for interactive profiles and keeps office text sharp', async () => {
  const { videoProfile, RemotePeerSession } = await import('../../client/js/webrtc.js');
  assert.deepEqual(videoProfile('interactive', true), {
    maxWidth: 1280, maxHeight: 720, maxFramerate: 60, maxBitrate: 12000000, motion: true,
  });
  assert.equal(videoProfile('office', true).motion, false);
  assert.equal(videoProfile('balanced', false).motion, false);
  for (const [name, fps, bitrate] of [['balanced', 30, 4000000], ['smooth', 60, 8000000]]) {
    let result;
    const sender = {
      track: { kind: 'video' },
      getParameters: () => ({ encodings: [{}] }),
      setParameters: async params => { result = params; },
    };
    const host = Object.create(RemotePeerSession.prototype);
    host.role = 'host';
    host.profile = videoProfile(name, true);
    host.pc = { getSenders: () => [sender] };
    await host.applyQualityPreset();
    assert.equal(result.degradationPreference, 'maintain-framerate');
    assert.deepEqual(result.encodings[0], { maxFramerate: fps, maxBitrate: bitrate });
  }
});

test('Mac receiver keeps codec fallback, repair formats and audio intact', async t => {
  const { preferH264 } = await import('../../client/js/webrtc.js');
  const codecs = ['VP8','rtx','H264','H264','VP9'].map(name => ({mimeType:'video/' + name}));
  global.RTCRtpReceiver = {getCapabilities: () => ({codecs})};
  t.after(() => { delete global.RTCRtpReceiver; });
  const calls = [];
  const pc = {getTransceivers: () => ['audio','video'].map(kind => ({
    receiver: {track: {kind}},
    setCodecPreferences: list => calls.push({kind, list}),
  }))};
  preferH264(pc);
  assert.deepEqual(calls, [{kind:'video', list:[codecs[2],codecs[3],codecs[0],codecs[1],codecs[4]]}]);
  codecs.splice(2,2);
  preferH264(pc);
  assert.equal(calls.length, 1);
});
