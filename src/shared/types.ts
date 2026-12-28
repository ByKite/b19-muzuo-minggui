/**
 * Shared isomorphic contract between:
 * - Deterministic Anti-Counterfeit, Geometry & Homography Photo-Calibration Engine (`src/shared/engine/`)
 * - Hono OpenDev AI Drafting / Vision Backend (`server/`)
 * - React Drawing -> Showroom B2B2C Frontend (`src/client/`)
 */

export type Market = 'CN' | 'SG' | 'TH' | 'MY';
export type Language = 'zh-CN' | 'en-SG' | 'th-TH' | 'ms-MY';
export type Role = 'DESIGNER' | 'OPS' | 'LOGISTICS' | 'CS';
export type ProductCategory = 'TABLE' | 'CHAIR' | 'STOOL' | 'SIDE_TABLE' | 'SOFA' | 'BED' | 'CABINET'
  | 'ACCESSORY' | 'CUSTOM_DOOR' | 'CUSTOM_CABINET';
export type ProductShape = 'RECTANGULAR' | 'ROUND' | 'CYLINDRICAL';
export type PackagingStatus = 'VERIFIED' | 'ESTIMATED_FROM_BARE' | 'MISSING';
export type PartId = 'TOP' | 'LEGS' | 'MAIN' | 'FRAME' | 'UPHOLSTERY' | 'CARCASS' | 'DOOR_PANEL' | 'BACK_PANEL';

export type Construction =
  | 'SOLID_WOOD'
  | 'WOOD_VENEER'
  | 'ENGINEERED_WOOD'
  | 'WOOD_GRAIN_FILM'
  | 'LAMINATE'
  | 'LEATHER_MIX'
  | 'FABRIC'
  | 'RATTAN'
  | 'STONE'
  | 'GLASS'
  | 'METAL'
  | 'UNKNOWN';

export type Species =
  | 'OAK'
  | 'WALNUT'
  | 'ASH'
  | 'SAPELE'
  | 'IROKO'
  | 'MERBAU'
  | 'ALDER'
  | 'CHERRY'
  | 'CARBONIZED_BOXWOOD'
  | 'RECLAIMED_WOOD'
  | 'OTHER'
  | 'UNKNOWN';

export interface DimensionsMm {
  readonly lengthMm: number;
  readonly widthMm: number;
  readonly heightMm: number;
}

export interface EvidenceRef {
  readonly id: string;
  readonly sourceDoc: string; // e.g. "设计稿 p.3" / "包装规范 v2"
  readonly approvedBy: Role;
}

export interface MaterialFact {
  readonly partId: PartId;
  readonly partLabelZh: string;
  readonly layer: 'WHOLE' | 'SURFACE' | 'CORE';
  readonly construction: Construction;
  readonly species: Species;
  readonly singleSlab: boolean | null;
  readonly evidence: EvidenceRef;
}

export interface CartonSpec {
  readonly id: string; // 'A' | 'B'
  readonly labelZh: string;
  readonly labelEn: string;
  readonly partIds: readonly PartId[];
  readonly outerDimensions: DimensionsMm | null;
  readonly weightKg: number | null;
}

export interface CatalogVariant {
  readonly id: string;
  readonly labelZh: string;
  readonly dimensions: DimensionsMm;
  readonly diameterMm?: number | null;
  readonly seatHeightMm?: number | null;
  readonly materialLabelZh?: string;
  readonly construction?: Construction;
  readonly species?: Species;
  readonly priceCny?: number | null;
  readonly priceDisplayCn?: string;
}

export interface CatalogAuditFlag {
  readonly code: string;
  readonly severity: 'BLOCK' | 'WARN' | 'INFO';
  readonly owner: Role;
  readonly field: string;
  readonly messageZh: string;
  readonly rawSnippet?: string;
}

export interface CatalogImportIssueItem {
  readonly sku: string;
  readonly nameZh: string;
  readonly nameEn: string;
  readonly seriesCode: string;
  readonly slideNumber?: number | null;
  readonly flag: CatalogAuditFlag;
}

export interface CatalogImportSummary {
  readonly sourceFormat: 'MUYE_FULL_CATALOG_JSON' | 'MUYE_SECTION_CSV' | 'B19_STANDARD_JSON' | 'SINGLE_MASTER_JSON';
  readonly sourceLabelZh: string;
  readonly importedCount: number;
  readonly skippedCount: number;
  readonly skippedReasons: readonly string[];
  readonly seriesCounts: Record<string, number>;
  readonly blockFlagCount: number;
  readonly warnFlagCount: number;
  readonly ambiguousSpeciesCount: number;
  readonly missingPackagingCount: number;
  readonly naturalDisclosureCount: number;
  readonly criticalFindings: readonly CatalogImportIssueItem[];
}

