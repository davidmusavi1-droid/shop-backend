const { createHash } = require('node:crypto');
const { promisify } = require('node:util');
const { brotliDecompress } = require('node:zlib');

const maxBytes = 1024 * 1024;
const maxDecoded = 8 * maxBytes;
const assetKey = /^custom-[a-f0-9]{64}$/;
const decompress = promisify(brotliDecompress);

function fontMime(bytes) {
  switch (bytes.readUInt32BE(0)) {
    case 0x774f4632: return 'font/woff2';
    case 0x00010000: return 'font/ttf';
    case 0x4f54544f: return 'font/otf';
    default: throw new Error('Unsupported font');
  }
}

function validateSfnt(bytes, mime) {
  const count=bytes.readUInt16BE(4);
  const start=12+count*16;
  if (!count || count>128 || start>bytes.length) throw new Error('Font table directory');
  const tables=new Map();
  for(let offset=12;offset<start;offset+=16){
    const tag=bytes.toString('latin1',offset,offset+4);
    const position=bytes.readUInt32BE(offset+8);
    const length=bytes.readUInt32BE(offset+12);
    if(tables.has(tag)||position<start||position+length>bytes.length)throw new Error('Font table bounds');
    tables.set(tag,length);
  }
  if((tables.get('head')||0)<54||!tables.get('cmap')||!tables.get('maxp')||
     (mime==='font/ttf'?!tables.get('glyf')||!tables.get('loca'):!tables.get('CFF ')&&!tables.get('CFF2'))) {
    throw new Error('Font tables missing');
  }
}

async function validateWoff2(bytes) {
  if (bytes.length < 48 || bytes.readUInt32BE(8) !== bytes.length ||
      bytes.readUInt16BE(14) !== 0 || bytes.readUInt32BE(16) > maxDecoded) throw new Error('WOFF2');
  const flavor = bytes.readUInt32BE(4);
  if (flavor !== 0x00010000 && flavor !== 0x4f54544f) throw new Error('WOFF2 flavor');
  const count = bytes.readUInt16BE(12);
  if (!count || count > 128) throw new Error('WOFF2 tables');
  let at = 48;
  function readLength() {
    let length = 0;
    for (let i = 0; i < 5; i++) {
      if (at >= bytes.length || length > maxDecoded) throw new Error('WOFF2 length');
      const current = bytes[at++];
      length = length * 128 + (current & 127);
      if (!(current & 128)) return length;
    }
    throw new Error('WOFF2 length');
  }
  let decodedLength = 0;
  for (let i = 0; i < count; i++) {
    if (at >= bytes.length) throw new Error('WOFF2 directory');
    const flags = bytes[at++];
    const tag = flags & 63;
    const explicitTag=tag===63?bytes.toString('ascii',at,at+4):'';
    if (tag === 63) at += 4;
    const length = readLength();
    const outlines=tag===10||tag===11||explicitTag==='glyf'||explicitTag==='loca';
    const transformed = outlines ? flags >> 6 !== 3 : flags >> 6 !== 0;
    decodedLength += transformed ? readLength() : length;
    if (decodedLength > maxDecoded) throw new Error('WOFF2 resource limit');
  }
  const end = at + bytes.readUInt32BE(20);
  if (end > bytes.length || end <= at || !decodedLength) throw new Error('WOFF2 payload');
  const decoded = await decompress(bytes.subarray(at, end), { maxOutputLength: maxDecoded });
  if (decoded.length !== decodedLength) throw new Error('WOFF2 payload length');
}

async function validateFont(bytes) {
  if(!Buffer.isBuffer(bytes)||bytes.length<12||bytes.length>maxBytes)throw new Error('Font file size');
  const mime=fontMime(bytes);
  if(mime==='font/woff2')await validateWoff2(bytes);
  else validateSfnt(bytes,mime);
  return 'custom-' + createHash('sha256').update(bytes).digest('hex');
}

module.exports = { maxBytes, assetKey, validateFont, fontMime };
