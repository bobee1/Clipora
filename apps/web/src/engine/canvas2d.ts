/**
 * Whether a frame's 2D canvas is made able to be see-through: always. On an opaque canvas Chrome and Firefox draw text
 * with coloured (subpixel) edges, which a video keeps as colour fringes round every word; on a canvas that may be
 * see-through they draw plain grey edges. Each frame is filled before anything is drawn on it, so nothing shows
 * through.
 */
export const FRAME_ALPHA = true;
