import { useEditor } from '../state/editor';
import { useApp } from '../state/actions';
import { Home } from './Home';
import { Editor } from './Editor';
import { ConfirmHost, PromptHost } from './dialogs';
import { ClipMenuHost, PasteAttributesHost } from './ClipMenu';
import { Guarded, SmallScreenNotice } from './Safety';

function Toast() {
  const toast = useEditor((s) => s.toast);
  if (!toast) return null;
  return (
    <div className="toast" role="status" key={toast.id}>
      {toast.text}
    </div>
  );
}

function Busy() {
  const busy = useApp((s) => s.busy);
  if (!busy) return null;
  return (
    <div className="busy" role="status">
      <div className="spinner" /> {busy}…
    </div>
  );
}

export function App() {
  const screen = useApp((s) => s.screen);
  return (
    <>
      <Guarded>
        {screen === 'home' ? <Home /> : <Editor />}
        <ClipMenuHost />
        <PasteAttributesHost />
      </Guarded>
      <Toast />
      <Busy />
      <ConfirmHost />
      <PromptHost />
      <SmallScreenNotice />
    </>
  );
}
