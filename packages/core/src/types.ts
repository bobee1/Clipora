/** Clipora project model. Times are in seconds unless a name says otherwise. */

import type { ClipCaption } from './captions';
import type { ClipMakeup } from './makeup';
import type { WordAnim } from './wordanim';
import type { ClipVisualizer } from './visualizer';
import type { ClipPanZoom } from './panzoom';
import type { ClipZoom3d } from './zoom3d';
import type { ClipErase, ClipErased } from './erase';
import type { TextScroll } from './scroll';
import type { TextSpan } from './textspans';
import type { ClipMask, MaskKey } from './mask';
import type { ClipChroma } from './chroma';
import type { SpeedCurve } from './speed';
import type { ClipVelocity } from './velocity';
import type { BeatHits } from './beathits';
import type { ClipDub } from './dub';
import type { ClipVoice } from './audio';
import type { ClipEq } from './equalizer';
import type { ClipCutout } from './cutout';
import type { ClipReframe } from './reframe';
import type { ClipRetouch } from './retouch';
import type { ClipMotionBlur, ClipProcessed, SmoothMode, StabilizeLevel } from './motion';
import type { ClipQuality } from './quality';
import type { ClipMulticam } from './multicam';

export type Id = string;

export type MediaKind = 'video' | 'image' | 'audio';

/** A file the user imported. The bytes live in the media store, keyed by id. */
export interface MediaAsset {
  id: Id;
  kind: MediaKind;
  name: string;
  mime: string;
  size: number;
  /** Seconds. 0 for images. */
  duration: number;
  width: number;
  height: number;
  hasAudio: boolean;
  /** Made by the editor (a reversed copy, a frozen frame): kept out of the media panel. */
  derived?: true;
  /** A numbered stand-in picture from a template, to be replaced with the user's own media. */
  placeholder?: true;
  /** The sound effect this file was made from, for reusing it. */
  sfx?: string;
  /** The music library track this file was made from. */
  music?: string;
  /** Set when the file is a clip from the library: which one. */
  stock?: string;
  /** Set when the picture is a logo from the brand kit: which one. */
  brandLogo?: string;
  /** Speech made from text by Clipora. */
  tts?: true;
  /** The video this file's sound was taken out of (Extract audio). */
  fromVideo?: Id;
  /** An animated picture (GIF, WebP, APNG): its frame count and the length of one loop in seconds. */
  anim?: { frames: number; duration: number };
  createdAt: number;
}

/** Easing used from a keyframe to the next one. 'custom' follows the keyframe's own curve. */
export type Ease = 'linear' | 'easeIn' | 'easeOut' | 'easeInOut' | 'hold' | 'custom';

export interface Keyframe {
  /** Time relative to the clip's start on the timeline. */
  t: number;
  v: number;
  ease: Ease;
  /** With ease 'custom': the two handles of a cubic Bézier, [x1, y1, x2, y2] (see curves.ts). */
  curve?: [number, number, number, number];
}

/** A number that can change over time. Without keys it is constant. */
export interface Animated {
  value: number;
  keys?: Keyframe[];
}

/** The Adjust sliders. Each is stored from -1 to 1 (fade, sharpen and grain from 0 to 1); 0 leaves the picture alone. */
export type AdjustKey =
  | 'exposure'
  | 'brightness'
  | 'contrast'
  | 'saturation'
  | 'temperature'
  | 'tint'
  | 'highlights'
  | 'shadows'
  | 'fade'
  | 'vignette'
  | 'sharpen'
  | 'grain'
  | 'vibrance'
  | 'whites'
  | 'blacks'
  | 'brilliance'
  | 'clarity';

/** The eight colour bands of the HSL tool. */
export type HslColor = 'red' | 'orange' | 'yellow' | 'green' | 'cyan' | 'blue' | 'purple' | 'magenta';
/** One band's settings, each from -1 to 1. */
export interface HslAdjust {
  h: number;
  s: number;
  l: number;
}

