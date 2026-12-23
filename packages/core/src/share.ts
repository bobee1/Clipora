/**
 * Sending exported files to other apps through the phone's or computer's share sheet (step 132). The share sheet
 * takes a file by its type, so each file is given the plain type its extension stands for.
 */
const TYPES: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  gif: 'image/gif',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  wav: 'audio/wav',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
  opus: 'audio/ogg',
  srt: 'text/plain',
  vtt: 'text/plain',
  txt: 'text/plain',
};

/** The type to share a file as, from its name; an unknown kind gives null and is not offered for sharing. */
export function shareType(filename: string): string | null {
  const ext = filename.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  return (ext && TYPES[ext]) || null;
}

export type ShareResult = 'shared' | 'cancelled' | 'blocked' | 'failed';

/** What to tell the person after a share, by how it ended. */
export function shareNote(r: ShareResult, what: string): string {
  switch (r) {
    case 'shared':
      return `Sent ${what} to the share sheet.`;
    case 'cancelled':
      return 'Sharing was cancelled.';
    case 'blocked':
      return 'This page can’t open the share sheet. Save the file, then share it from your Files or Photos app.';
    default:
      return `The share sheet couldn’t take ${what}. Save it, then share it from your Files or Photos app.`;
  }
}
