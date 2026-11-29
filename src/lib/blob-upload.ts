/**
 * blob-upload.ts
 *
 * Direct-to-storage client upload helper using Vercel Blob.
 * The file is transferred directly from the browser to Vercel Blob storage,
 * bypassing Next.js API route body limits (4.5MB).
 *
 * Uses uploadPresigned (Vercel Signed URLs with OIDC / BLOB_STORE_ID).
 * Maximum allowed size: 50MB (enforced client-side and server-side).
 */

import { uploadPresigned } from '@vercel/blob/client';

export const MAX_UPLOAD_SIZE_BYTES = 50 * 1024 * 1024; // 50MB
export const MAX_UPLOAD_SIZE_LABEL = '50MB';

/**
 * Validates that a file does not exceed the 50MB limit.
 * Throws a clear user-facing error if too large.
 */
export function validateFileSize(file: File): void {
  if (file.size > MAX_UPLOAD_SIZE_BYTES) {
    throw new Error('File too large — maximum size is 50MB');
  }
}

export interface UploadToBlobOptions {
  onProgress?: (percentage: number) => void;
}

const MULTIPART_THRESHOLD_BYTES = 4 * 1024 * 1024; // 4MB

/**
 * Uploads a file directly to Vercel Blob and returns the public URL.
 *
 * 1. Checks 50MB limit client-side before starting.
 * 2. Requests a presigned PUT URL / client token from /api/upload-token.
 * 3. Streams bytes directly to Vercel Blob storage (uses multipart for >4MB).
 * 4. Reports upload percentage via options.onProgress and returns the resulting blob URL.
 */
export async function uploadToBlob(file: File, options?: UploadToBlobOptions): Promise<string> {
  validateFileSize(file);
  options?.onProgress?.(0);

  try {
    // Primary: modern presigned upload (OIDC / BLOB_STORE_ID)
    const blob = await uploadPresigned(file.name, file, {
      access: 'public',
      handleUploadUrl: '/api/upload-token',
      contentType: file.type || undefined,
      multipart: file.size > MULTIPART_THRESHOLD_BYTES,
      onUploadProgress: (evt) => {
        if (options?.onProgress && typeof evt?.percentage === 'number') {
          options.onProgress(Math.min(100, Math.max(0, Math.round(evt.percentage))));
        }
      },
    });

    if (!blob || !blob.url) {
      throw new Error('Upload failed — no URL returned from storage');
    }

    options?.onProgress?.(100);
    return blob.url;
  } catch (err: any) {
    // If the error was masked by the Vercel Blob client SDK:
    if (err.message && (err.message.toLowerCase().includes('client token') || err.message.toLowerCase().includes('presigned') || err.message.toLowerCase().includes('failed to'))) {
      try {
        const probeRes = await fetch('/api/upload-token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: 'blob.generate-presigned-url',
            payload: { pathname: file.name, clientPayload: null, multipart: false },
          }),
        });
        const probeData = await probeRes.json().catch(() => ({}));
        if (probeData?.error) {
          throw new Error(probeData.error);
        }
      } catch (probeErr: any) {
        if (probeErr.message && !probeErr.message.toLowerCase().includes('client token')) {
          throw probeErr;
        }
      }
    }
    throw err;
  }
}

/**
 * Uploads multiple files directly to Vercel Blob in parallel with bounded concurrency (default max 3).
 */
export async function uploadManyToBlob(
  files: File[],
  onProgress?: (overallPercentage: number) => void,
  concurrency = 3
): Promise<string[]> {
  if (!files.length) return [];
  const perFilePct = new Array<number>(files.length).fill(0);
  const results = new Array<string>(files.length);
  let nextIdx = 0;

  const reportOverall = () => {
    if (!onProgress) return;
    const sum = perFilePct.reduce((a, b) => a + b, 0);
    onProgress(Math.round(sum / files.length));
  };

  const workers = Array.from({ length: Math.min(concurrency, files.length) }, async () => {
    while (true) {
      const idx = nextIdx++;
      if (idx >= files.length) break;
      results[idx] = await uploadToBlob(files[idx], {
        onProgress: (pct) => {
          perFilePct[idx] = pct;
          reportOverall();
        },
      });
    }
  });

  await Promise.all(workers);
  return results;
}

/**
 * Resolves a file URL to a displayable / downloadable URL.
 * If the URL points to private Vercel Blob storage, routes it through
 * the authenticated /api/blob-proxy endpoint so the browser can display
 * or download it without 403 Forbidden errors.
 */
export function getDisplayFileUrl(rawUrl?: string | null, download?: boolean, filename?: string): string {
  if (!rawUrl) return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('data:')) return trimmed;

  // Check if it's an external Vercel Blob URL
  if (trimmed.includes('.blob.vercel-storage.com') || trimmed.includes('.vercel-storage.com')) {
    const params = new URLSearchParams({ url: trimmed });
    if (download) params.set('download', '1');
    if (filename) params.set('filename', filename);
    return `/api/blob-proxy?${params.toString()}`;
  }

  return trimmed;
}