/** The colour curves: luminance moves all three channels, then each channel has its own. */
export type CurveChannel = 'master' | 'red' | 'green' | 'blue';
/** A point on a colour curve: input and output, both 0..1. */
export type CurvePoint = [number, number];

/** The four colour wheels. */
export type WheelId = 'lift' | 'gamma' | 'gain' | 'offset';
/** One wheel: the colour push as a point in the unit circle (angle is the hue, distance how much), and its brightness, -1 to 1. */
export interface Wheel {
  x: number;
  y: number;
  l: number;
}

export type AnimatedProp = 'x' | 'y' | 'scale' | 'rotation' | 'opacity' | 'volume' | 'filter' | AdjustKey | MaskKey;

export interface Transform {
  /** Offset of the clip's centre from the canvas centre, as a fraction of canvas width / height. */
  x: Animated;
  y: Animated;
  /** 1 = fit the canvas. */
  scale: Animated;
  /** Degrees, clockwise. */
  rotation: Animated;
  /** 0..1 */
  opacity: Animated;
}

export type TextAlign = 'left' | 'center' | 'right';

export interface TextStyle {
  content: string;
  font: string;
  /** Size in canvas pixels at 1080 short side. */
  size: number;
  color: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  align: TextAlign;
  letterSpacing: number;
  lineHeight: number;
  /** How letters are shown; the typed content is kept as written. */
  textCase: TextCase;
  strokeColor: string;
  /** Outline thickness in project pixels; 0 is off. */
  strokeWidth: number;
  /** Box colour as #rrggbb, or null for no box. */
  background: string | null;
  bgOpacity: number;
  /** Corner radius as a share of the font size. */
  bgRadius: number;
  /** Padding inside the box as a share of the font size. */
  bgPadX: number;
  bgPadY: number;
  shadow: boolean;
  shadowColor: string;
  shadowOpacity: number;
  /** Blur and distance are shares of the font size. */
  shadowBlur: number;
  shadowDistance: number;
  /** Direction the shadow falls, in degrees clockwise from the right (90 is straight down). */
  shadowAngle: number;
  /** Glow size as a share of the font size; 0 is off. */
  glow: number;
  glowColor: string;
  /** Bends the lines into an arc: positive arches up, negative dips down, 0 is straight. -100 to 100. */
  curve: number;
  /** Captions: the word being spoken is drawn in this colour; null is off. */
  highlight: string | null;
  /** A speech bubble or label shape behind the text, in place of the plain box. */
  bubble?: TextBubble | null;
  /** Captions with a highlight: the colour fills each word as it's sung, and stays on the words already sung. */
  karaoke?: boolean;
  /** Captions: the colour of each line's key words; null or missing draws them like the rest. */
  keyColor?: string | null;
  /** Captions: words show one by one as they're spoken (see wordanim.ts); null or missing shows the whole line. */
  wordAnim?: WordAnim | null;
  /** Rolling credits or a ticker: the text moves across the frame over the clip (see scroll.ts). */
  scroll?: TextScroll | null;
  /** Parts of the text with their own colour, size, bold, italic or underline (see textspans.ts). */
  spans?: TextSpan[];
  /** A colour gradient across the letters in place of the one text colour; null or missing is solid. */
  fill?: TextFill | null;
  /** A second outline round the first one. */
  outline2?: TextOutline2 | null;
  /** A solid 3D side drawn out from the letters. */
  extrude?: TextExtrude | null;
  /** The word art style picked, with the look from before it so Remove can put that back. */
  wordArt?: { id: string; was: WordArtLook } | null;
}

export interface TextFill {
  /** Two or three colours, first to last along the angle. */
  stops: string[];
  /** Degrees: 0 runs left to right, 90 top to bottom. */
  angle: number;
}

export interface TextOutline2 {
  color: string;
  /** Width in project pixels, outside the first outline. */
  width: number;
}

export interface TextExtrude {
  color: string;
  /** How far the side reaches, as a share of the font size. */
  depth: number;
  /** Direction it reaches, degrees clockwise from the right (45 is down and right). */
  angle: number;
}

