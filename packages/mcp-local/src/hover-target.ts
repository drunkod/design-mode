import { z } from 'zod';

const status = z.enum(['not_enabled', 'inactive', 'no_hover', 'stale', 'unavailable']);
const element = z.object({
  status: z.literal('hovered'),
  tag: z.string().regex(/^[a-z][a-z0-9]{0,20}$/),
  selector: z.string().max(512).regex(/^:root(?: > :nth-child\([1-9]\d{0,5}\)){1,24}$/),
  ageMs: z.number().int().min(0).max(15_000),
}).strict();

export const hoverResultSchema = z.union([element, z.object({ status }).strict()]);
export const hoverOutput = {
  status: z.enum(['hovered', ...status.options]),
  tag: element.shape.tag.optional(),
  selector: element.shape.selector.optional(),
  ageMs: element.shape.ageMs.optional(),
};
