// One resumable, verified file download into OPFS. Pure apart from the injected I/O, so it is unit-tested.

import { SHA256 } from '../sha256';
import type { ModelFileWriter } from './opfs';

export class TransferError extends Error {
  constructor(public readonly code: 'cancelled' | 'paused' | 'http' | 'network' | 'size' | 'checksum' | 'storage', message: string) {
    super(message);
    this.name = 'TransferError';
  }
}

export interface TransferIO {
  fetch: typeof fetch;
  openWriter(truncate: boolean): Promise<ModelFileWriter>;
  /** The partial file already on disk (for re-hashing on resume). */
  readExisting(): Promise<Blob | null>;
  deleteFile(): Promise<void>;
}

export interface TransferSpec {
  url: string;
  headers: Record<string, string>;
  expectedSize: number;
  sha256?: string;
}

export interface TransferProgress {
  received: number;
  total: number;
}

function isQuotaError(e: unknown) {
  return e instanceof DOMException && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED');
}

/**
 * Downloads `spec.url`, resuming from the partial file if there is one. Resolves when the file is complete and verified.
 * Abort `signal` with reason 'pause' to keep the partial file, or with any other reason to cancel (the caller deletes it).
 */
export async function runTransfer(spec: TransferSpec, io: TransferIO, signal: AbortSignal, onProgress: (p: TransferProgress) => void): Promise<void> {
  const stopError = () => (signal.reason === 'pause' ? new TransferError('paused', 'Paused') : new TransferError('cancelled', 'Cancelled'));

  let writer = await io.openWriter(false);
  let offset = writer.startSize;
  const hasher = new SHA256();

  try {
    if (spec.expectedSize > 0 && offset > spec.expectedSize) {
      await writer.abort();
      writer = await io.openWriter(true);
      offset = 0;
    }
    // Re-hash what is already on disk so the final checksum covers the whole file.
    if (offset > 0) {
      const existing = await io.readExisting();
      if (!existing || existing.size < offset) {
        await writer.abort();
        writer = await io.openWriter(true);
        offset = 0;
      } else {
        const reader = existing.slice(0, offset).stream().getReader();
        for (;;) {
          if (signal.aborted) throw stopError();
          const { done, value } = await reader.read();
          if (done) break;
          hasher.update(value);
        }
      }
    }
    onProgress({ received: offset, total: spec.expectedSize });

    const complete = spec.expectedSize > 0 && offset === spec.expectedSize;
    if (!complete) {
      const headers: Record<string, string> = { ...spec.headers };
      if (offset > 0) headers.Range = `bytes=${offset}-`;
      let response: Response;
      try {
        response = await io.fetch(spec.url, { headers, signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' });
      } catch (e) {
        if (signal.aborted) throw stopError();
        throw new TransferError('network', `Network error: ${e instanceof Error ? e.message : String(e)}`);
      }
      if (response.status === 401 || response.status === 403) {
        throw new TransferError('http', 'Access denied. This model may be gated: accept its terms on huggingface.co and add a Hugging Face token in Settings.');
      }
      if (response.status === 416 && offset > 0) {
        // Range not satisfiable: our partial file is bad. Start over next time.
        await writer.abort();
        await io.deleteFile();
        throw new TransferError('http', 'The download could not be resumed. Tap Retry to start again.');
      }
      if (!response.ok || !response.body) throw new TransferError('http', `Download failed (HTTP ${response.status}).`);
      if (offset > 0 && response.status === 200) {
        // Server ignored the Range header: restart from zero.
        await writer.abort();
        writer = await io.openWriter(true);
        offset = 0;
        hasher.reset();
      }

      const reader = response.body.getReader();
      let received = offset;
      let lastReport = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (spec.expectedSize > 0 && received + value.byteLength > spec.expectedSize) {
            throw new TransferError('size', 'The server sent more data than expected.');
          }
          try {
            await writer.write(value);
          } catch (e) {
            if (isQuotaError(e)) throw new TransferError('storage', 'Not enough browser storage for this model.');
            throw new TransferError('storage', `Couldn’t save the model: ${e instanceof Error ? e.message : String(e)}`);
          }
          hasher.update(value);
          received += value.byteLength;
          const now = Date.now();
          if (now - lastReport > 200) {
            lastReport = now;
            onProgress({ received, total: spec.expectedSize });
          }
        }
      } catch (e) {
        if (signal.aborted) throw stopError();
        if (e instanceof TransferError) throw e;
        throw new TransferError('network', `Download interrupted: ${e instanceof Error ? e.message : String(e)}`);
      }
      offset = received;
      onProgress({ received, total: spec.expectedSize });
    }

    await writer.close();
  } catch (e) {
    await writer.abort();
    throw e;
  }

  if (spec.expectedSize > 0 && offset !== spec.expectedSize) {
    await io.deleteFile();
    throw new TransferError('size', `The download is incomplete (${offset} of ${spec.expectedSize} bytes).`);
  }
  if (spec.sha256 && hasher.digestHex() !== spec.sha256.toLowerCase()) {
    await io.deleteFile();
    throw new TransferError('checksum', 'The file failed its SHA-256 check and was deleted. Tap Retry to download it again.');
  }
}
