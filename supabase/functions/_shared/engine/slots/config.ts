// A byte-for-byte copy of docs/acceptance/slots-2.0-config.json, kept here so that the Edge Function
// bundle contains it. tests/engine/slots.test.ts compares the two files. Never edit either of them.
import raw from './config.json' with { type: 'json' };

export type SlotSymbol =
  | 'sabre' | 'eagle' | 'envelope' | 'loaf' | 'trident' | 'mace' | 'patriot' | 'liberty' | 'A' | 'K' | 'Q' | 'J';

interface SlotConfig {
  rulesVersion: 'slots-2.0';
  symbols: SlotSymbol[];
  paytableLineBetMultipliers: Record<Exclude<SlotSymbol, 'eagle' | 'envelope'>, [number, number, number]>;
  lines: number[][];
  baseStrips: SlotSymbol[][];
  freeSpinStrips: SlotSymbol[][];
  features: {
    busDenominator: number;
    busReels: Array<1 | 2 | 3>;
    busConverts: SlotSymbol[];
    blackoutDenominator: number;
    lendLeaseDenominator: number;
    lendLeaseTable: Array<{ weight: number; multiplier: 2 | 3 | 5 }>;
    envelopeTable: Array<{ weight: number; betMultiplier: number }>;
    freeSpinAwards: Record<string, 8 | 12 | 20>;
    freeSpinMultiplier: 2;
    maxWinBetMultiplier: number;
  };
}

export const slotConfig = raw as unknown as SlotConfig;