export interface WordArtLook {
  color: string;
  strokeColor: string;
  strokeWidth: number;
  glow: number;
  glowColor: string;
  fill: TextFill | null;
  outline2: TextOutline2 | null;
  extrude: TextExtrude | null;
}

export type BubbleId = 'speech' | 'round' | 'thought' | 'shout' | 'box' | 'chat' | 'callout' | 'whisper' | 'pill' | 'tag' | 'note';

export interface TextBubble {
  id: BubbleId;
  fill: string;
  /** Outline colour, and its width in project pixels (0 for none). */
  stroke: string;
  line: number;
  /** Puts the tail on the other side. */
  flip?: boolean;
  /** The text colour and box from before the bubble, put back when it's removed. */
  was?: { color: string; background: string | null };
}

export type TextCase = 'none' | 'upper' | 'lower' | 'title';

/** effect, filter and adjust are layers: they change everything drawn below them on screen. */
/** How a clip mixes with what is below it; the browser's own compositing names. Absent is normal. */
export type BlendMode =
  | 'normal'
  | 'darken'
  | 'multiply'
  | 'color-burn'
  | 'lighten'
  | 'screen'
  | 'color-dodge'
  | 'lighter'
  | 'overlay'
  | 'soft-light'
  | 'hard-light'
  | 'difference'
  | 'exclusion'
  | 'hue'
  | 'saturation'
  | 'color'
  | 'luminosity';

export type ClipKind = 'video' | 'image' | 'audio' | 'text' | 'color' | 'sticker' | 'effect' | 'filter' | 'adjust' | 'compound' | 'visualizer';

/** A compound clip's own small timeline: its tracks and clips, timed from its own zero. */
export interface ClipCompound {
  tracks: Track[];
  clips: Clip[];
}

/** A sticker from the built-in library, drawn by the app. */
export interface ClipSticker {
  /** Which sticker in the library. */
  id: string;
  /** Plays the sticker's own looping motion. On unless set to false. */
  motion?: boolean;
  /** Speed of that motion, 0.25 to 4 (1 when unset). */
  motionSpeed?: number;
  /** A new main colour, for stickers that can be recoloured. */
  color?: string;
}

/** A text template from the built-in library: several animated layers drawn by the app, with editable words. */
export interface ClipTextTemplate {
  /** Which template in the library. */
  id: string;
  /** The template's words, one entry per text field, in the library's order. */
  texts: string[];
  /** The template's second colour (bars, boxes, shapes). */
  accent: string;
}

export interface ClipTts {
  text: string;
  voice: string;
  speed: number;
  /** The text clip it was made from, if it still exists. */
  from?: Id;
}

