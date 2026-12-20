export type HoverTargetResult =
  | { status: 'hovered'; tag: string; selector: string; ageMs: number }
  | { status: 'not_enabled' | 'inactive' | 'no_hover' | 'stale' | 'unavailable' };
