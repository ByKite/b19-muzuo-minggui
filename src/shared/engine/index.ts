export {
  MARKETS, MARKET_META, BUILDING_PRESETS, CONTROLLED_GLOSSARY, CALIBRATION_SAMPLE_SCENES,
  CARTON_REGION, CLIENT_CATALOG_TEMPLATE_JSON, createInitialCatalog, findCalibrationSample,
  parseImportedCatalogJson, RED_TEAM_META, applyRedTeamAttack, verifyDesignerSolidWoodLegs,
  cleanListing, restoreListingFromMaster, draftControlledCopyLocal,
} from './presets';
export type { ClientCatalogImportRow } from './presets';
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