export interface Clip {
  id: Id;
  trackId: Id;
  kind: ClipKind;
  name: string;
  mediaId?: Id;
  /** Position on the timeline. */
  start: number;
  /** Length on the timeline. */
  duration: number;
  /** Where playback starts inside the source media. */
  inPoint: number;
  /** Source seconds per timeline second. With a speed curve, the curve's average. */
  speed: number;
  /** Changes the speed across the clip. Video and audio. */
  speedCurve?: SpeedCurve;
  /** How a velocity edit on the clip was made (its curve is in speedCurve). */
  velocity?: ClipVelocity;
  /** Zoom, shake or flash on each beat. */
  beatHits?: BeatHits;
  /** This clip's speech was dubbed into English (the dub's lines carry dubOf). */
  dub?: ClipDub;
  /** A line of English speech made by dubbing this clip. */
  dubOf?: Id;
  /** True lets the pitch of the sound follow its speed; otherwise the sound is stretched and keeps its pitch. */
  pitch?: boolean;
  /** The clip's own sound is off (muted, or separated onto an audio track). Video and audio. */
  muted?: boolean;
  /** Beat marks, in source seconds so they move with the sound. */
  beats?: number[];
  /** Set when the beats came from automatic detection, at that level. */
  autoBeats?: 1 | 2;
  /** A voice effect. */
  voice?: ClipVoice;
  /** Equalizer: ten bands raised or lowered. */
  eq?: ClipEq;
  /** Left/right balance, -1 (all left) to 1 (all right); absent is centre. */
  pan?: number;
  /** Noise reduction strength, 0 to 1; absent is off. */
  denoise?: number;
  /** Enhance voice strength, 0 to 1; absent is off. */
  enhance?: number;
  /** Vocal isolation: the clip plays only its voice or only the rest, from copies of its sound made once. */
  vocals?: ClipVocals;
  /** Brings the clip's sound to a standard loudness. */
  normalize?: boolean;
  /** Auto ducking: the clip is turned down by this many decibels while other clips speak. */
  duck?: { db: number };
  /** Speech made from text: the words, the voice and speed, and the text clip it was made from. */
  tts?: ClipTts;
  transform: Transform;
  volume: Animated;
  fadeIn: number;
  fadeOut: number;
  text?: TextStyle;
  color?: string;
  /** Set on a text clip that is a caption. */
  caption?: ClipCaption;
  /** For a visualizer clip: its look and the sound it follows (see visualizer.ts). */
  visualizer?: ClipVisualizer;
  /** For sticker clips: which sticker and how it moves. */
  sticker?: ClipSticker;
  /** Set on a text clip made from a text template; its text style gives the font and the main colour. */
  textTemplate?: ClipTextTemplate;
  /** Set on a clip whose media is a reversed copy: the original media and source range, to undo the reverse. */
  reversed?: { mediaId: Id; inPoint: number };
  /** Set on a still picture made with Freeze frame. */
  freeze?: true;
  /** For an animated picture: play it once and hold the last frame instead of looping, and how fast it plays. */
  picPlay?: { once?: true; rate?: number };
  /** Preset movements: in at the start, out at the end, combo over the whole clip, loop repeating (text). */
  anim?: ClipAnimations;
  /** Transition into the next clip on the main track, centred on the cut. */
  transition?: AnimRef;
  /** A colour look and how strongly it shows (0 to 1). Video and pictures. */
  filter?: ClipFilter;
  /** For an effect clip. */
  effect?: ClipEffect;
  /** Shows only part of a video or photo clip. */
  mask?: ClipMask;
  /** Chroma key: one colour taken out of the picture. */
  chroma?: ClipChroma;
  /** Remove background: keeps the people in the picture. */
  cutout?: ClipCutout;
  /** Blur the background: how strongly what's behind the people is blurred, 1 to 100. */
  backgroundBlur?: number;
  /** Auto reframe: filled to the canvas and moved to follow its subject. */
  reframe?: ClipReframe;
  /** Retouch: face and body touch-ups, each 0 to 100. */
  retouch?: ClipRetouch;
  /** Retouch for one person at a time: each person's own amounts, by person number (see retouch.ts). */
  retouchPeople?: Record<string, ClipRetouch>;
  /** Relight: a light source added to the picture. */
  relight?: ClipRelight;
  /** Stylize: the picture drawn as a cartoon, painting or sketch. Video and photos. */
  stylize?: ClipStylize;
  /** Sharper enlarging when the clip is drawn bigger than it is (see upscale.ts). */
  upscale?: ClipUpscale;
  /** Lipstick, blush, brows, eye shadow and eyeliner on the faces (see makeup.ts). */
  makeup?: ClipMakeup;
  /** Stabilize: takes the camera's shake out, at this level. Video. */
  stabilize?: StabilizeLevel;
  /** Smooth slow motion: draws in-between frames when the clip is slowed. Video. */
  smooth?: SmoothMode;
  /** Motion blur on moving things. Video. */
  motionBlur?: ClipMotionBlur;
  /** Video quality: noise reduction, flicker removal and enhance, made into the processed copy. Video. */
  quality?: ClipQuality;
  /** For a compound clip: the clips inside it. Its in point is a time on this inner timeline. */
  compound?: ClipCompound;
  /** Set while the clip plays a processed copy (smooth slow motion, motion blur): where it came from. */
  processed?: ClipProcessed;
  /** AI remove: the brush marks over what is to be taken out. Video and pictures. */
  erase?: ClipErase;
  /** For a picture with AI remove done: the file the cleaned copy was made from. */
  erased?: ClipErased;
  /** Adjust sliders that differ from 0. Video, pictures and adjustment layers. */
  adjust?: Partial<Record<AdjustKey, Animated>>;
  /** HSL: hue, saturation and lightness for each colour band that was changed. Video, pictures and adjustment layers. */
  hsl?: Partial<Record<HslColor, HslAdjust>>;
  /** Colour curves that change something: luminance and each of red, green and blue. Video, pictures and adjustment layers. */
  curves?: Partial<Record<CurveChannel, CurvePoint[]>>;
  /** Colour wheels that change something: lift (shadows), gamma (midtones), gain (highlights) and offset (all). */
  wheels?: Partial<Record<WheelId, Wheel>>;
  /** How the clip mixes with what is below it. Absent is normal. */
  blend?: BlendMode;
  /** An imported colour lookup table from the project's luts, mixed in by intensity (0..1). */
  lut?: { id: Id; intensity: number };
  /** Pan and zoom: the picture glides from a start view to an end view over the clip (see panzoom.ts). */
  panZoom?: ClipPanZoom;
  /** 3D zoom for a photo: a camera move with depth, near parts moving more (see zoom3d.ts). */
  zoom3d?: ClipZoom3d;
  /** The part of the source picture that is kept. Video and pictures. */
  crop?: ClipCrop;
  /** Mirrored left to right. */
  flipH?: true;
  /** Upside down. */
  flipV?: true;
  /** A main track clip's own canvas background; missing uses the project's. */
  background?: Background;
  /** A line drawn around the clip, following its mask's shape. Video and pictures. */
  border?: ClipBorder;
  /** Set when the clip was put in a split screen: which layout, which cell, and the group it shares with others. */
  layout?: ClipLayout;
  /** Set when the clip was placed with a picture-in-picture preset. */
  pip?: { spot: string; size: string; shape: string };
  /** Part of a multi-camera clip: the camera it shows, the other cameras and where the sound comes from. */
  multicam?: ClipMulticam;
  /** Motion tracking: this clip's position (and size, with follow size) was keyed to follow something in another clip. */
  track?: ClipTrack;
  /** In a template: the clip's slot number, from 1, for the user's own media. */
  slot?: number;
  /** Set once the user has put their own media in the slot. */
  slotFilled?: true;
}

