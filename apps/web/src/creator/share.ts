// Share links carry the whole lab in the URL hash, so a link opens on any device with no server.
// Format: #lab=z<base64url of deflate-raw JSON>, or #lab=j<base64url of JSON> where compression is unavailable.
import type { LabSpec } from './spec';

const HAS_STREAMS = typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined';

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(stream as unknown as ReadableWritablePair<Uint8Array, Uint8Array>));
  return new Uint8Array(await out.arrayBuffer());
}

/** Encode a lab for a URL hash value (without the leading "#lab="). */
export async function encodeLab(spec: LabSpec, opts: { compress?: boolean } = {}): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(spec));
  if ((opts.compress ?? true) && HAS_STREAMS) {
    try {
      return 'z' + toBase64Url(await pipe(json, new CompressionStream('deflate-raw')));
    } catch {
      /* fall through to plain */
    }
  }
  return 'j' + toBase64Url(json);
}

/** Decode a value made by encodeLab. Returns null for anything unreadable (the caller validates the spec). */
export async function decodeLab(value: string): Promise<unknown | null> {
  try {
    const kind = value[0];
    const bytes = fromBase64Url(value.slice(1));
    let json: Uint8Array;
    if (kind === 'z') {
      if (!HAS_STREAMS) return null;
      json = await pipe(bytes, new DecompressionStream('deflate-raw'));
    } else if (kind === 'j') json = bytes;
    else return null;
    return JSON.parse(new TextDecoder().decode(json));
  } catch {
    return null;
  }
}

/** The lab value in a location hash, if any. */
export function labFromHash(hash: string): string | null {
  const m = /(?:^#|&)lab=([A-Za-z0-9_-]+)/.exec(hash);
  return m?.[1] ?? null;
}

/** A full share link for a lab: /lab/<id>#lab=... */
export async function shareUrl(spec: LabSpec, origin = typeof location !== 'undefined' ? location.origin : ''): Promise<string> {
  return `${origin}/lab/${encodeURIComponent(spec.id)}#lab=${await encodeLab(spec)}`;
}
