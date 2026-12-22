import { FACE_FPS, facePoint, type Clip } from '@clipora/core';
import { useEffect, useState } from 'react';
import { getMedia } from '../media/library';
import { closeVideo, openVideo } from '../media/derive';
import { seekExact } from '../export/encode';

export interface FoundPerson {
  id: number;
  frame: number;
  face: Float32Array;
}

/** Small pictures of each person's face, made once per media file and person. */
const thumbs = new Map<string, string>();

/** The face's box in shares of the picture, with room round it. */
function faceBox(f: Float32Array): { x: number; y: number; w: number; h: number } {
  const pts = (['cheekLeft', 'cheekRight', 'forehead', 'chin'] as const).map((p) => facePoint(f, p));
  const x0 = Math.min(...pts.map((p) => p[0]));
  const x1 = Math.max(...pts.map((p) => p[0]));
  const y0 = Math.min(...pts.map((p) => p[1]));
  const y1 = Math.max(...pts.map((p) => p[1]));
  const pad = Math.max(x1 - x0, y1 - y0) * 0.3;
  return { x: x0 - pad, y: y0 - pad, w: x1 - x0 + pad * 2, h: y1 - y0 + pad * 2 };
}

function draw(src: CanvasImageSource, w: number, h: number, f: Float32Array): string {
  const b = faceBox(f);
  const cv = document.createElement('canvas');
  cv.width = 56;
  cv.height = 56;
  const g = cv.getContext('2d')!;
  const side = Math.max(b.w * w, b.h * h);
  g.drawImage(src, (b.x + b.w / 2) * w - side / 2, (b.y + b.h / 2) * h - side / 2, side, side, 0, 0, 56, 56);
  return cv.toDataURL('image/jpeg', 0.8);
}

function usePeopleThumbs(c: Clip, people: FoundPerson[]): Record<number, string> {
  const [map, setMap] = useState<Record<number, string>>({});
  const key = people.map((p) => `${p.id}:${p.frame}`).join(',');
  useEffect(() => {
    let off = false;
    const m = getMedia(c.mediaId);
    if (!m || !c.mediaId) return;
    const mediaId = c.mediaId;
    void (async () => {
      const out: Record<number, string> = {};
      const todo = people.filter((p) => {
        const hit = thumbs.get(`${mediaId}:${p.id}:${p.frame}`);
        if (hit) out[p.id] = hit;
        return !hit;
      });
      if (todo.length) {
        try {
          if (c.kind === 'image' && m.image) {
            for (const p of todo) out[p.id] = draw(m.image, m.image.width, m.image.height, p.face);
          } else if (c.kind === 'video') {
            const v = await openVideo(m.url);
            try {
              for (const p of todo) {
                if (off) break;
                await seekExact(v, Math.min(p.frame / FACE_FPS, Math.max(0, v.duration - 0.001)));
                out[p.id] = draw(v, v.videoWidth, v.videoHeight, p.face);
              }
            } finally {
              closeVideo(v);
            }
          }
        } catch {
          /* the names alone are shown */
        }
        for (const p of todo) if (out[p.id]) thumbs.set(`${mediaId}:${p.id}:${p.frame}`, out[p.id]!);
      }
      if (!off) setMap(out);
    })();
    return () => {
      off = true;
    };
  }, [c.mediaId, c.kind, key]); // eslint-disable-line react-hooks/exhaustive-deps
  return map;
}

/** Everyone, or one of the people found in the clip, each shown by their face. */
export function PeoplePicker({ c, people, value, onChange }: { c: Clip; people: FoundPerson[]; value: number | null; onChange: (id: number | null) => void }) {
  const pics = usePeopleThumbs(c, people);
  return (
    <div className="people-pick" role="radiogroup" aria-label="Who to retouch">
      <button type="button" role="radio" aria-checked={value === null} className={'person-chip everyone' + (value === null ? ' on' : '')} onClick={() => onChange(null)}>
        <span className="person-face">All</span>
        Everyone
      </button>
      {people.map((p) => {
        const own = !!c.retouchPeople?.[String(p.id)];
        return (
          <button
            key={p.id}
            type="button"
            role="radio"
            aria-checked={value === p.id}
            className={'person-chip' + (value === p.id ? ' on' : '')}
            data-person={p.id}
            onClick={() => onChange(p.id)}
            title={own ? `Person ${p.id}: their own settings` : `Person ${p.id}: everyone's settings`}
          >
            <span className="person-face">{pics[p.id] ? <img src={pics[p.id]} alt="" /> : p.id}</span>
            Person {p.id}
            {own && <span className="person-own" aria-label="has their own settings" />}
          </button>
        );
      })}
    </div>
  );
}
