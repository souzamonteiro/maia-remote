const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { dmg } = require('../package.json').build;

test('Finder background covers the entire DMG window at its physical resolution', () => {
  const png = fs.readFileSync(path.resolve(__dirname, '..', dmg.background));
  assert.equal(png.toString('ascii', 12, 16), 'IHDR');
  let offset = 8;
  while (offset + 12 <= png.length && png.toString('ascii', offset + 4, offset + 8) !== 'pHYs') {
    offset += png.readUInt32BE(offset) + 12;
  }
  assert.ok(offset + 21 <= png.length, 'Missing PNG density metadata');
  assert.equal(png[offset + 16], 1, 'Density must use pixels per metre');
  for (const [axis, index] of [['width', 0], ['height', 4]]) {
    const pixels = png.readUInt32BE(16 + index);
    const dpi = png.readUInt32BE(offset + 8 + index) * 0.0254;
    const points = pixels * 72 / dpi;
    // PNG stores whole pixels per metre, so allow sub-point rounding.
    assert.ok(Math.abs(points - dmg.window[axis]) < 0.5,
      `${axis} is ${points.toFixed(2)} pt, expected ${dmg.window[axis]} pt`);
  }
});
