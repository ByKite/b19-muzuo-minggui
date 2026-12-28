import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ShowroomView } from '../src/client/components/ShowroomView';
import { FitCheckWidget } from '../src/client/components/FitCheckWidget';
import {
  CONTROLLED_GLOSSARY, createInitialCatalog, createMeasurementsFromTemplate,
  evaluateAllMarkets, evaluateFullRoute, parseImportedCatalogJson, cleanListing,
} from '../src/shared/engine';
import type { FurnitureMaster, Market } from '../src/shared/types';

const { masters, services, listings } = createInitialCatalog();
const table = masters[0];
const villa = createMeasurementsFromTemplate('ground-villa');
const noop = () => {};

function showroom(market: Market, carryMode: 'WHOLE_TABLE' | 'SPLIT_CARTONS', master: FurnitureMaster = table) {
  const pages = services.map(service => cleanListing(master, service));
  const evaluations = evaluateAllMarkets(master, services, pages, CONTROLLED_GLOSSARY);
  const report = evaluateFullRoute(master, villa, carryMode);
  const stage = report.stages[report.bottleneckScene!];
  const fitSummary = {
    carryMode, status: report.overallStatus, marginCm: stage.safeMarginCm,
    wholeBestMarginCm: report.wholeBestMarginCm, splitWorstMarginCm: report.splitWorstMarginCm,
    hasUserMeasurements: false, templateLabelZh: villa.templateLabelZh,
    bottleneckLabelZh: stage.labelZh, headlineZh: report.overallHeadlineZh,
  };
  return renderToStaticMarkup(<ShowroomView masters={[master]} master={master} market={market}
    service={services.find(s => s.market === market)!} listing={pages.find(l => l.market === market)!}
    evaluations={evaluations} evaluation={evaluations[market]} glossary={CONTROLLED_GLOSSARY}
    fitSummary={fitSummary} onSelectSku={noop} onSelectVariant={noop} onSelectMarket={noop}
    onOpenFitCheck={noop} onOpenCatalogImport={noop} onOpenOpsDelivery={noop} onOpenOpsFlow={noop}
    onUpdateListingPatch={noop} onRestoreMarket={noop} onApproveCleanEdit={noop}
    onSelectSingaporeStage={noop} onLogBuyerQuestion={() => { throw new Error('unexpected inquiry'); }}
  />).replace(/<[^>]*>/g, ' ');
}

describe('入户测算与展厅使用相同的搬运方案和余量口径', () => {
  it('一层直入时整桌余量不得标成拆腿余量，商品主档仍保留两箱', () => {
    const cn = showroom('CN', 'WHOLE_TABLE');
    expect(cn).toMatch(/整桌[^。]{0,30}\+45\.0 cm/);
    expect(cn).toContain('拆腿 2 箱');
    expect(showroom('SG', 'WHOLE_TABLE')).not.toContain('in 2 split cartons');
    expect(showroom('TH', 'WHOLE_TABLE')).not.toContain('แบบแยกขา 2 กล่อง');
    expect(showroom('MY', 'WHOLE_TABLE')).not.toContain('dalam 2 kotak berasingan');
    expect(showroom('SG', 'SPLIT_CARTONS')).toContain('Fits (+99.9 cm) in 2 split cartons');
  });

  it('估测单箱只给推演余量和待实测提醒，不能承诺装箱后能进', () => {
    const source = { sku: table.sku, designNameZh: '样品桌', lengthCm: 140, widthCm: 80, heightCm: 75 };
    const estimated = parseImportedCatalogJson(JSON.stringify([source])).masters[0];
    expect(showroom('CN', 'WHOLE_TABLE', estimated)).toMatch(/估测外箱[^。]{0,12}\+39\.0 cm/);
    expect(showroom('SG', 'WHOLE_TABLE', estimated)).toContain('Estimated carton clearance +39.0 cm');
    const packed = { ...source, cartons: [{ id: 'A', labelZh: '成品箱', lengthCm: 148, widthCm: 88, heightCm: 83 }] };
    const verified = parseImportedCatalogJson(JSON.stringify([packed])).masters[0];
    expect(showroom('SG', 'WHOLE_TABLE', verified)).toContain('Fits (+37.0 cm) in 1 carton');
    const missing = parseImportedCatalogJson(JSON.stringify([{ ...packed, packagingStatus: 'MISSING' }])).masters[0];
    expect(showroom('CN', 'WHOLE_TABLE', missing)).toContain('成品裸尺余量 +45.0 cm');
    expect(showroom('CN', 'WHOLE_TABLE', missing)).not.toContain('估测 1 箱');
  });

  it('照片门宽 80±4 cm 时，页签和总余量与保守判定一致，中心估值只在明细标注', () => {
    const profile = createMeasurementsFromTemplate('sg-bca');
    const measurements = { ...profile, doorway: { ...profile.doorway,
      widthCm: { source: 'photo' as const, valueCm: 80, uncertaintyCm: 4 } } };
    const report = evaluateFullRoute(table, measurements, 'WHOLE_TABLE');
    const activeEval = evaluateAllMarkets(table, services, listings, CONTROLLED_GLOSSARY).CN;
    const html = renderToStaticMarkup(<FitCheckWidget masters={masters} master={table} market="CN"
      activeEval={activeEval} activeScene="DOORWAY" measurements={measurements}
      carryMode="WHOLE_TABLE" report={report} onChangeActiveScene={noop} onSelectSku={noop}
      onChangeMeasurements={noop} onApplyTemplate={noop} onChangeCarryMode={noop}
      onOpenPhotoCalibrator={noop} onOpenCatalogImport={noop} onOpenDeliveryZoneSheet={noop}
      onCreateReviewTicket={noop} />);
    expect(report.overallStatus).toBe('TIGHT');
    expect(html.match(/\+5\.0 cm/g)).toHaveLength(1);
    expect(html).toContain('中心估值 +5.0 cm');
    expect(html).toContain('保守余量 +1.0 cm');
  });
});
