/**
 * Shared adapter utilities.
 *
 * Phase 1 only needs the content-script entry points to exist so the build can
 * emit one self-contained IIFE bundle per platform. Platform DOM logic lands in
 * later phases (see the TODOs).
 */

export type AdapterPlatform = 'youtube' | 'google' | 'x' | 'reddit' | 'facebook' | 'linkedin';

type SlopShieldScope = typeof globalThis & {
  __slopshieldAdapters?: Set<string>;
};

export function startAdapter(platform: AdapterPlatform): void {
  // TODO(phase-2): YouTube AiSList matching (M2-T2) and Google AI Overview (M2-T3).
  // TODO(phase-3): X/Reddit (M3-T5, M3-T6), Google result images (M3-T7),
  //                Facebook/LinkedIn (M3-T9).
  //
  // The marker lives in the content-script isolated world only. It touches no
  // page DOM and performs no network access.
  const scope = globalThis as SlopShieldScope;
  (scope.__slopshieldAdapters ??= new Set<string>()).add(platform);
}