export interface CatalogImportResult {
  readonly masters: readonly FurnitureMaster[];
  readonly services: readonly RegionalService[];
  readonly listings: readonly MarketListing[];
  readonly summary: CatalogImportSummary;
}

export interface CatalogFields {
  readonly category?: ProductCategory;
  readonly seriesCode?: string;
  readonly seriesNameZh?: string;
  readonly shape?: ProductShape;
  readonly diameterMm?: number | null;
  readonly seatHeightMm?: number | null;
  readonly colorsZh?: readonly string[];
  readonly finishNotesZh?: string;
  readonly isFeatured?: boolean;
  readonly sourceSlide?: number | null;
  readonly sourcePrintedPage?: string | null;
  readonly packagingStatus?: PackagingStatus;
  readonly naturalDisclosureRequired?: boolean;
  readonly variants?: readonly CatalogVariant[];
  readonly activeVariantId?: string;
  readonly rawDimensionsText?: string;
  readonly rawMaterialText?: string;
  readonly rawPriceText?: string;
  readonly catalogAuditFlags?: readonly CatalogAuditFlag[];
}

/** Official Set 1: 家具主档 (Single Source of Truth) */
export interface FurnitureMaster extends CatalogFields {
  readonly sku: string;
  readonly revision: number;
  readonly designNameZh: string;
  readonly designNameEn: string;
  readonly muyeTier: '净' | '然' | '野';
  readonly heroImage: string;
  readonly spaceSceneZh: string;
  readonly finished: DimensionsMm;
  readonly displayUnit: 'cm' | 'mm';
  readonly materials: readonly MaterialFact[];
  readonly detachablePartsZh: string;
  readonly detachableLegs: boolean;
  readonly cartons: readonly CartonSpec[];
  readonly careNotesZh: string;
  readonly approval: 'DRAFT' | 'APPROVED' | 'RETURNED';
  readonly evidenceDoc: string;
}

export type VerificationState = 'VERIFIED' | 'PENDING' | 'REJECTED' | 'EXPIRED';
export type DeliveryPoint = 'ROOM_OF_CHOICE' | 'DOORSTEP' | 'DOWNSTAIRS' | 'PENDING_ZONE';
export type InstallationMode = 'INCLUDED' | 'PAID' | 'NONE' | 'UNKNOWN';

export interface ServiceZoneRule {
  readonly zoneId: string;
  readonly labelZh: string;
  readonly labelLocal: string;
  readonly coverage: 'COVERED' | 'SURCHARGE_PENDING' | 'EXCLUDED' | 'UNKNOWN';
  readonly verification: VerificationState;
  readonly freightMinor: number | null; // null = freight unknown (never free shipping!)
  readonly currency: 'CNY' | 'SGD' | 'THB' | 'MYR';
  readonly extraFeeKnown: boolean;
  readonly noteZh: string;
}

/** Official Set 2: 地区服务 */
export interface RegionalService {
  readonly ruleId: string;
  readonly sku: string;
  readonly market: Market;
  readonly revision: number;
  readonly coverageSummaryZh: string;
  readonly deliveryPoint: DeliveryPoint;
  readonly installation: InstallationMode;
  readonly verification: VerificationState;
  readonly afterSalesKnown: boolean;
  readonly priceDisplay: string;
  readonly zones: readonly ServiceZoneRule[];
  readonly adaptationReasonZh: string; // verify field: 说明内容调整的理由
}

export interface NormalizedBox {
  readonly x: number; // [0, 1]
  readonly y: number; // [0, 1]
  readonly w: number; // (0, 1]
  readonly h: number; // (0, 1]
}

export interface SpecImageAsset {
  readonly assetId: string;
  readonly revision: number;
  readonly labelZh: string;
  readonly observedCartonCount: number;
  readonly observedRawText: string;
  readonly observedDimensionText?: string;
  readonly conflictRegion: NormalizedBox | null;
  readonly source: 'SVG_LAYER' | 'OPENDEV_VISION' | 'LOCAL_PARSE';
}

export type ReviewState = 'DRAFT' | 'IN_REVIEW' | 'RETURNED' | 'RE_REVIEW' | 'APPROVED';

