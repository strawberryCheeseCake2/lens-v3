import { useState } from 'react';
import SketchFrame from './SketchFrame.jsx';
import { Elapsed } from './Jobs.jsx';

export default function MiniPreview({ presetName, output, generatingJob, onOpen, onGenerate, canGenerate, onLens }) {
  const [open, setOpen] = useState(true);
  return (
    <div className={`mini ${open ? '' : 'collapsed'}`}>
      <div className="mini-head">
        <span className="mini-title">Output · {presetName}</span>
        {onLens && (
          <button className="ghost" onClick={onLens} title="Open the lens: look into the logic behind something and reshape it">
            ◎
          </button>
        )}
        {output && (
          <button className="ghost" onClick={onOpen} title="Open the Output panel">
            ⤢
          </button>
        )}
        <button className="ghost" onClick={() => setOpen((v) => !v)} title={open ? 'Collapse' : 'Expand'}>
          {open ? '–' : '+'}
        </button>
      </div>
      {open && (
        <div className="mini-stage">
          {output ? (
            <SketchFrame code={output.code} className="mini-frame" title="output preview" />
          ) : (
            <div className="mini-empty">
              {generatingJob ? null : (
                <button className="primary accent" onClick={onGenerate} disabled={!canGenerate}>
                  Generate
                </button>
              )}
            </div>
          )}
          {generatingJob && (
            <div className="mini-busy">
              generating… <Elapsed since={generatingJob.started} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