/** What a tracked clip follows: the video clip it was tracked on and whether its size follows too. */
export interface ClipTrack {
  /** The video clip whose picture was tracked. */
  to: Id;
  /** Size follows as well as position. */
  scale: boolean;
  /** Timeline seconds the tracking covered. */
  from: number;
  until: number;
}

export interface ClipBorder {
  color: string;
  /** Thickness in project pixels (short side 1080). */
  width: number;
}

export interface ClipLayout {
  id: string;
  group: Id;
  cell: number;
  gap: number;
  round: number;
  fit: 'fill' | 'fit';
}

/** A crop rectangle as shares of the source picture (0 to 1), with the ratio picked for it. */
export interface ClipCrop {
  x: number;
  y: number;
  w: number;
  h: number;
  /** The ratio button it was made with: 'free', 'original' or a ratio such as '9:16'. */
  ratio?: string;
}

/** A video effect on an effect clip: how strong it is and how fast it moves, each 0 to 1. */
export interface ClipEffect {
  id: string;
  intensity: number;
  speed: number;
  /** Set when the effect shows only inside an area (mosaic or blur over a face or plate). */
  area?: EffectArea;
}

/** The area an effect is limited to. Its centre, size, turn and fade come from the clip's transform, so it can be keyframed and can follow tracking. */
export interface EffectArea {
  shape: 'rect' | 'ellipse';
  /** Size at scale 1, in shares of the canvas width and height. */
  w: number;
  h: number;
  /** Soft edge, 0 to 1, as a share of half the area's shorter side. */
  feather: number;
}

export interface ClipFilter {
  id: string;
  intensity: Animated;
}

/** A chosen animation preset and how long it runs, in seconds (for a loop: one cycle). */
export interface AnimRef {
  id: string;
  duration: number;
}