export interface ReviewStamp {
  readonly masterRevision: number;
  readonly serviceRevision: number;
  readonly listingRevision: number;
  readonly specAssetId: string;
  readonly specAssetRevision: number;
}

/** Official Set 3: 上架文案 */
export interface MarketListing {
  readonly pageId: string;
  readonly sku: string;
  readonly market: Market;
  readonly ruleId: string;
  readonly language: Language;
  readonly revision: number;
  readonly title: string;
  readonly specText: string;
  readonly purchaseHint: string;
  readonly sceneStory: string;
  readonly specImage: SpecImageAsset;
  readonly reviewState: ReviewState;
  readonly approvalStamp: ReviewStamp | null;
  readonly returnedTo: Role | null;
}

export type IssueCode =
  | 'LISTING_FIELD_EMPTY'
  | 'MAT_CONFLICT_SOLID_VS_VENEER'
  | 'MAT_UNSUPPORTED_CLAIM'
  | 'MAT_SPECIES_MISMATCH'
  | 'DIM_UNIT_SCALE_10'
  | 'DIM_UNIT_INCH_AS_CM'
  | 'DIM_PACKAGING_AS_FINISHED'
  | 'DIM_PACKAGING_AXIS_SUSPECTED'
  | 'DIM_VALUE_DRIFT'
  | 'DIM_UNIT_MISSING'
  | 'CARTON_TEXT_MISMATCH'
  | 'IMAGE_CARTON_CONFLICT'
  | 'SHIPPING_PROMISE_UNVERIFIED'
  | 'INSTALL_PROMISE_CONFLICT'
  | 'STALE_APPROVAL_STAMP'
  | 'MISSING_FREIGHT_OR_AFTERSALES';

export interface ValidationIssue {
  readonly id: string;
  readonly code: IssueCode;
  readonly ruleTag: string; // e.g. 'MAT-01', 'UNIT-02', 'PKG-03', 'EDGE-01', 'SHIP-04'
  readonly severity: 'BLOCK' | 'WARN' | 'INFO';
  readonly owner: Role;
  readonly market: Market;
  readonly field: 'title' | 'specText' | 'purchaseHint' | 'specImage' | 'service';
  readonly messageZh: string;
  readonly expectedText: string;
  readonly observedText: string;
  readonly highlightSpan?: readonly [number, number];
  readonly imageRegion?: NormalizedBox | null;
}

export interface MarketGateEvaluation {
  readonly market: Market;
  readonly publishAllowed: boolean;
  readonly freeShippingAllowed: boolean;
  readonly requiresZoneInquiry: boolean;
  readonly effectiveReviewState: ReviewState;
  readonly issues: readonly ValidationIssue[];
  readonly projectionDigest: string; // deterministic hash proving INV-02 Δ0 isolation
}

export interface WorkflowTicket {
  readonly ticketId: string;
  readonly sku: string;
  readonly market: Market;
  readonly createdAt: string;
  readonly fromRole: Role;
  readonly toRole: Role;
  readonly ruleTag: string;
  readonly summaryZh: string;
  readonly status: 'OPEN' | 'RESOLVED';
}

export interface BuyerFaqStats {
  readonly fitInquiries: number;
  readonly materialInquiries: number;
  readonly deliveryInquiries: number;
  readonly unresolvedLog: readonly {
    readonly id: string;
    readonly market: Market;
    readonly category: 'FIT' | 'MATERIAL' | 'DELIVERY';
    readonly questionZh: string;
    readonly owner: Role;
  }[];
}

/** Geometry Solver Contracts (Elevator 3D + L-Corridor 2D OBB/Analytic) */
export interface BuildingPathParams {
  readonly presetId: string;
  readonly presetLabelZh: string;
  readonly elevatorDoorWidthCm: number; // Dw, e.g. 85
  readonly elevatorDoorHeightCm: number; // Dh, e.g. 205
  readonly cabinWidthCm: number; // Cw, e.g. 145
  readonly cabinDepthCm: number; // Cd, e.g. 140
  readonly cabinHeightCm: number; // Ch, e.g. 220
  readonly corridorWidth1Cm: number; // W1, e.g. 95
  readonly corridorWidth2Cm: number; // W2, e.g. 95
  readonly roomDoorWidthCm: number; // e.g. 82
  readonly measurementUncertaintyCm: number; // ±e_s from photo calibration or 0 for exact preset
  readonly secondaryUncertaintyCm?: number; // ±e_d for secondary axis (cabin depth Cd or corridor W2)
}

