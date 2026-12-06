// Minimal GGUF header reader: enough metadata for names, context length, quantization and projector detection.
// Reads only the first 16 MB of the file (Blob.slice), never the tensor data.

export interface GGUFMetadata {
  architecture?: string;
  name?: string;
  contextLength?: number;
  fileType?: number;
  chatTemplate?: string;
  isProjector: boolean;
  quantization?: string;
}

const FILE_TYPES: Record<number, string> = {
  0: 'F32', 1: 'F16', 2: 'Q4_0', 3: 'Q4_1', 7: 'Q8_0', 8: 'Q5_0', 9: 'Q5_1', 10: 'Q2_K', 11: 'Q3_K_S', 12: 'Q3_K_M',
  13: 'Q3_K_L', 14: 'Q4_K_S', 15: 'Q4_K_M', 16: 'Q5_K_S', 17: 'Q5_K_M', 18: 'Q6_K', 19: 'IQ2_XXS', 20: 'IQ2_XS',
  21: 'Q2_K_S', 22: 'IQ3_XS', 23: 'IQ3_XXS', 24: 'IQ1_S', 25: 'IQ4_NL', 26: 'IQ3_S', 27: 'IQ3_M', 28: 'IQ2_S',
  29: 'IQ2_M', 30: 'IQ4_XS', 31: 'IQ1_M', 32: 'BF16', 36: 'TQ1_0', 37: 'TQ2_0', 38: 'MXFP4',
};

export class GGUFError extends Error {}

class Cursor {
  private off = 0;
  private dec = new TextDecoder();
  constructor(private v: DataView) {}
  need(n: number) { if (this.off + n > this.v.byteLength) throw new GGUFError('Header is larger than the read window.'); }
  u8() { this.need(1); return this.v.getUint8(this.off++); }
  u32() { this.need(4); const x = this.v.getUint32(this.off, true); this.off += 4; return x; }
  u64() { this.need(8); const x = this.v.getBigUint64(this.off, true); this.off += 8; if (x > BigInt(Number.MAX_SAFE_INTEGER)) throw new GGUFError('Value too large.'); return Number(x); }
  skip(n: number) { this.need(n); this.off += n; }
  str() { const n = this.u64(); this.need(n); const s = this.dec.decode(new Uint8Array(this.v.buffer, this.v.byteOffset + this.off, n)); this.off += n; return s; }
}

const SCALAR_SIZE: Record<number, number> = { 0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8 };

function readValue(c: Cursor, type: number): unknown {
  switch (type) {
    case 0: return c.u8();
    case 4: return c.u32();
    case 5: { const x = c.u32(); return x | 0; }
    case 10: return c.u64();
    case 8: return c.str();
    case 9: {
      const itemType = c.u32();
      const n = c.u64();
      if (itemType === 8) { for (let i = 0; i < n; i++) c.str(); return undefined; }
      if (itemType === 9) throw new GGUFError('Nested arrays are not supported.');
      const size = SCALAR_SIZE[itemType];
      if (size === undefined) throw new GGUFError(`Unknown array type ${itemType}.`);
      c.skip(size * n);
      return undefined;
    }
    default: {
      const size = SCALAR_SIZE[type];
      if (size === undefined) throw new GGUFError(`Unknown value type ${type}.`);
      c.skip(size);
      return undefined;
    }
  }
}

export async function readGGUF(file: Blob): Promise<GGUFMetadata> {
  const head = new DataView(await file.slice(0, 16 * 1024 * 1024).arrayBuffer());
  return parseGGUF(head);
}

export function parseGGUF(view: DataView): GGUFMetadata {
  const c = new Cursor(view);
  if (view.byteLength < 24 || c.u32() !== 0x46554747) throw new GGUFError('Not a GGUF file.');
  const version = c.u32();
  if (version < 2 || version > 3) throw new GGUFError(`Unsupported GGUF version ${version}.`);
  c.u64(); // tensor count
  const kvCount = c.u64();
  const kv = new Map<string, unknown>();
  for (let i = 0; i < kvCount; i++) {
    const key = c.str();
    const value = readValue(c, c.u32());
    if (value !== undefined) kv.set(key, value);
  }
  const arch = kv.get('general.architecture') as string | undefined;
  const fileType = kv.get('general.file_type') as number | undefined;
  const ctx = arch ? kv.get(`${arch}.context_length`) : undefined;
  return {
    architecture: arch,
    name: kv.get('general.name') as string | undefined,
    contextLength: typeof ctx === 'number' ? ctx : undefined,
    fileType,
    chatTemplate: kv.get('tokenizer.chat_template') as string | undefined,
    isProjector: arch === 'clip' || kv.get('general.type') === 'mmproj',
    quantization: fileType !== undefined ? FILE_TYPES[fileType] : undefined,
  };
}
