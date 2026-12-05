import type { ModelPort } from '../../ports/model.port';
import { ReplayModelAdapter } from './replay.adapter';

/** The model adapters a run can use. The live adapter arrives with F-10. */
export interface ModelAdapters {
  replay: ModelPort;
  live?: ModelPort;
}

/** The adapters of a normal run: replay from the stored storyline responses. */
export function defaultModelAdapters(): ModelAdapters {
  return { replay: new ReplayModelAdapter() };
}

/** Supplies the model port: scripted runs replay; otherwise the live adapter, which fails until F-10 installs one. */
export function bindModelPort(scripted: boolean, adapters: ModelAdapters): ModelPort {
  if (scripted) {
    return adapters.replay;
  }
  if (adapters.live === undefined) {
    throw new Error('Live model access is not available: no live model adapter is installed. Run the demo with SCRIPTED=true.');
  }
  return adapters.live;
}
