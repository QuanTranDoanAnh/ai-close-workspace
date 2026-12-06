import type { ModelPort } from '../../ports/model.port';
import { checkModelReadiness } from './model-readiness.adapter';
import type { ModelReadiness } from './model-readiness.adapter';
import type { OrchestrationConfig } from './orchestration.adapter';
import { OrchestrationModelAdapter } from './orchestration.adapter';
import { ReplayModelAdapter } from './replay.adapter';

/**
 * The model adapters a run can use. `live` is a factory, called only when the run is not scripted (AC-16); a ready
 * port is accepted as well (the F-05 tests pass one that must never be called).
 */
export interface ModelAdapters {
  replay: ModelPort;
  live?: (() => ModelPort) | ModelPort;
  /** Readiness check of a live run, asked before the run is created (F-11 Q9); absent when nothing can be asked. */
  ready?: () => Promise<ModelReadiness>;
}

/** Where the live adapter sends its calls: the hub configuration, and a destination that replaces the binding (mock). */
export interface LiveModelTarget {
  config: OrchestrationConfig;
  destination?: { url: string };
}

/**
 * The adapters of a normal run: replay from the stored storyline responses; live on the hub when it is configured.
 * The readiness check is set only when a model service address is configured (F-11 decision 6, option a).
 */
export function defaultModelAdapters(hub?: LiveModelTarget): ModelAdapters {
  const replay = new ReplayModelAdapter();
  if (hub === undefined) {
    return { replay };
  }
  const live = (): ModelPort => new OrchestrationModelAdapter(hub.config, hub.destination);
  const { destination } = hub;
  return destination === undefined
    ? { replay, live }
    : { replay, live, ready: () => checkModelReadiness({ config: hub.config, destination }) };
}

/** Supplies the model port: scripted runs replay and never touch the live factory (AD-07); others use the live adapter. */
export function bindModelPort(scripted: boolean, adapters: ModelAdapters): ModelPort {
  if (scripted) {
    return adapters.replay;
  }
  if (adapters.live === undefined) {
    throw new Error('Live model access is not available: no live model adapter is configured. Run the demo with SCRIPTED=true.');
  }
  return typeof adapters.live === 'function' ? adapters.live() : adapters.live;
}