export type Point2D = readonly [number, number];

export interface CorridorTurnEvaluation {
  readonly itemLabelZh: string;
  readonly lengthCm: number; // a
  readonly thicknessCm: number; // b
  readonly heightCm: number;
  readonly status: 'PASS' | 'TOUCH' | 'BLOCKED' | 'REVIEW';
  readonly criticalAngleDeg: number; // theta* (45° for W1==W2)
  readonly maxAllowedLengthCm: number; // L_max(W1, W2, b)
  readonly lengthMarginCm: number; // L_max - a
  readonly corridorWidthMarginCm: number; // m_W (or -Delta* when blocked)
  readonly firstCollisionAngleDeg: number | null;
  readonly poseAtAngle: {
    readonly angleDeg: number;
    readonly corners: readonly [Point2D, Point2D, Point2D, Point2D];
    readonly collisionPolygon: readonly Point2D[];
    readonly collisionAreaCm2: number;
    readonly gapCm: number;
  };
  readonly sweptEnvelopePolygons: readonly (readonly [Point2D, Point2D, Point2D, Point2D])[];
}

export interface ElevatorEntryEvaluation {
  readonly itemLabelZh: string;
  readonly dimsCm: readonly [number, number, number]; // [L, W, H]
  readonly status: 'PASS' | 'TOUCH' | 'BLOCKED' | 'REVIEW';
  readonly cabinStaticFits: boolean;
  readonly cabinStaticTiltDeg: number | null;
  readonly cabinStaticMarginCm: number;
  readonly cabinDepthExtentCm: number;
  readonly cabinHeightExtentCm: number;
  readonly minRequiredDoorWidthCm: number;
  readonly doorWidthMarginCm: number; // Dw - minRequiredDoorWidthCm
  readonly recommendedPoseZh: string;
  readonly explanationZh: string;
  readonly thinEdgeTowardsDoorNoteZh: string;
}

export interface RouteFitSummary {
  readonly mode: 'WHOLE_TABLE' | 'SPLIT_CARTONS';
  readonly overallStatus: 'PASS' | 'BLOCKED' | 'WARN_TIGHT' | 'REVIEW';
  readonly bottleneckStage: 'ELEVATOR_DOOR' | 'ELEVATOR_CABIN' | 'L_CORRIDOR' | 'ROOM_DOOR' | 'NONE';
  readonly worstWidthMarginCm: number;
  readonly safeMarginCm: number;
  readonly corridorEvaluations: readonly CorridorTurnEvaluation[];
  readonly elevatorEvaluations: readonly ElevatorEntryEvaluation[];
  readonly ctaAction:
    | { readonly kind: 'ADD_TO_CART'; readonly labelZh: string; readonly labelLocal: string; readonly subNoteZh: string | null }
    | { readonly kind: 'ADD_SPLIT_CARTONS'; readonly labelZh: string; readonly labelLocal: string; readonly subNoteZh: string }
    | { readonly kind: 'BOOK_WALKUP_ASSESSMENT'; readonly labelZh: string; readonly labelLocal: string; readonly subNoteZh: string }
    | { readonly kind: 'CONFIRM_DELIVERY_ZONE'; readonly labelZh: string; readonly labelLocal: string; readonly subNoteZh: string }
    | { readonly kind: 'BLOCKED_BY_COMPLIANCE'; readonly labelZh: string; readonly labelLocal: string; readonly subNoteZh: string };
  readonly deliveryDecision: {
    readonly cohortLabelZh: string;
    readonly sampleOrders: number;
    readonly historicalSuccessCount: number;
    readonly smoothedSuccessRate: number; // Beta(1,1) smoothed
    readonly failureCostSgd: number;
    readonly preCheckCostSgd: number;
    readonly expectedLossWithoutCheckSgd: number;
    readonly expectedLossWithCheckSgd: number;
    readonly netSavingPerOrderSgd: number;
    readonly triggerPreConfirmTicket: boolean;
    readonly ticketReasonZh: string;
  };
}

/** Floor Planar Homography & PnP Photo Calibration Contracts */
export type CalibrationRefType = 'A4_PAPER' | 'ID1_ACCESS_CARD' | 'NONE';

