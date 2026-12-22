import { useEffect, useState } from 'react';
import { useEditor } from '../state/editor';
import { closeProject, renameProject, useApp } from '../state/actions';
import { Logo, IconBack, IconCheck, IconExport, IconKeyboard, IconPackage, IconSettings } from './icons';
import { saveProjectFile } from '../state/projectFile';
import { useKeymapVersion, withKeys } from './shortcuts';
import { openSettings } from './SettingsDialog';
import { OfflinePill } from './OfflinePanel';

export function TopBar({ onExport, onShortcuts }: { onExport: () => void; onShortcuts: () => void }) {
  useKeymapVersion(); // tooltips show the person's own keys
  const name = useEditor((s) => s.project.name);
  const storageOk = useApp((s) => s.storageOk);
  const [val, setVal] = useState(name);
  useEffect(() => setVal(name), [name]);
  return (
    <header className="topbar">
      <button className="brand" onClick={() => void closeProject()} title="Back to projects" aria-label="Back to projects">
        <IconBack size={16} />
        <Logo size={24} />
        Clipora
      </button>
      <input
        className="project-name"
        aria-label="Project name"
        value={val}
        onChange={(e) => setVal(e.target.value)}
        onBlur={() => val !== name && void renameProject(val)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') {
            setVal(name);
            (e.target as HTMLInputElement).blur();
          }
        }}
      />
      <span className="save-state" title="Projects save in this browser as you edit">
        {storageOk ? (
          <>
            <IconCheck size={14} /> Saved
          </>
        ) : (
          <span style={{ color: 'var(--warn)' }}>Not saved: this browser blocked storage</span>
        )}
      </span>
      <OfflinePill />
      <div className="grow" />
      <button
        className="icon-btn"
        aria-label="Save project file"
        title="Save project file: the project and all its media in one .clipora file, to open on another computer"
        onClick={() => void saveProjectFile()}
      >
        <IconPackage size={18} />
      </button>
      <button className="icon-btn" aria-label="Settings" title={withKeys('Settings', 'settings')} onClick={openSettings}>
        <IconSettings size={18} />
      </button>
      <button className="icon-btn" aria-label="Keyboard shortcuts" title={withKeys('Keyboard shortcuts', 'sheet')} onClick={onShortcuts}>
        <IconKeyboard size={18} />
      </button>
      <button className="btn primary" onClick={onExport} title={withKeys('Export', 'export')}>
        <IconExport size={16} /> Export
      </button>
    </header>
  );
}
