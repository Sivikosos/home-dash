import type { WallRoom } from '../../api.ts';

export type MusicView =
  | { kind: 'unknown' }
  | { kind: 'idle' }
  | {
    kind: 'player';
    entityId: string;
    title: string;
    by: string;
    rooms: string;
    state: 'playing' | 'paused';
  };

function rank(room: WallRoom, shown: string | null): number {
  const paused = room.id === shown ? 4 : 8;
  return (room.state === 'Playing' ? 0 : paused) + (room.title.trim() ? 0 : 1);
}

export function musicCard(rooms: WallRoom[] | null | undefined, shown: string | null = null): MusicView {
  if (!rooms) return { kind: 'unknown' };
  const players = rooms.filter((r) => r.state === 'Playing' || r.state === 'Paused').sort((a, b) => rank(a, shown) - rank(b, shown));
  const player = players[0];
  if (!player) return { kind: 'idle' };
  const title = player.title.trim();
  const state = player.state === 'Playing' ? 'playing' : 'paused';
  const roomNames = player.group_names.length > 0 ? player.group_names.join(' + ') : player.name;
  return {
    kind: 'player',
    entityId: player.id,
    title: title || roomNames,
    by: player.artist.trim() || (title ? player.name : state === 'playing' ? 'Playing' : 'Paused'),
    rooms: roomNames,
    state,
  };
}
