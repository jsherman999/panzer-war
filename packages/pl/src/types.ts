import type { Hex, HexKey } from '@panzerwar/hex';
import type { Side } from './data';
import type { MapData } from './map';

export type Phase = 'combat' | 'movement' | 'assault';
export const PHASES: readonly Phase[] = ['combat', 'movement', 'assault'];

export interface Unit {
  id: string;
  side: Side;
  type: string;
  hex: Hex;
  /** Inverted: may not fire, move or load until its owner's segment ends. */
  dispersed: boolean;
  /** Has used its attack strength this segment (may not move). */
  fired: boolean;
  moved: boolean;
  /** Was loaded/unloaded/carried this segment (may not close assault). */
  rode: boolean;
  /** Remaining movement points this segment. */
  mp: number;
  /** Carrier unit id if being transported. */
  loadedOn?: string;
  /** Marker: fired while in an enemy unit's LOS. */
  spotted: boolean;
}

export interface IndirectOrder {
  unitIds: string[];
  target: Hex;
}

export interface Objective {
  hex: HexKey;
  vp: number;
  owner: Side | null;
}

export interface GameEvent {
  kind: 'direct' | 'indirect' | 'overrun' | 'cat' | 'mine' | 'move' | 'info' | 'turn' | 'end';
  side: Side;
  text: string;
  hex?: Hex;
  from?: Hex;
  roll?: number;
  result?: string;
}

export interface GameState {
  scenarioId: string;
  name: string;
  turn: number;
  maxTurns: number;
  first: Side;
  active: Side;
  phase: Phase;
  map: MapData;
  units: Unit[];
  wrecks: Record<HexKey, number>;
  mines: Record<HexKey, Side>;
  objectives: Objective[];
  /** Orders written last segment, executable now (per owner). */
  orders: Record<Side, IndirectOrder[]>;
  /** Orders written this segment, executable next segment. */
  pending: Record<Side, IndirectOrder[]>;
  /** Hexes already close-assaulted / overrun this segment. */
  assaulted: HexKey[];
  /** Kill points scored (by the scoring side). */
  vp: Record<Side, number>;
  roles: Record<Side, 'attack' | 'defend'>;
  rng: number;
  log: GameEvent[];
  winner: Side | 'draw' | null;
  nextId: number;
}

export type Action =
  | { t: 'move'; unitId: string; path: Hex[] }
  | { t: 'load'; unitId: string; carrierId: string }
  | { t: 'unload'; carrierId: string }
  | { t: 'fire'; unitIds: string[]; target: Hex; targetIds?: string[] }
  | { t: 'orderIF'; unitIds: string[]; target: Hex }
  | { t: 'cancelOrder'; unitId: string }
  | { t: 'fireIF'; target: Hex }
  | { t: 'overrun'; unitIds: string[]; target: Hex }
  | { t: 'cat'; unitIds: string[]; target: Hex }
  | { t: 'endPhase' };

export type Result = { ok: true; state: GameState; events: GameEvent[] } | { ok: false; error: string };
