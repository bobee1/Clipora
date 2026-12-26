/**
 * The one AudioContext the panels' previews (music, sound effects, voices) play through.
 *
 * Firefox and Safari let a page start sound only while they still count a click. The previews make their sound
 * first, which can take longer than that, so a context made afterwards stayed asleep and nothing played (the
 * position bar stood still and Stop never turned back into Play). Call previewAudio() first thing in the click, then
 * previewAwake() once the sound is ready.
 */
let ctx: AudioContext | null = null;

/** Makes and wakes the previews' context; call it before anything is awaited in a click. */
export function previewAudio(): AudioContext {
  ctx ??= new AudioContext();
  if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
  return ctx;
}

/** Waits up to `ms` for the context to run. False if the browser kept it asleep. */
export async function previewAwake(c: AudioContext, ms = 3000): Promise<boolean> {
  if (c.state === 'running') return true;
  await Promise.race([c.resume().catch(() => undefined), new Promise((r) => setTimeout(r, ms))]);
  return (c.state as AudioContextState) === 'running';
}

export const ASLEEP_NOTE = 'This browser kept the sound off. Press Play again to hear it.';
