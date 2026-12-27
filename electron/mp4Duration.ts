import fs from 'node:fs/promises';

interface BoxHeader {
  size: number;
  type: string;
  headerSize: number;
}

async function readBoxHeader(
  fh: fs.FileHandle,
  offset: number,
  endLimit: number,
): Promise<BoxHeader | null> {
  if (offset + 8 > endLimit) {
    return null;
  }
  const head = Buffer.allocUnsafe(8);
  const { bytesRead } = await fh.read(head, 0, 8, offset);
  if (bytesRead < 8) {
    return null;
  }

  const size32 = head.readUInt32BE(0);
  const type = head.toString('ascii', 4, 8);

  if (size32 === 1) {
    if (offset + 16 > endLimit) {
      return null;
    }
    const ext = Buffer.allocUnsafe(8);
    const extRes = await fh.read(ext, 0, 8, offset + 8);
    if (extRes.bytesRead < 8) {
      return null;
    }
    const size64 = Number(ext.readBigUInt64BE(0));
    if (!Number.isFinite(size64) || size64 < 16) {
      return null;
    }
    return { size: size64, type, headerSize: 16 };
  }

  if (size32 === 0) {
    return { size: endLimit - offset, type, headerSize: 8 };
  }

  if (size32 < 8) {
    return null;
  }

  return { size: size32, type, headerSize: 8 };
}

async function parseMvhd(
  fh: fs.FileHandle,
  payloadOffset: number,
  payloadSize: number,
): Promise<number> {
  if (payloadSize < 20) {
    return 0;
  }
  const readLen = Math.min(payloadSize, 36);
  const buf = Buffer.allocUnsafe(readLen);
  const { bytesRead } = await fh.read(buf, 0, readLen, payloadOffset);
  if (bytesRead < 20) {
    return 0;
  }

  const version = buf.readUInt8(0);
  if (version === 0) {
    const timescale = buf.readUInt32BE(12);
    const duration = buf.readUInt32BE(16);
    if (timescale <= 0) return 0;
    return Math.max(0, Math.round(duration / timescale));
  }

  if (version === 1 && bytesRead >= 32) {
    const timescale = buf.readUInt32BE(20);
    const duration = Number(buf.readBigUInt64BE(24));
    if (timescale <= 0 || !Number.isFinite(duration)) return 0;
    return Math.max(0, Math.round(duration / timescale));
  }

  return 0;
}

async function findMvhdInsideMoov(
  fh: fs.FileHandle,
  moovStart: number,
  moovEnd: number,
): Promise<number> {
  let offset = moovStart;
  while (offset + 8 <= moovEnd) {
    const box = await readBoxHeader(fh, offset, moovEnd);
    if (!box || box.size <= 0) {
      break;
    }
    const nextOffset = offset + box.size;
    if (nextOffset > moovEnd || nextOffset <= offset) {
      break;
    }

    if (box.type === 'mvhd') {
      return parseMvhd(fh, offset + box.headerSize, box.size - box.headerSize);
    }

    offset = nextOffset;
  }
  return 0;
}

/**
 * Pure Node.js ISO-BMFF (MP4/MOV) duration parser.
 * Walks top-level boxes, skips `mdat` directly via seek offset,
 * and reads `moov` -> `mvhd` (version 0 & 1, 32-bit & 64-bit box sizes).
 */
export async function getMp4DurationSec(filePath: string): Promise<number> {
  let fh: fs.FileHandle | null = null;
  try {
    fh = await fs.open(filePath, 'r');
    const stat = await fh.stat();
    const fileSize = stat.size;
    if (fileSize < 16) {
      return 0;
    }

    let offset = 0;
    let guard = 0;
    while (offset + 8 <= fileSize && guard < 4096) {
      guard += 1;
      const box = await readBoxHeader(fh, offset, fileSize);
      if (!box || box.size <= 0) {
        break;
      }

      const nextOffset = offset + box.size;
      if (nextOffset > fileSize || nextOffset <= offset) {
        break;
      }

      if (box.type === 'moov') {
        return await findMvhdInsideMoov(fh, offset + box.headerSize, nextOffset);
      }

      // Skip mdat / free / skip / ftyp / wide etc. directly via offset seek
      offset = nextOffset;
    }

    return 0;
  } catch {
    return 0;
  } finally {
    if (fh) {
      await fh.close().catch(() => {});
    }
  }
}
