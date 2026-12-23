import type { SVGProps } from 'react';

/** Clipora's own line icons, 24px grid, drawn for this app. */

type P = SVGProps<SVGSVGElement> & { size?: number };

function I({ size = 18, children, ...rest }: P & { children: React.ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      {children}
    </svg>
  );
}

export const Logo = ({ size = 26 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
    <defs>
      <linearGradient id="clg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#ff7a59" />
        <stop offset="1" stopColor="#ff3d77" />
      </linearGradient>
    </defs>
    <rect width="32" height="32" rx="9" fill="url(#clg)" />
    <path d="M11.5 9.5c-1.7 1.6-2.7 3.9-2.7 6.5s1 4.9 2.7 6.5" stroke="#fff" strokeWidth="2.4" fill="none" strokeLinecap="round" />
    <path d="M15 11.2l8 4.8-8 4.8z" fill="#fff" />
  </svg>
);

export const IconMedia = (p: P) => (
  <I {...p}>
    <rect x="3" y="5" width="18" height="14" rx="2.5" />
    <path d="M3 15l4.5-4 4 3.5 3-2.5L21 16" />
    <circle cx="15.5" cy="9" r="1.4" />
  </I>
);
export const IconAudio = (p: P) => (
  <I {...p}>
    <path d="M9 18V6l10-2v12" />
    <circle cx="6.5" cy="18" r="2.5" />
    <circle cx="16.5" cy="16" r="2.5" />
  </I>
);
export const IconText = (p: P) => (
  <I {...p}>
    <path d="M5 6h14M12 6v13M9 19h6" />
  </I>
);
export const IconBrand = (p: P) => (
  <I {...p}>
    <path d="M3.5 12.2V5a1.5 1.5 0 0 1 1.5-1.5h7.2l8.3 8.3a1.5 1.5 0 0 1 0 2.1l-7.2 7.2a1.5 1.5 0 0 1-2.1 0z" />
    <circle cx="8.3" cy="8.3" r="1.6" />
  </I>
);
export const IconSticker = (p: P) => (
  <I {...p}>
    <path d="M20 12.5V7a3 3 0 0 0-3-3H7a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h5.5z" />
    <path d="M20 12.5c-4 0-7.5 3.5-7.5 7.5" />
    <path d="M9 10h.01M14 10h.01M9 14c.8.8 1.8 1.2 3 1.2" />
  </I>
);
export const IconVisualizer = (p: P) => (
  <I {...p}>
    <path d="M5 14v4M9 9v9M13 5v13M17 11v7M21 14v4" />
  </I>
);
export const IconMeter = (p: P) => (
  <I {...p}>
    <rect x="6" y="9" width="4" height="11" rx="1" />
    <rect x="14" y="5" width="4" height="15" rx="1" />
  </I>
);
export const IconEffects = (p: P) => (
  <I {...p}>
    <path d="M12 3l1.8 4.6L18.5 9l-4.7 1.4L12 15l-1.8-4.6L5.5 9l4.7-1.4z" />
    <path d="M18 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z" />
  </I>
);
export const IconTransition = (p: P) => (
  <I {...p}>
    <rect x="3" y="6" width="8" height="12" rx="1.5" />
    <rect x="13" y="6" width="8" height="12" rx="1.5" />
    <path d="M9 12h6M13 10l2 2-2 2" />
  </I>
);
export const IconFilter = (p: P) => (
  <I {...p}>
    <circle cx="9" cy="10" r="5" />
    <circle cx="15" cy="10" r="5" />
    <circle cx="12" cy="15" r="5" />
  </I>
);
export const IconAdjust = (p: P) => (
  <I {...p}>
    <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
    <circle cx="16" cy="7" r="2" />
    <circle cx="10" cy="17" r="2" />
  </I>
);
export const IconPlay = (p: P) => (
  <I {...p} fill="currentColor" stroke="none">
    <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" />
  </I>
);
export const IconPause = (p: P) => (
  <I {...p} fill="currentColor" stroke="none">
    <rect x="6.5" y="5" width="4" height="14" rx="1" />
    <rect x="13.5" y="5" width="4" height="14" rx="1" />
  </I>
);
export const IconPrevFrame = (p: P) => (
  <I {...p}>
    <path d="M6 5v14M18 6l-8 6 8 6z" />
  </I>
);
export const IconNextFrame = (p: P) => (
  <I {...p}>
    <path d="M18 5v14M6 6l8 6-8 6z" />
  </I>
);
export const IconUndo = (p: P) => (
  <I {...p}>
    <path d="M9 14L4 9l5-5" />
    <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
  </I>
);
export const IconRedo = (p: P) => (
  <I {...p}>
    <path d="M15 14l5-5-5-5" />
    <path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
  </I>
);
export const IconSplit = (p: P) => (
  <I {...p}>
    <path d="M12 3v18" />
    <rect x="3" y="7" width="6" height="10" rx="1.5" />
    <rect x="15" y="7" width="6" height="10" rx="1.5" />
  </I>
);
export const IconTrash = (p: P) => (
  <I {...p}>
    <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
  </I>
);
export const IconCopy = (p: P) => (
  <I {...p}>
    <rect x="8" y="8" width="12" height="12" rx="2" />
    <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
  </I>
);
export const IconLink = (p: P) => (
  <I {...p}>
    <path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1" />
    <path d="M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1" />
  </I>
);
export const IconPointer = (p: P) => (
  <I {...p}>
    <path d="M6 3l12 9-5.5 1 3 6.5-2.5 1.2-3-6.5L6 18z" />
  </I>
);
export const IconBlade = (p: P) => (
  <I {...p}>
    <path d="M12 3v18" />
    <path d="M9 6l3 3 3-3" />
    <rect x="3" y="11" width="7" height="6" rx="1.2" />
    <rect x="14" y="11" width="7" height="6" rx="1.2" />
  </I>
);
export const IconSkim = (p: P) => (
  <I {...p}>
    <rect x="3" y="5" width="18" height="10" rx="2" />
    <path d="M12 3v18" strokeDasharray="2 2" />
    <path d="M9 19l3 2 3-2" />
  </I>
);
export const IconMagnet = (p: P) => (
  <I {...p}>
    <path d="M6 4v8a6 6 0 0 0 12 0V4" />
    <path d="M6 8h4M14 8h4M10 4v8a2 2 0 0 0 4 0V4" />
  </I>
);
export const IconZoomIn = (p: P) => (
  <I {...p}>
    <circle cx="11" cy="11" r="6" />
    <path d="M20 20l-4.5-4.5M11 8.5v5M8.5 11h5" />
  </I>
);
export const IconZoomOut = (p: P) => (
  <I {...p}>
    <circle cx="11" cy="11" r="6" />
    <path d="M20 20l-4.5-4.5M8.5 11h5" />
  </I>
);
export const IconFit = (p: P) => (
  <I {...p}>
    <path d="M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4" />
  </I>
);
export const IconLock = (p: P) => (
  <I {...p}>
    <rect x="5" y="11" width="14" height="9" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </I>
);
export const IconUnlock = (p: P) => (
  <I {...p}>
    <rect x="5" y="11" width="14" height="9" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 7.5-2" />
  </I>
);
export const IconEye = (p: P) => (
  <I {...p}>
    <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
    <circle cx="12" cy="12" r="3" />
  </I>
);
export const IconEyeOff = (p: P) => (
  <I {...p}>
    <path d="M4 4l16 16M10 6c.6-.1 1.3-.2 2-.2 6 0 9.5 6.4 9.5 6.4a17 17 0 0 1-2.7 3.4M6.6 7.6A16 16 0 0 0 2.5 12S6 18.5 12 18.5c1.6 0 3-.4 4.2-1" />
  </I>
);
export const IconVolume = (p: P) => (
  <I {...p}>
    <path d="M4 10v4h4l5 4V6L8 10z" />
    <path d="M16.5 9a4 4 0 0 1 0 6M19 6.5a7.5 7.5 0 0 1 0 11" />
  </I>
);
export const IconMute = (p: P) => (
  <I {...p}>
    <path d="M4 10v4h4l5 4V6L8 10z" />
    <path d="M17 10l4 4M21 10l-4 4" />
  </I>
);
export const IconPlus = (p: P) => (
  <I {...p}>
    <path d="M12 5v14M5 12h14" />
  </I>
);
export const IconUpload = (p: P) => (
  <I {...p}>
    <path d="M12 16V4M7 9l5-5 5 5M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
  </I>
);
export const IconExport = (p: P) => (
  <I {...p}>
    <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
  </I>
);
/** A box with an arrow out of it, for the share sheet. */
export const IconShare = (p: P) => (
  <I {...p}>
    <path d="M12 3v12M8 7l4-4 4 4M6 11H5v9h14v-9h-1" />
  </I>
);
/** A phone-and-arrow mark for installing Clipora as an app. */
export const IconInstall = (p: P) => (
  <I {...p}>
    <rect x="6" y="2.5" width="12" height="19" rx="2.5" />
    <path d="M12 7v7M9 11.5l3 3 3-3M10 18.5h4" />
  </I>
);
export const IconFullscreen = (p: P) => (
  <I {...p}>
    <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
  </I>
);
export const IconGrid = (p: P) => (
  <I {...p}>
    <rect x="4" y="4" width="16" height="16" rx="2" />
    <path d="M9.3 4v16M14.7 4v16M4 9.3h16M4 14.7h16" />
  </I>
);
export const IconCamera = (p: P) => (
  <I {...p}>
    <path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2.2l1.4-2h5.8l1.4 2h2.2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z" />
    <circle cx="12" cy="12.8" r="3.4" />
  </I>
);
export const IconChevronDown = (p: P) => (
  <I {...p}>
    <path d="M6 9l6 6 6-6" />
  </I>
);
export const IconBack = (p: P) => (
  <I {...p}>
    <path d="M15 5l-7 7 7 7" />
  </I>
);
export const IconMore = (p: P) => (
  <I {...p}>
    <circle cx="6" cy="12" r="1.2" fill="currentColor" />
    <circle cx="12" cy="12" r="1.2" fill="currentColor" />
    <circle cx="18" cy="12" r="1.2" fill="currentColor" />
  </I>
);
export const IconClose = (p: P) => (
  <I {...p}>
    <path d="M6 6l12 12M18 6L6 18" />
  </I>
);
export const IconVideoTrack = (p: P) => (
  <I {...p}>
    <rect x="3" y="6" width="18" height="12" rx="2" />
    <path d="M7 6v12M17 6v12" />
  </I>
);
export const IconLayers = (p: P) => (
  <I {...p}>
    <path d="M12 4l9 5-9 5-9-5z" />
    <path d="M3 14l9 5 9-5" />
  </I>
);
export const IconCheck = (p: P) => (
  <I {...p}>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </I>
);
/** A project file: a box with a down arrow. */
export const IconPackage = (p: P) => (
  <I {...p}>
    <path d="M4 8l8-4 8 4v8l-8 4-8-4z M4 8l8 4 8-4 M12 12v8" />
  </I>
);
export const IconCloud = (p: P) => (
  <I {...p}>
    <path d="M7 18h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 9.5 4.3 4.3 0 0 0 7 18z" />
  </I>
);
export const IconSparkle = IconEffects;
export const IconSpeed = (p: P) => (
  <I {...p}>
    <path d="M4.5 17a8 8 0 1 1 15 0" />
    <path d="M12 13.5l4-4.5" />
    <circle cx="12" cy="14" r="1.2" fill="currentColor" stroke="none" />
  </I>
);
export const IconMic = (p: P) => (
  <I {...p}>
    <rect x="9" y="3.5" width="6" height="11" rx="3" />
    <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5M9 20.5h6" />
  </I>
);
/** A small flag on a pole: a beat mark. */
export const IconBeat = (p: P) => (
  <I {...p}>
    <path d="M6 20.5V4" />
    <path d="M6 4.5h10l-2.5 3.5L16 11.5H6" />
    <circle cx="6" cy="20.5" r="1.4" fill="currentColor" stroke="none" />
  </I>
);
/** Clips cut on beat flags: beat sync. */
export const IconBeatSync = (p: P) => (
  <I {...p}>
    <path d="M3 4.5v15M11 4.5v15M19 4.5v15" strokeDasharray="1.5 2" />
    <rect x="3" y="12" width="8" height="6.5" rx="1.2" />
    <rect x="11" y="12" width="8" height="6.5" rx="1.2" />
    <path d="M3 4.5h4l-1.2 1.6L7 7.7H3M11 4.5h4l-1.2 1.6L15 7.7h-4M19 4.5h3l-1 1.6 1 1.6h-3" />
  </I>
);
/** A film frame with its sound wave splitting off below. */
export const IconSeparate = (p: P) => (
  <I {...p}>
    <rect x="3.5" y="3.5" width="17" height="8" rx="1.5" />
    <path d="M3.5 17.5h2l1.5-2.5 2 5 2-6 2 6 2-5 1.5 2.5h2" />
  </I>
);
export const IconDeleteLeft = (p: P) => (
  <I {...p}>
    <path d="M14 3v18" strokeDasharray="2 2.5" />
    <rect x="3" y="7" width="9" height="10" rx="1.5" />
    <path d="M5.5 9.5l4 5M9.5 9.5l-4 5" />
    <rect x="16" y="7" width="5" height="10" rx="1.5" />
  </I>
);
export const IconDeleteRight = (p: P) => (
  <I {...p}>
    <path d="M10 3v18" strokeDasharray="2 2.5" />
    <rect x="3" y="7" width="5" height="10" rx="1.5" />
    <rect x="12" y="7" width="9" height="10" rx="1.5" />
    <path d="M14.5 9.5l4 5M18.5 9.5l-4 5" />
  </I>
);
export const IconFreeze = (p: P) => (
  <I {...p}>
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <path d="M12 8v8M8.5 10l7 4M15.5 10l-7 4" />
  </I>
);
export const IconReverse = (p: P) => (
  <I {...p}>
    <path d="M4 12a8 8 0 1 0 2.3-5.6" />
    <path d="M4 4v4h4" />
    <path d="M14 9l-4 3 4 3z" />
  </I>
);
export const IconMarker = (p: P) => (
  <I {...p}>
    <path d="M7 21V4h10l-2.5 4L17 12H7" />
  </I>
);
export const IconMainMagnet = (p: P) => (
  <I {...p}>
    <path d="M7 3v6a5 5 0 0 0 10 0V3" />
    <path d="M7 6h3M14 6h3M10 3v6a2 2 0 0 0 4 0V3" />
    <rect x="3" y="17" width="8" height="4" rx="1" />
    <rect x="13" y="17" width="8" height="4" rx="1" />
  </I>
);
export const IconPaste = (p: P) => (
  <I {...p}>
    <rect x="5" y="4" width="14" height="17" rx="2" />
    <path d="M9 4V3h6v1M9 10h6M9 14h6" />
  </I>
);
export const IconCrop = (p: P) => (
  <I {...p}>
    <path d="M6 2v14a2 2 0 0 0 2 2h14" />
    <path d="M2 6h14a2 2 0 0 1 2 2v14" />
  </I>
);
export const IconMirror = (p: P) => (
  <I {...p}>
    <path d="M12 3v18" strokeDasharray="2 2.5" />
    <path d="M9 7L4 17h5z" />
    <path d="M15 7l5 10h-5z" />
  </I>
);
export const IconFlipV = (p: P) => (
  <I {...p}>
    <path d="M3 12h18" strokeDasharray="2 2.5" />
    <path d="M7 9L17 4v5z" />
    <path d="M7 15l10 5v-5z" />
  </I>
);
export const IconRotate = (p: P) => (
  <I {...p}>
    <path d="M20 12a8 8 0 1 1-2.3-5.6" />
    <path d="M20 4v4h-4" />
    <rect x="9" y="10" width="6" height="6" rx="1" />
  </I>
);
export const IconSettings = (p: P) => (
  <I {...p}>
    <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" />
    <circle cx="16" cy="6" r="2" />
    <circle cx="10" cy="12" r="2" />
    <circle cx="18" cy="18" r="2" />
  </I>
);
export const IconKeyboard = (p: P) => (
  <I {...p}>
    <rect x="3" y="6" width="18" height="12" rx="2" />
    <path d="M7 10h.01M11 10h.01M15 10h.01M7 14h10" />
  </I>
);
export const IconLayout = (p: P) => (
  <I {...p}>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M12 4v16M12 12h9" />
  </I>
);

export const IconReplace = (p: P) => (
  <I {...p}>
    <rect x="3" y="5" width="10" height="9" rx="2" />
    <path d="M17 10h2a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2v-1" />
    <path d="M15 4l2 2-2 2" />
    <path d="M10 2.5h5a2 2 0 0 1 2 2V6" />
  </I>
);

export const IconTemplate = (p: P) => (
  <I {...p}>
    <rect x="3" y="3" width="18" height="18" rx="3" />
    <path d="M3 9h18M9 9v12" />
  </I>
);
/** Several clips stacked in one: a compound clip. */
export const IconCompound = (p: P) => (
  <I {...p}>
    <rect x="3" y="4" width="18" height="16" rx="2.5" />
    <path d="M7 9h7M7 12.5h10M7 16h5" />
  </I>
);
/** Pulls a compound clip's contents apart. */
export const IconUncompound = (p: P) => (
  <I {...p}>
    <rect x="3" y="3" width="11" height="7" rx="1.5" />
    <rect x="10" y="14" width="11" height="7" rx="1.5" />
    <path d="M17 6h3v4M7 18H4v-4" />
  </I>
);
export const IconChevronLeft = (p: P) => (
  <I {...p}>
    <path d="M15 6l-6 6 6 6" />
  </I>
);
export const IconChevronRight = (p: P) => (
  <I {...p}>
    <path d="M9 6l6 6-6 6" />
  </I>
);

export const IconLayerUp = (p: P) => (
  <I {...p}>
    <rect x="3" y="14" width="18" height="6" rx="1.5" />
    <rect x="7" y="4" width="10" height="6" rx="1.5" />
    <path d="M12 14v-2M10 11.5l2-2 2 2" />
  </I>
);

export const IconLayerDown = (p: P) => (
  <I {...p}>
    <rect x="3" y="14" width="18" height="6" rx="1.5" />
    <rect x="7" y="4" width="10" height="6" rx="1.5" />
    <path d="M12 10v2.5M10 11l2 2 2-2" />
  </I>
);
