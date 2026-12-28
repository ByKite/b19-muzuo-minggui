import type { Point2D } from '../../types';
import type { GroundPlaneContext, Quad } from './imageOps';
import { detectDoorJambSpan } from './passageDoorway';
import { detectConvergingPassageSpan } from './passageStair';
import { detectCorridorSpan } from './passageCorridor';
export type { GroundPlaneContext, Quad, Roi } from './imageOps';
export { detectReferenceQuadDeep, snapQuadInRoi, type QuadDetectorDeps } from './refDetector';
export { detectPassageSpanDeep as autoDetectPassageSpanDeep };

export type PassageSceneHint = 'DOORWAY' | 'ELEVATOR' | 'L_CORRIDOR' | 'T_JUNCTION' | 'STAIR';

export interface PassageSpanResult {
  readonly segment: readonly [Point2D, Point2D];
  readonly spanCm: number;
  readonly leftSlope: number;
  readonly rightSlope: number;
  readonly kind?: 'jamb' | 'passage';
}

export function detectPassageSpanDeep(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  refQuad: Quad,
  measureSpanCm: (segment: readonly [Point2D, Point2D]) => number | null,
  sceneHint: PassageSceneHint = 'DOORWAY',
  groundCtx?: GroundPlaneContext | null,
): PassageSpanResult | null {
  if (width < 80 || height < 80 || rgba.length < width * height * 4) return null;
  if (sceneHint === 'ELEVATOR') {
    return detectDoorJambSpan(rgba, width, height, refQuad, measureSpanCm, groundCtx, 'ELEVATOR');
  }
  if (sceneHint === 'DOORWAY') {
    return (
      detectDoorJambSpan(rgba, width, height, refQuad, measureSpanCm, groundCtx, 'DOORWAY') ??
      detectConvergingPassageSpan(rgba, width, height, refQuad, measureSpanCm, groundCtx)
    );
  }
  if (sceneHint === 'L_CORRIDOR' || sceneHint === 'T_JUNCTION') {
    return (
      detectCorridorSpan(rgba, width, height, refQuad, measureSpanCm, groundCtx, sceneHint) ??
      detectConvergingPassageSpan(rgba, width, height, refQuad, measureSpanCm, groundCtx)
    );
  }
  return detectConvergingPassageSpan(rgba, width, height, refQuad, measureSpanCm, groundCtx);
}
