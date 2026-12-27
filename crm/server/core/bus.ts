/** In-process events → pushed to browsers over Server-Sent Events. */
import { EventEmitter } from 'node:events';
export const bus = new EventEmitter();
bus.setMaxListeners(0);
export type BusEvent =
  | { type: 'record'; module: string; ids: number[]; by: number }
  | { type: 'notification'; userId: number; data: any }
  | { type: 'progress'; userId: number; data: any }
  | { type: 'meta' };
export const emit = (e: BusEvent) => { bus.emit('event', e); };
