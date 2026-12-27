import type {
  CandidateCategory,
  OverridesStore,
  TargetCategory,
} from '../storage/types';

export type DetectionLayer = 'override' | 'site-rule' | 'heuristic';

export interface DetectionCandidate {
  element: Element;
  category: CandidateCategory;
  score: number;
  layer: DetectionLayer;
  reasons: string[];
}

export interface DetectionResult {
  matched: boolean;
  element: Element | null;
  category: CandidateCategory | null;
  layer: DetectionLayer | null;
  score: number;
  pendingOverride?: boolean;
  rejectedReasons: string[];
}

export interface SiteRule {
  id: string;
  hostMatches: (hostname: string) => boolean;
  category: TargetCategory;
  selectors: readonly string[];
}

export interface DetectOptions {
  doc: Document;
  win: Window;
  hostname: string;
  overrides: OverridesStore;
  targetCategories?: readonly TargetCategory[];
  waitForOverride?: boolean;
}
