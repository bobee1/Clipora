/**
 * Clipora for Android (step 140): the page hands a file to the app in pieces. chunkPlan gives the byte ranges
 * [start, end) for a file of `size` bytes in pieces of at most `chunk` bytes; an empty file is one empty piece, so
 * the app still makes it.
 */
export function chunkPlan(size: number, chunk: number): Array<[number, number]> {
  if (!Number.isFinite(size) || size < 0) throw new Error('Bad file size');
  if (!Number.isFinite(chunk) || chunk < 1) throw new Error('Bad piece size');
  const step = Math.floor(chunk);
  if (size === 0) return [[0, 0]];
  const out: Array<[number, number]> = [];
  for (let a = 0; a < size; a += step) out.push([a, Math.min(size, a + step)]);
  return out;
}
