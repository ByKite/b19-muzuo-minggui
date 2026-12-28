export {
  MARKETS, MARKET_META, BUILDING_PRESETS, CUSTOM_FURNITURE_PRESETS, CONTROLLED_GLOSSARY, CALIBRATION_SAMPLE_SCENES,
  CARTON_REGION, createInitialCatalog, RED_TEAM_META, applyRedTeamAttack, verifyDesignerSolidWoodLegs,
  cleanListing, restoreListingFromMaster, draftControlledCopyLocal,
} from './presets';
export type { CustomFurniturePreset } from './presets';
export { evaluateMarketListing, evaluateAllMarkets, trialCustomerServiceReply, runBatchCatalogAudit } from './validator';
export {
  evaluateCorridorTurn, evaluateElevatorEntry, evaluateRouteFit,
  computeWallOverlapViaPolygonClipping, computeSweptEnvelopeRings,
} from './geometry';
export { solvePlanarHomography, projectHomographyPoint, calibrateFloorPhoto, snapQuadInRoi } from './homography';
export * from './routeCheck';
