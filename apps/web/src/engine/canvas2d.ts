/**
 * Whether a frame's 2D canvas is made able to be see-through. Firefox draws text on an opaque canvas with coloured
 * (subpixel) edges, which a video keeps as colour fringes round every word; on a canvas that may be see-through it
 * draws plain grey edges, as other browsers do. Each frame is filled before anything is drawn on it, so nothing shows
 * through either way.
 */
export const FRAME_ALPHA = typeof navigator !== 'undefined' && /\bFirefox\//.test(navigator.userAgent);
