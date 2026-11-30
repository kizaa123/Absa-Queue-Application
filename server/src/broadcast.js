import { EventEmitter } from 'events';

export const hub = new EventEmitter();
hub.setMaxListeners(100);

export function publish(publicState, staffState) {
  hub.emit('update', publicState, staffState);
}
