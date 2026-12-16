import { Sweep } from '../Sweep';
import { WidthTable } from '../WidthTable';

export function ToolsSlot() {
  return (
    <section className="tools" aria-label="Sweep and width table">
      <div className="panel"><Sweep /></div>
      <div className="panel"><WidthTable /></div>
    </section>
  );
}