export interface ClipAnimations {
  in?: AnimRef;
  out?: AnimRef;
  /** Runs over the whole clip and replaces in and out. */
  combo?: AnimRef;
  /** Repeats through the clip; text only. Works with in and out. */
  loop?: AnimRef;
}

export type TrackKind = 'main' | 'overlay' | 'audio' | 'effect';

export interface Track {
  id: Id;
  kind: TrackKind;
  locked: boolean;
  hidden: boolean;
  muted: boolean;
}

/** A title written over the cover picture. */
export interface CoverTitle {
  text: string;
  /** A word art style, or null for plain white letters with a shadow. */
  look: string | null;
  font: string;
  /** Letter size at 1080 short side. */
  size: number;
  /** Where its middle sits, from the top (0) to the bottom (1). */
  y: number;
}

export interface ProjectCover {
  /** The frame of the video used; 0 is the first frame. */
  t: number;
  /** A picture of the user's used instead of a frame of the video. */
  mediaId?: string;
  title?: CoverTitle;
  /** Shows the cover as the video's first frame in exports, so apps that show the first frame show it. */
  first?: true;
}

export type Ratio = '16:9' | '9:16' | '1:1' | '4:3' | '3:4' | '4:5' | '21:9' | '2:1';

export interface Background {
  kind: 'blur' | 'color' | 'image' | 'pattern';
  color: string;
  blur: number;
  /** For 'image': a picture from the media library, drawn to fill the canvas. */
  mediaId?: Id;
  /** For 'pattern': which of Clipora's drawn backgrounds. */
  pattern?: string;
}

export interface Project {
  schema: 1;
  id: Id;
  name: string;
  ratio: Ratio;
  /** Canvas size in pixels at the project's base resolution (short side 1080). */
  width: number;
  height: number;
  fps: number;
  background: Background;
  /** Top to bottom as shown in the timeline. Exactly one main track. */
  tracks: Track[];
  clips: Clip[];
  /** Flags on the ruler, in time order. */
  markers?: Marker[];
  /** False lets the main track keep gaps: clips stay where they are put. Missing means on. */
  mainMagnet?: false;
  /** True: clips on other tracks move with the main-track clip they sit on. */
  linkClips?: true;
  /** The video's cover picture: a frame of the video (or a picture of the user's), with an optional title. */
  cover?: ProjectCover;
  /** Set while the project is a template being filled in. */
  template?: { name: string };
  /** Colour lookup tables imported from .cube files, stored once and shared by clips. */
  luts?: ProjectLut[];
  /** The teleprompter script for this video (what to say while recording). */
  prompt?: string;
  createdAt: number;
  updatedAt: number;
}

/** A 3D LUT: size^3 RGB entries (red fastest), 8 bits each, kept as base64. */
export interface ProjectLut {
  id: Id;
  name: string;
  size: number;
  data: string;
}

/** A flag on the timeline ruler. */
export interface Marker {
  id: Id;
  /** Timeline time in seconds. */
  t: number;
  color: string;
  /** A short note shown on hover and in the marker editor. */
  label?: string;
}

/** Vocal isolation on a clip: which part it keeps, and the media holding each part of its sound. */
export interface ClipVocals {
  keep: 'voice' | 'music';
  voice: Id;
  music: Id;
}

/** A light added to a clip's picture: its place (shares of the picture), colour, brightness, size and how much the
 * rest darkens. `person` makes it fall mainly on the person when the clip has a person matte. */
export interface ClipRelight {
  /** The set-up it came from, or 'custom' once changed. */
  preset: string;
  x: number;
  y: number;
  color: string;
  strength: number;
  size: number;
  ambient: number;
  person?: boolean;
}

/** A style a clip's picture is drawn in (see STYLES), how strongly (0 to 1) and how much fine detail it keeps. */
export interface ClipStylize {
  id: string;
  strength: number;
  detail: number;
}

/** Upscale is on; how much the enlarged picture is sharpened, 0 to 1. */
export interface ClipUpscale {
  sharpness: number;
}
