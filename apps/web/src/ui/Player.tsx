import { changeRatio } from '../state/fitActions';
import { useCallback, useEffect, useRef, useState } from 'react';
import { RATIO_LIST, RATIOS, projectDuration, timecode, type Ratio } from '@clipora/core';
import { edit, getPlayhead, onPlayhead, useEditor } from '../state/editor';
import { player } from '../engine/player';
import { IconChevronDown, IconFullscreen, IconMeter, IconNextFrame, IconPause, IconPlay, IconPrevFrame } from './icons';
import { RatioShape, usePopup } from './controls';
import { CanvasOverlay } from './CanvasOverlay';
import { VoiceoverOverlay } from './Voiceover';
import { TemplateBar } from './Templates';
import { ProxyMenu } from './ProxyMenu';
import { GuidesMenu, GuidesOverlay, SaveFrameButton } from './Guides';
import { setMetersShown, SoundMeters, useMetersShown } from './SoundMeters';

export function Player() {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const tcRef = useRef<HTMLSpanElement>(null);
  const { width, height, fps, ratio } = useEditor((s) => s.project);
  const empty = useEditor((s) => s.project.clips.length === 0);
  const duration = useEditor((s) => projectDuration(s.project));
  const playing = useEditor((s) => s.playing);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [ratioOpen, setRatioOpen] = useState(false);
  const closeRatio = useCallback(() => setRatioOpen(false), []);
  const ratioRef = usePopup(ratioOpen, closeRatio);
  const meters = useMetersShown();

  useEffect(() => {
    const c = canvasRef.current!;
    player.attach(c);
    return () => player.detach(c);
  }, []);

  useEffect(() => {
    const el = stageRef.current!;
    const fit = () => {
      const r = el.getBoundingClientRect();
      const aw = r.width - 28;
      const ah = r.height - 28;
      const s = Math.min(aw / width, ah / height);
      const w = Math.max(10, Math.floor(width * s));
      setBox({ w, h: Math.max(10, Math.floor(height * s)) });
      player.setShownWidth(w);
      player.invalidate();
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [width, height]);

  useEffect(() => {
    const show = (t: number) => {
      if (tcRef.current) tcRef.current.textContent = timecode(t, fps);
    };
    show(getPlayhead());
    return onPlayhead(show);
  }, [fps]);

  const step = (frames: number) => {
    player.pause();
    player.seek(getPlayhead() + frames / fps);
  };

  return (
    <section className="panel" aria-label="Player">
      <div className="panel-head">Player</div>
      <div className="player-body">
      <div className="player-stage" ref={stageRef}>
        <div className="player-frame" style={{ width: box.w, height: box.h }}>
          <canvas ref={canvasRef} aria-label="Video preview" />
          {!empty && <GuidesOverlay />}
          {!empty && box.w > 10 && <CanvasOverlay width={box.w} />}
          <VoiceoverOverlay />
          {empty && (
            <div className="player-empty">
              <div>
                Import media and drag it onto the timeline.
                <br />
                Your video shows here.
              </div>
            </div>
          )}
        </div>
      </div>
      {meters && <SoundMeters />}
      </div>
      <TemplateBar />
      <div className="player-bar">
        <span className="timecode">
          <b ref={tcRef}>00:00:00</b> / {timecode(duration, fps)}
        </span>
        <div className="transport">
          <button className="icon-btn" aria-label="Previous frame" title="Previous frame (Left arrow)" onClick={() => step(-1)}>
            <IconPrevFrame size={16} />
          </button>
          <button
            className="play-btn"
            aria-label={playing ? 'Pause' : 'Play'}
            title={playing ? 'Pause (Space)' : 'Play (Space)'}
            onClick={() => player.toggle()}
          >
            {playing ? <IconPause size={16} /> : <IconPlay size={16} />}
          </button>
          <button className="icon-btn" aria-label="Next frame" title="Next frame (Right arrow)" onClick={() => step(1)}>
            <IconNextFrame size={16} />
          </button>
        </div>
        <div className="player-right">
          <button
            className={'icon-btn' + (meters ? ' on' : '')}
            aria-label="Sound level meters"
            aria-pressed={meters}
            title={meters ? 'Hide the sound level meters' : 'Show the sound level meters'}
            onClick={() => setMetersShown(!meters)}
          >
            <IconMeter size={16} />
          </button>
          <ProxyMenu />
          <GuidesMenu />
          <SaveFrameButton />
          <div style={{ position: 'relative' }}>
            <button className="ratio-btn" onClick={() => setRatioOpen((o) => !o)} aria-haspopup="menu" aria-expanded={ratioOpen}>
              <RatioShape w={width} h={height} size={12} /> {ratio} <IconChevronDown size={14} />
            </button>
            {ratioOpen && (
              <div className="menu" ref={ratioRef} role="menu" style={{ position: 'absolute', bottom: 32, right: 0, top: 'auto', left: 'auto' }}>
                {RATIO_LIST.map((r: Ratio) => (
                  <button
                    key={r}
                    role="menuitem"
                    onClick={() => {
                      changeRatio(r);
                      closeRatio();
                    }}
                  >
                    <RatioShape w={RATIOS[r][0]} h={RATIOS[r][1]} size={14} /> {r}
                    {r === ratio && <span style={{ marginLeft: 'auto', color: 'var(--accent)' }}>●</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
          <button
            className="icon-btn"
            aria-label="Full screen preview"
            title="Full screen"
            onClick={() => {
              const f = stageRef.current;
              if (document.fullscreenElement) void document.exitFullscreen();
              else void f?.requestFullscreen?.().catch(() => {});
            }}
          >
            <IconFullscreen size={16} />
          </button>
        </div>
      </div>
    </section>
  );
}