export interface PhotoCalibrationInput {
  readonly sceneType: 'ELEVATOR_FLOOR' | 'CORRIDOR_CORNER';
  readonly refType: CalibrationRefType;
  readonly imageWidthPx: number;
  readonly imageHeightPx: number;
  /** 4 corners of the reference object on the floor in clockwise order: TL, TR, BR, BL (in image pixels) */
  readonly refCornersPx: readonly [Point2D, Point2D, Point2D, Point2D] | null;
  /** Primary floor segment endpoints in image pixels (e.g. elevator door sill left/right jamb base, or corridor W1 walls) */
  readonly primarySegmentPx: readonly [Point2D, Point2D];
  /** Optional secondary floor segment endpoints (e.g. elevator sill-to-back-wall cabin depth Cd, or corridor W2 after turn) */
  readonly secondarySegmentPx?: readonly [Point2D, Point2D] | null;
  /** Optional vertical segment top pixel above primarySegmentPx[0] (door lintel corner for elevator door height Dh) */
  readonly verticalTopPx?: Point2D | null;
  /** Optional 35mm-equivalent focal length in mm (default 26mm * zoomFactor) */
  readonly focal35mmEquiv?: number;
  /** Smartphone camera zoom factor (e.g. 0.5, 0.6 ultra-wide, 1.0 main lens, 1.5, 2.0) */
  readonly zoomFactor?: number;
  /** When true and refType === 'NONE', return a zoom-aware coarse estimate instead of a hard rejection */
  readonly allowCoarseNoRef?: boolean;
  /** Optional explicit reference orientation lock ('AUTO' uses dual-hypothesis 3D pose solver) */
  readonly orientationOverride?: 'AUTO' | 'LANDSCAPE' | 'PORTRAIT';
  /** Optional radial lens distortion coefficient k1 (negative = barrel distortion on ultra-wide lenses) */
  readonly distortionK1?: number;
}

export interface PhotoCalibrationResult {
  readonly status: 'CALIBRATED' | 'ESTIMATED_NO_REF' | 'REJECTED_NO_REF' | 'REJECTED_TOO_SMALL' | 'REJECTED_DEGENERATE';
  readonly minRefEdgePx: number;
  readonly primarySpanCm: number | null; // Dw or W1
  readonly primaryUncertaintyCm: number | null; // ±delta from corner + endpoint + focal + radial uncertainty
  readonly conservativePrimaryCm: number | null; // primarySpanCm - primaryUncertaintyCm
  readonly secondarySpanCm: number | null; // Cd or W2
  readonly secondaryUncertaintyCm: number | null;
  readonly estimatedVerticalHeightCm: number | null; // Dh via planar PnP
  readonly verticalUncertaintyCm: number | null;
  readonly effectiveZoom?: number;
  readonly effectiveFocal35mm?: number;
  readonly isWideAngle?: boolean;
  readonly detectedOrientation?: 'LANDSCAPE' | 'PORTRAIT';
  readonly orientationAmbiguous?: boolean;
  readonly qualityTier?: 'HIGH' | 'WIDE_UNCERTAINTY' | 'REVIEW';
  readonly messageZh: string;
}

export interface GlossaryEntry {
  readonly termId: string;
  readonly construction: Construction;
  readonly species: Species;
  readonly zh: string;
  readonly en: string;
  readonly th: string;
  readonly ms: string;
  readonly forbiddenAliases: readonly string[];
  readonly approvedBy: string;
}

export interface CalibrationSampleScene {
  readonly id: string;
  readonly labelZh: string;
  readonly subtitleZh: string;
  readonly assetUrl: string;
  readonly sceneType: 'ELEVATOR_FLOOR' | 'CORRIDOR_CORNER';
  readonly refType: CalibrationRefType;
  readonly imageWidthPx: number;
  readonly imageHeightPx: number;
  readonly defaultRoiBoxPx: {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
  } | null;
  readonly defaultRefCornersPx: readonly [Point2D, Point2D, Point2D, Point2D] | null;
  readonly primarySegmentPx: readonly [Point2D, Point2D];
  readonly secondarySegmentPx: readonly [Point2D, Point2D] | null;
  readonly verticalTopPx?: Point2D | null;
  /** Optional per-field default caliper segments on this scene sample */
  readonly fieldSegmentsPx?: Readonly<Record<string, readonly [Point2D, Point2D]>>;
}

export type RedTeamAttackId =
  | 'SG_SOLID_OAK_DRIFT'
  | 'TH_MM_AS_CM_10X'
  | 'MY_PACKAGING_AS_FINISHED'
  | 'SG_SPEC_IMAGE_3_CARTONS'
  | 'TH_UNVERIFIED_FREE_SHIP'
  | 'SG_PART_LEVEL_SOLID_LEGS';

