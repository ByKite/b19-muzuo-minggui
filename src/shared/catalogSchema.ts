import { z } from 'zod';

export const text = z.string().max(4096);
export const id = z.string().trim().min(1).max(128);
export const revision = z.number().int().nonnegative();
export const role = z.enum(['OPS', 'LOGISTICS', 'CS', 'DESIGNER']);
export const part = z.enum(['TOP', 'LEGS', 'MAIN', 'FRAME', 'UPHOLSTERY', 'CARCASS', 'DOOR_PANEL', 'BACK_PANEL']);
export const construction = z.enum(['SOLID_WOOD', 'WOOD_VENEER', 'ENGINEERED_WOOD', 'WOOD_GRAIN_FILM',
  'LAMINATE', 'LEATHER_MIX', 'METAL', 'FABRIC', 'RATTAN', 'STONE', 'GLASS', 'UNKNOWN']);
export const species = z.enum(['OAK', 'WALNUT', 'ASH', 'SAPELE', 'IROKO', 'MERBAU', 'ALDER', 'CHERRY',
  'CARBONIZED_BOXWOOD', 'RECLAIMED_WOOD', 'OTHER', 'UNKNOWN']);
const size = z.number().finite().positive();
const dims = z.object({ lengthMm: size, widthMm: size, heightMm: size });
const variant = z.object({
  id, labelZh: text, dimensions: dims, diameterMm: size.nullish(), seatHeightMm: size.nullish(),
  materialLabelZh: text.optional(), construction: construction.optional(), species: species.optional(),
  priceCny: z.number().finite().nonnegative().nullish(), priceDisplayCn: text.optional(),
});
const flag = z.object({
  code: id, severity: z.enum(['BLOCK', 'WARN', 'INFO']), owner: role, field: id,
  messageZh: text, rawSnippet: text.optional(),
});

export const catalogFields = z.object({
  category: z.enum(['TABLE', 'CHAIR', 'STOOL', 'SIDE_TABLE', 'SOFA', 'BED', 'CABINET', 'ACCESSORY',
    'CUSTOM_DOOR', 'CUSTOM_CABINET']).optional(),
  seriesCode: id.optional(), seriesNameZh: text.optional(),
  shape: z.enum(['RECTANGULAR', 'ROUND', 'CYLINDRICAL']).optional(),
  diameterMm: size.nullish(), seatHeightMm: size.nullish(), colorsZh: z.array(text).max(128).optional(),
  finishNotesZh: text.optional(), isFeatured: z.boolean().optional(),
  sourceSlide: size.int().nullish(), sourcePrintedPage: text.nullish(),
  packagingStatus: z.enum(['VERIFIED', 'ESTIMATED_FROM_BARE', 'MISSING']).optional(),
  naturalDisclosureRequired: z.boolean().optional(), variants: z.array(variant).max(1000).optional(),
  activeVariantId: id.optional(), rawDimensionsText: text.optional(), rawMaterialText: text.optional(),
  rawPriceText: text.optional(), catalogAuditFlags: z.array(flag).max(128).optional(),
});

export const masterSchema = catalogFields.extend({
  sku: id, revision, designNameZh: text, designNameEn: text, muyeTier: z.enum(['净', '然', '野']),
  heroImage: text, spaceSceneZh: text, finished: dims, displayUnit: z.enum(['cm', 'mm']),
  materials: z.array(z.object({
    partId: part, partLabelZh: text, layer: z.enum(['WHOLE', 'SURFACE', 'CORE']),
    construction, species, singleSlab: z.boolean().nullable(),
    evidence: z.object({ id, sourceDoc: text, approvedBy: role }),
  })).min(1).max(32),
  detachablePartsZh: text, detachableLegs: z.boolean(),
  cartons: z.array(z.object({
    id, labelZh: text, labelEn: text, partIds: z.array(part).max(part.options.length),
    outerDimensions: dims.nullable(), weightKg: size.nullable(),
  })).max(100),
  careNotesZh: text, approval: z.enum(['DRAFT', 'APPROVED', 'RETURNED']), evidenceDoc: text,
}).refine(m => m.cartons.length > 0 || m.packagingStatus === 'MISSING', '缺少包装记录。');
