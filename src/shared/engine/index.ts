export {
  MARKETS, MARKET_META, BUILDING_PRESETS, CONTROLLED_GLOSSARY, CALIBRATION_SAMPLE_SCENES,
  CARTON_REGION, CLIENT_CATALOG_TEMPLATE_JSON, SG_STAGE2_ZONE_ID, createInitialCatalog,
  findCalibrationSample, findCalibrationSampleForScene, glossaryTerm, parseImportedCatalogJson, importClientCatalog, applyMasterVariant,
  formatLocalizedVariantLabel, localizePriceDisplay,
  auditCatalogMaster, RED_TEAM_META, applyRedTeamAttack,
  verifyDesignerSolidWoodLegs, hasSingaporeZoneAPaidInstall, getSingaporeServiceStage,
  buildSingaporeServiceStagePatch, applySingaporeServiceStage, cleanListing,
  restoreListingFromMaster, draftControlledCopyLocal,
} from './presets';
export type { ClientCatalogImportRow, SingaporeServiceStage } from './presets';
export { evaluateMarketListing, evaluateAllMarkets, trialCustomerServiceReply, runBatchCatalogAudit } from './validator';
export {
  evaluateCorridorTurn, evaluateElevatorEntry, evaluateRouteFit,
  computeWallOverlapViaPolygonClipping, computeSweptEnvelopeRings,
} from './geometry';
export {
  solvePlanarHomography, projectHomographyPoint, calibrateFloorPhoto,
  snapQuadInRoi, autoDetectReferenceQuad, autoDetectPassageSpan,
} from './homography';
export * from './routeCheck';
export {
  detectConciergeLanguage,
  inferMarketFromText,
  parseConciergeQuery,
  buildEffectiveMeasurements,
  runConciergeLocal,
  gateConciergeReplyText,
  detectHumanHandoffRequest,
  catalogItemToLightweightMaster,
  buildImportPayloadForCatalogItem,
  createTicketFromSuggestion,
} from './concierge';
export type {
  ConciergeIntent,
  ConciergeHandoffRequest,
  ConciergeRecommendedProduct,
  ConciergeQuoteCard,
  ConciergeGateCheck,
  ConciergeTicketSuggestion,
  ConciergeQueryContext,
  ConciergeResponse,
  ParsedConciergeQuery,
} from './concierge';
