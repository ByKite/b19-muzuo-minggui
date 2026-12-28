import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  Camera,
  Check,
  Crosshair,
  FlipHorizontal2,
  Info,
  MoveHorizontal,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import {
  autoDetectPassageSpan,
  autoDetectReferenceQuad,
  calibrateFloorPhoto,
  findCalibrationSampleForScene,
  snapQuadInRoi,
  type RouteMeasurements,
  type SceneId,
} from '../../shared/engine';
import type {
  CalibrationRefType,
  PhotoCalibrationResult,
  Point2D,
} from '../../shared/types';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select';
import {
  buildPhotoCallouts,
  getSceneImagePath,
  PhotoMeasureOverlayItem,
  STAIR_TURN_LABELS,
} from './sceneGuideData';

export type TargetFieldKey =
  | 'widthCm'
  | 'doorWidthCm'
  | 'cabinWidthCm'
  | 'cabinDepthCm'
  | 'width1Cm'
  | 'width2Cm'
  | 'mainWidthCm'
  | 'branchWidthCm'
  | 'lowerWidthCm'
  | 'upperWidthCm'
  | 'landingWidthCm'
  | 'landingDepthCm';

export interface PhotoApplyPayload {
  readonly targetScene: SceneId;
  readonly targetField: TargetFieldKey;
  readonly targetFieldLabelZh: string;
  readonly floorSceneType: 'ELEVATOR_FLOOR' | 'CORRIDOR_CORNER';
  readonly primaryCm: number;
  readonly secondaryCm: number | null;
  readonly verticalHeightCm: number | null;
  readonly uncertaintyCm: number;
  readonly secondaryUncertaintyCm: number | null;
  readonly isCoarseNoRef: boolean;
  readonly zoomFactor: number;
  readonly labelZh: string;
}

interface PhotoCalibratorModalProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly initialSceneId?: SceneId;
  readonly measurements?: RouteMeasurements;
  readonly onApplyMeasurement: (payload: PhotoApplyPayload) => void;
}

interface FieldOption {
  readonly key: TargetFieldKey;
  readonly guideFieldKey: string;
  readonly labelZh: string;
  readonly shortZh: string;
  readonly tipZh: string;
}

interface SceneCalibConfig {
  readonly id: SceneId;
  readonly labelZh: string;
  readonly floorSceneType: 'ELEVATOR_FLOOR' | 'CORRIDOR_CORNER';
  readonly fieldOptions: readonly FieldOption[];
  readonly secondaryLabelZh: string | null;
  readonly descriptionZh: string;
  readonly secondaryToggleHintZh?: string;
}

const SCENE_CALIB_CONFIGS: readonly SceneCalibConfig[] = [
  {
    id: 'DOORWAY',
    labelZh: '门洞与直通道',
    floorSceneType: 'ELEVATOR_FLOOR',
    fieldOptions: [
      {
        key: 'widthCm',
        guideFieldKey: 'doorway.widthCm',
        labelZh: '最窄门洞净宽',
        shortZh: '门洞净宽',
        tipZh: '平拍入户门/房门门槛，A4 纸平放门槛前地面',
      },
    ],
    secondaryLabelZh: null,
    descriptionZh: '回填：最窄门洞净宽（平拍入户门/房门门槛）',
  },
  {
    id: 'ELEVATOR',
    labelZh: '电梯门与轿厢',
    floorSceneType: 'ELEVATOR_FLOOR',
    fieldOptions: [
      {
        key: 'doorWidthCm',
        guideFieldKey: 'elevator.doorWidthCm',
        labelZh: '最窄电梯门净宽',
        shortZh: '电梯门净宽',
        tipZh: 'A4 纸放电梯门前厅地面，测门框胶条内侧净宽',
      },
      {
        key: 'cabinWidthCm',
        guideFieldKey: 'elevator.cabinWidthCm',
        labelZh: '最窄轿厢净宽',
        shortZh: '轿厢净宽',
        tipZh: '参照物平放轿厢内地面，测左右侧壁内沿最窄净宽',
      },
      {
        key: 'cabinDepthCm',
        guideFieldKey: 'elevator.cabinDepthCm',
        labelZh: '最窄轿厢进深',
        shortZh: '轿厢进深',
        tipZh: '电梯门打开后，参照物放门槛地面，测门口至背板地线',
      },
    ],
    secondaryLabelZh: '最窄轿厢深',
    descriptionZh: '回填：电梯门净宽 / 轿厢净宽 / 轿厢进深',
    secondaryToggleHintZh: '同时测轿厢深（开门同平面时开启）',
  },
  {
    id: 'L_CORRIDOR',
    labelZh: '直角楼道',
    floorSceneType: 'CORRIDOR_CORNER',
    fieldOptions: [
      {
        key: 'width1Cm',
        guideFieldKey: 'lCorridor.width1Cm',
        labelZh: '转弯前廊净宽',
        shortZh: '转弯前廊宽',
        tipZh: '参照物平放转弯前走廊地面，测左右踢脚线内侧',
      },
      {
        key: 'width2Cm',
        guideFieldKey: 'lCorridor.width2Cm',
        labelZh: '转弯后廊净宽',
        shortZh: '转弯后廊宽',
        tipZh: '转过拐角后再拍一张，测转弯后走廊左右净宽',
      },
    ],
    secondaryLabelZh: '最窄转弯后廊宽',
    descriptionZh: '回填：转弯前廊宽或转弯后廊宽（建议分拍两臂）',
    secondaryToggleHintZh: '同时测转弯后廊宽',
  },
  {
    id: 'T_JUNCTION',
    labelZh: '丁字走廊',
    floorSceneType: 'CORRIDOR_CORNER',
    fieldOptions: [
      {
        key: 'mainWidthCm',
        guideFieldKey: 'tJunction.mainWidthCm',
        labelZh: '主走廊净宽',
        shortZh: '主走廊净宽',
        tipZh: '参照物放丁字路口主通道地面，测主走廊两侧墙根净宽',
      },
      {
        key: 'branchWidthCm',
        guideFieldKey: 'tJunction.branchWidthCm',
        labelZh: '支路入口净宽',
        shortZh: '支路入口宽',
        tipZh: '正对丁字支路口拍摄，测支路口两侧阳角内距',
      },
    ],
    secondaryLabelZh: '最窄支路入口宽',
    descriptionZh: '回填：主走廊净宽或支路入口净宽',
    secondaryToggleHintZh: '同时测支路入口宽',
  },
  {
    id: 'STAIR',
    labelZh: '步梯与平台',
    floorSceneType: 'CORRIDOR_CORNER',
    fieldOptions: [
      {
        key: 'lowerWidthCm',
        guideFieldKey: 'stair.lowerWidthCm',
        labelZh: '下梯段净宽',
        shortZh: '下梯段宽',
        tipZh: '参照物平放首级踏面或入梯地面，测左右墙面/扶手内净宽',
      },
      {
        key: 'upperWidthCm',
        guideFieldKey: 'stair.upperWidthCm',
        labelZh: '上梯段净宽',
        shortZh: '上梯段宽',
        tipZh: '参照物平放上行首级踏面或平台，测上梯段左右净宽',
      },
      {
        key: 'landingWidthCm',
        guideFieldKey: 'stair.landingWidthCm',
        labelZh: '平台净宽',
        shortZh: '平台净宽',
        tipZh: '参照物平放楼梯平台地面，测平台两侧墙根/栏杆净宽',
      },
      {
        key: 'landingDepthCm',
        guideFieldKey: 'stair.landingDepthCm',
        labelZh: '平台净深',
        shortZh: '平台净深',
        tipZh: '参照物平放楼梯平台地面，测梯口沿至对面墙根的平台进深',
      },
    ],
    secondaryLabelZh: '最窄平台宽',
    descriptionZh: '回填：下梯段宽 / 上梯段宽 / 平台宽 / 平台深',
    secondaryToggleHintZh: '同时测平台宽',
  },
];

const ZOOM_PRESET_OPTIONS = [
  { value: '0.5', label: '0.5× 超广角', desc: '视野最广，已启用超广角径向去畸变' },
  { value: '0.6', label: '0.6× 广角', desc: '可拍更多墙面，已自动去畸变并计入误差' },
  { value: '1.0', label: '1.0× 标准主摄', desc: '畸变最小，测量最准（推荐）' },
  { value: '1.5', label: '1.5× 中焦', desc: '适合较远距离取景' },
  { value: '2.0', label: '2.0× 长焦', desc: '适合长通道远端拍摄' },
  { value: 'custom', label: '自定义倍数…', desc: '手动输入手机当前缩放倍率' },
] as const;

type DragTarget =
  | { readonly kind: 'PRIMARY'; readonly index: 0 | 1 }
  | { readonly kind: 'SECONDARY'; readonly index: 0 | 1 }
  | { readonly kind: 'REF_CORNER'; readonly index: 0 | 1 | 2 | 3 }
  | null;

type OrientationChoice = 'AUTO' | 'LANDSCAPE' | 'PORTRAIT';

function getSceneConfig(sceneId: SceneId): SceneCalibConfig {
  return SCENE_CALIB_CONFIGS.find((c) => c.id === sceneId) ?? SCENE_CALIB_CONFIGS[2]!;
}

export const PhotoCalibratorModal: React.FC<PhotoCalibratorModalProps> = ({
  open,
  onOpenChange,
  initialSceneId = 'L_CORRIDOR',
  measurements,
  onApplyMeasurement,
}) => {
  const targetScene = initialSceneId;
  const stairTurnType = measurements?.stair.turnType ?? 'QUARTER_90';
  const [targetField, setTargetField] = useState<TargetFieldKey>(
    getSceneConfig(initialSceneId).fieldOptions[0]!.key,
  );
  const [refType, setRefType] = useState<CalibrationRefType>('A4_PAPER');
  const [zoomPreset, setZoomPreset] = useState<string>('1.0');
  const [customZoomText, setCustomZoomText] = useState<string>('0.6');
  const [orientationOverride, setOrientationOverride] = useState<OrientationChoice>('AUTO');

  const [isCustomPhoto, setIsCustomPhoto] = useState<boolean>(false);
  const [hasDraggedEndpoint, setHasDraggedEndpoint] = useState<boolean>(false);
  const [autoJambSnapped, setAutoJambSnapped] = useState<boolean>(false);
  const [measureSecondary, setMeasureSecondary] = useState<boolean>(false);
  const [manualRefLocked, setManualRefLocked] = useState<boolean>(false);
  const [roiSnapMode, setRoiSnapMode] = useState<boolean>(false);
  const [editRefCorners, setEditRefCorners] = useState<boolean>(false);
  const [aiLocateBusy, setAiLocateBusy] = useState<boolean>(false);
  const [aiLocateNote, setAiLocateNote] = useState<string | null>(null);

  const sceneCfg = getSceneConfig(targetScene);
  const activeFieldOpt =
    sceneCfg.fieldOptions.find((f) => f.key === targetField) ?? sceneCfg.fieldOptions[0]!;
  const allowSecondaryForField =
    Boolean(sceneCfg.secondaryLabelZh) && activeFieldOpt.key === sceneCfg.fieldOptions[0]!.key;

  const activeSample = useMemo(
    () => findCalibrationSampleForScene(targetScene, refType, stairTurnType),
    [targetScene, refType, stairTurnType],
  );

  const guideCallouts = useMemo(() => {
    const all = buildPhotoCallouts(targetScene, measurements, stairTurnType);
    const measurableKeys = new Set(sceneCfg.fieldOptions.map((o) => o.guideFieldKey));
    return all.filter((c) => measurableKeys.has(c.fieldKey));
  }, [targetScene, measurements, stairTurnType, sceneCfg]);

  const guideFieldToOptionKey = useMemo(() => {
    const map = new Map<string, TargetFieldKey>();
    for (const opt of sceneCfg.fieldOptions) {
      map.set(opt.guideFieldKey, opt.key);
    }
    return map;
  }, [sceneCfg]);

  const [imageUrl, setImageUrl] = useState<string>(activeSample.assetUrl);
  const [imgSize, setImgSize] = useState<{ w: number; h: number }>({
    w: activeSample.imageWidthPx,
    h: activeSample.imageHeightPx,
  });
  const [refCorners, setRefCorners] = useState<
    readonly [Point2D, Point2D, Point2D, Point2D] | null
  >(activeSample.defaultRefCornersPx);
  const [primarySeg, setPrimarySeg] = useState<readonly [Point2D, Point2D]>(
    activeSample.primarySegmentPx,
  );
  const [secondarySeg, setSecondarySeg] = useState<readonly [Point2D, Point2D] | null>(
    activeSample.secondarySegmentPx,
  );
  const [verticalTopPx, setVerticalTopPx] = useState<Point2D | null>(
    activeSample.verticalTopPx ?? null,
  );

  const [detectInfo, setDetectInfo] = useState<{
    readonly state: 'AUTO_OK' | 'MANUAL_OK' | 'NO_REF' | 'NOT_FOUND' | 'SCANNING';
    readonly ms: number | null;
  }>({ state: 'AUTO_OK', ms: null });
  const [imageLoadSeq, setImageLoadSeq] = useState<number>(0);

  const [dragTarget, setDragTarget] = useState<DragTarget>(null);
  const [cursorPx, setCursorPx] = useState<Point2D | null>(null);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const offscreenCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const loupeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const loadedImageRef = useRef<HTMLImageElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const autoAlignKeyRef = useRef<string>('');
  const dragStartClientRef = useRef<{ x: number; y: number } | null>(null);

  const zoomFactor = useMemo(() => {
    if (zoomPreset !== 'custom') {
      const n = Number(zoomPreset);
      return Number.isFinite(n) && n >= 0.4 && n <= 5.0 ? n : 1.0;
    }
    const n = Number(customZoomText);
    return Number.isFinite(n) && n >= 0.4 && n <= 5.0 ? Math.round(n * 100) / 100 : 1.0;
  }, [zoomPreset, customZoomText]);

  // Reset cleanly whenever modal opens for a specific scene or stair turn type
  useEffect(() => {
    if (!open) return;
    const cfg = getSceneConfig(initialSceneId);
    setTargetField(cfg.fieldOptions[0]!.key);
    setRefType('A4_PAPER');
    setOrientationOverride('AUTO');
    setIsCustomPhoto(false);
    setHasDraggedEndpoint(false);
    setAutoJambSnapped(false);
    setManualRefLocked(false);
    setRoiSnapMode(false);
    setEditRefCorners(false);
    setAiLocateNote(null);
    setMeasureSecondary(Boolean(cfg.secondaryLabelZh));
    autoAlignKeyRef.current = '';
  }, [open, initialSceneId, stairTurnType]);

  const handleSelectTargetField = (nextField: TargetFieldKey) => {
    setTargetField(nextField);
  };

  // Keep sample photo synchronized with (targetScene, stairTurnType, refType) when not viewing an uploaded photo
  useEffect(() => {
    if (isCustomPhoto) return;
    setImageUrl(activeSample.assetUrl);
    setImgSize({ w: activeSample.imageWidthPx, h: activeSample.imageHeightPx });
    setVerticalTopPx(activeSample.verticalTopPx ?? null);
    setManualRefLocked(false);
    setRoiSnapMode(false);
    setEditRefCorners(false);
    if (refType === 'NONE') {
      setRefCorners(null);
      setDetectInfo({ state: 'NO_REF', ms: null });
    } else {
      setDetectInfo({ state: 'SCANNING', ms: null });
    }
  }, [activeSample, isCustomPhoto, refType]);

  // Synchronize sample primary caliper segment strictly with (activeSample, targetField) without stale closures
  useEffect(() => {
    if (isCustomPhoto) return;
    setPrimarySeg(activeSample.fieldSegmentsPx?.[targetField] ?? activeSample.primarySegmentPx);
  }, [activeSample, targetField, isCustomPhoto]);

  // Synchronize optional secondary segment independently so switching targetField never resets reference detection
  useEffect(() => {
    if (!allowSecondaryForField || !measureSecondary) {
      setSecondarySeg(null);
      return;
    }
    if (!isCustomPhoto) {
      setSecondarySeg(activeSample.secondarySegmentPx);
      return;
    }
    setSecondarySeg((prev) => {
      if (prev) return prev;
      const midX = Math.round((primarySeg[0][0] + primarySeg[1][0]) / 2);
      const midY = Math.round((primarySeg[0][1] + primarySeg[1][1]) / 2);
      return [
        [midX, midY],
        [midX, Math.round(Math.max(imgSize.h * 0.28, midY - imgSize.h * 0.14))],
      ];
    });
  }, [isCustomPhoto, allowSecondaryForField, measureSecondary, activeSample]);

  // Load image into normalized offscreen canvas (<= 1280px) for fast, WebView-safe local CV detection
  useEffect(() => {
    let cancelled = false;
    const img = new Image();
    if (!imageUrl.startsWith('data:') && !imageUrl.startsWith('blob:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      if (cancelled) return;
      loadedImageRef.current = img;
      const w = img.naturalWidth || 960;
      const h = img.naturalHeight || 1280;
      setImgSize({ w, h });
      const canvas = offscreenCanvasRef.current ?? document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        ctx.drawImage(img, 0, 0, w, h);
      }
      offscreenCanvasRef.current = canvas;
      setImageLoadSeq((s) => s + 1);
    };
    img.src = imageUrl;
    return () => {
      cancelled = true;
    };
  }, [imageUrl]);

  // Helper: run passage span auto-detection for a confirmed reference quad
  const runPassageAutoAlign = (
    imgData: ImageData,
    w: number,
    h: number,
    quad: readonly [Point2D, Point2D, Point2D, Point2D],
    scene: SceneId,
    rType: CalibrationRefType,
    zoom: number,
  ) => {
    const autoSpan = autoDetectPassageSpan(imgData.data, w, h, quad, rType, zoom, scene);
    if (autoSpan) {
      setPrimarySeg(autoSpan.segment);
      setAutoJambSnapped(true);
    } else {
      setAutoJambSnapped(false);
      const rcy = (quad[0][1] + quad[1][1] + quad[2][1] + quad[3][1]) / 4;
      const lineY = Math.max(h * 0.32, Math.min(h * 0.9, rcy));
      setPrimarySeg([
        [Math.round(w * 0.22), Math.round(lineY)],
        [Math.round(w * 0.78), Math.round(lineY)],
      ]);
    }
  };

  // Automatically detect A4 paper or access card whenever image / refType / zoom / targetScene updates
  useEffect(() => {
    if (refType === 'NONE') {
      setRefCorners(null);
      setDetectInfo({ state: 'NO_REF', ms: null });
      return;
    }
    if (manualRefLocked && refCorners) {
      return;
    }
    const canvas = offscreenCanvasRef.current;
    const ctx = canvas?.getContext('2d', { willReadFrequently: true });
    if (!canvas || !ctx || canvas.width <= 0 || canvas.height <= 0) return;
    if (canvas.width !== imgSize.w || canvas.height !== imgSize.h) return;

    const t0 = performance.now();
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const detected = autoDetectReferenceQuad(
      imgData.data,
      canvas.width,
      canvas.height,
      refType,
      zoomFactor,
    );
    const elapsed = Math.max(1, Math.round(performance.now() - t0));

    if (detected) {
      setRefCorners(detected);
      setDetectInfo({ state: 'AUTO_OK', ms: elapsed });
      const alignKey = `${imageLoadSeq}|${targetScene}|${refType}|${zoomFactor}`;
      if (isCustomPhoto && autoAlignKeyRef.current !== alignKey) {
        autoAlignKeyRef.current = alignKey;
        runPassageAutoAlign(
          imgData,
          canvas.width,
          canvas.height,
          detected,
          targetScene,
          refType,
          zoomFactor,
        );
      }
    } else if (!isCustomPhoto && activeSample.defaultRefCornersPx) {
      setRefCorners(activeSample.defaultRefCornersPx);
      setDetectInfo({ state: 'AUTO_OK', ms: elapsed });
    } else {
      setRefCorners(null);
      setAutoJambSnapped(false);
      setDetectInfo({ state: 'NOT_FOUND', ms: elapsed });
    }
  }, [
    imageLoadSeq,
    refType,
    zoomFactor,
    isCustomPhoto,
    targetScene,
    activeSample,
    imgSize.w,
    imgSize.h,
    manualRefLocked,
  ]);

  // 4× Loupe when adjusting measurement endpoints or reference corners
  useEffect(() => {
    const loupe = loupeCanvasRef.current;
    const img = loadedImageRef.current;
    if (!loupe || !img || !cursorPx || !dragTarget) return;
    const ctx = loupe.getContext('2d');
    if (!ctx) return;
    const size = 88;
    const srcSpan = 24;
    ctx.clearRect(0, 0, size, size);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(
      img,
      cursorPx[0] - srcSpan / 2,
      cursorPx[1] - srcSpan / 2,
      srcSpan,
      srcSpan,
      0,
      0,
      size,
      size,
    );
    ctx.strokeStyle = dragTarget.kind === 'REF_CORNER' ? '#22C55E' : '#7C5D43';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(size / 2, 0);
    ctx.lineTo(size / 2, size);
    ctx.moveTo(0, size / 2);
    ctx.lineTo(size, size / 2);
    ctx.stroke();
  }, [cursorPx, dragTarget]);

  const calibration: PhotoCalibrationResult = useMemo(
    () =>
      calibrateFloorPhoto({
        sceneType: sceneCfg.floorSceneType,
        refType,
        imageWidthPx: imgSize.w,
        imageHeightPx: imgSize.h,
        refCornersPx: refCorners,
        primarySegmentPx: primarySeg,
        secondarySegmentPx: allowSecondaryForField && measureSecondary ? secondarySeg : null,
        verticalTopPx,
        zoomFactor,
        orientationOverride,
        allowCoarseNoRef: refType === 'NONE',
      }),
    [
      sceneCfg.floorSceneType,
      refType,
      imgSize,
      refCorners,
      primarySeg,
      secondarySeg,
      allowSecondaryForField,
      measureSecondary,
      verticalTopPx,
      zoomFactor,
      orientationOverride,
    ],
  );

  // Exact SVG-to-image coordinate mapping via inverse CTM (immune to letterboxing/flex stretch)
  const clientToImagePx = (clientX: number, clientY: number): Point2D | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const ctm = svg.getScreenCTM?.();
    if (ctm && typeof DOMPoint !== 'undefined') {
      try {
        const pt = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
        const u = Math.max(0, Math.min(imgSize.w, pt.x));
        const v = Math.max(0, Math.min(imgSize.h, pt.y));
        if (Number.isFinite(u) && Number.isFinite(v)) {
          return [Math.round(u * 10) / 10, Math.round(v * 10) / 10];
        }
      } catch {
        // Fall back to bounding rect
      }
    }
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const u = Math.max(0, Math.min(imgSize.w, ((clientX - rect.left) / rect.width) * imgSize.w));
    const v = Math.max(0, Math.min(imgSize.h, ((clientY - rect.top) / rect.height) * imgSize.h));
    return [Math.round(u * 10) / 10, Math.round(v * 10) / 10];
  };

  const handleTapSnapRefInRoi = (pt: Point2D) => {
    const canvas = offscreenCanvasRef.current;
    const ctx = canvas?.getContext('2d', { willReadFrequently: true });
    if (!canvas || !ctx || refType === 'NONE') return;
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const minDim = Math.min(canvas.width, canvas.height);
    const boxSizes =
      refType === 'ID1_ACCESS_CARD'
        ? [minDim * 0.16, minDim * 0.26]
        : [minDim * 0.28, minDim * 0.42];
    let snapped: readonly [Point2D, Point2D, Point2D, Point2D] | null = null;
    for (const s of boxSizes) {
      const rx = Math.max(0, Math.round(pt[0] - s * 0.55));
      const ry = Math.max(0, Math.round(pt[1] - s * 0.45));
      const rw = Math.min(canvas.width - rx, Math.round(s * 1.1));
      const rh = Math.min(canvas.height - ry, Math.round(s * 0.9));
      snapped = snapQuadInRoi(imgData.data, canvas.width, canvas.height, {
        x: rx,
        y: ry,
        w: rw,
        h: rh,
      });
      if (snapped) break;
    }
    if (!snapped) {
      // Fallback: place editable default box centered on click so user can drag 4 corners
      const hw = Math.round(minDim * (refType === 'ID1_ACCESS_CARD' ? 0.06 : 0.11));
      const hh = Math.round(hw * 0.65);
      snapped = [
        [Math.max(4, pt[0] - hw), Math.max(4, pt[1] - hh)],
        [Math.min(canvas.width - 4, pt[0] + hw), Math.max(4, pt[1] - hh)],
        [Math.min(canvas.width - 4, pt[0] + hw), Math.min(canvas.height - 4, pt[1] + hh)],
        [Math.max(4, pt[0] - hw), Math.min(canvas.height - 4, pt[1] + hh)],
      ];
      setEditRefCorners(true);
    }
    setRefCorners(snapped);
    setManualRefLocked(true);
    setRoiSnapMode(false);
    setDetectInfo({ state: 'MANUAL_OK', ms: null });
    runPassageAutoAlign(
      imgData,
      canvas.width,
      canvas.height,
      snapped,
      targetScene,
      refType,
      zoomFactor,
    );
  };

  const handleRequestSemanticLocate = async () => {
    if (!imageUrl.startsWith('data:image/')) {
      setAiLocateNote('仅支持对已上传的照片发起语义锚点定位。');
      return;
    }
    setAiLocateBusy(true);
    setAiLocateNote(null);
    try {
      const res = await fetch('/api/ai/locate-passage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scene: targetScene,
          targetField,
          refType,
          imageDataUrl: imageUrl,
        }),
      });
      const json = (await res.json()) as {
        available?: boolean;
        refQuadNorm?: readonly [Point2D, Point2D, Point2D, Point2D] | null;
        passageSegmentNorm?: readonly [Point2D, Point2D] | null;
        notesZh?: string;
      };
      if (json.available && json.refQuadNorm && refType !== 'NONE') {
        const mappedQuad = json.refQuadNorm.map(
          ([nx, ny]) =>
            [Math.round(nx * imgSize.w * 10) / 10, Math.round(ny * imgSize.h * 10) / 10] as Point2D,
        ) as [Point2D, Point2D, Point2D, Point2D];
        setRefCorners(mappedQuad);
        setManualRefLocked(true);
        setDetectInfo({ state: 'MANUAL_OK', ms: null });
      }
      if (json.available && json.passageSegmentNorm) {
        const mappedSeg = json.passageSegmentNorm.map(
          ([nx, ny]) =>
            [Math.round(nx * imgSize.w * 10) / 10, Math.round(ny * imgSize.h * 10) / 10] as Point2D,
        ) as [Point2D, Point2D];
        setPrimarySeg(mappedSeg);
        setAutoJambSnapped(true);
      }
      setAiLocateNote(
        json.notesZh ??
          (json.available
            ? '已完成语义锚点初定位，请确认两端点位置。'
            : '当前为离线模式，请点选纸张位置或直接拖动两端点。'),
      );
    } catch {
      setAiLocateNote('云端定位服务不可达，请点选地面参照物或拖动端点对齐。');
    } finally {
      setAiLocateBusy(false);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const pt = clientToImagePx(e.clientX, e.clientY);
    const svg = svgRef.current;
    if (!pt || !svg) return;
    setCursorPx(pt);

    if (roiSnapMode && refType !== 'NONE') {
      handleTapSnapRefInRoi(pt);
      return;
    }

    const rect = svg.getBoundingClientRect();
    const pxPerCss = rect.width > 0 ? imgSize.w / rect.width : 1;
    // 44px minimum touch hit target on coarse pointers
    const hitRadius = (e.pointerType === 'touch' ? 34 : 22) * pxPerCss;
    const hitDist = (a: Point2D, b: Point2D) => Math.hypot(a[0] - b[0], a[1] - b[1]);

    if (editRefCorners && refCorners && refType !== 'NONE') {
      for (let i = 0; i < 4; i++) {
        if (hitDist(pt, refCorners[i]!) <= hitRadius) {
          setDragTarget({ kind: 'REF_CORNER', index: i as 0 | 1 | 2 | 3 });
          setManualRefLocked(true);
          dragStartClientRef.current = { x: e.clientX, y: e.clientY };
          e.currentTarget.setPointerCapture(e.pointerId);
          return;
        }
      }
    }

    for (let i = 0; i < 2; i++) {
      if (hitDist(pt, primarySeg[i]!) <= hitRadius) {
        setDragTarget({ kind: 'PRIMARY', index: i as 0 | 1 });
        dragStartClientRef.current = { x: e.clientX, y: e.clientY };
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }
    }
    if (secondarySeg && allowSecondaryForField && measureSecondary) {
      for (let i = 0; i < 2; i++) {
        if (hitDist(pt, secondarySeg[i]!) <= hitRadius) {
          setDragTarget({ kind: 'SECONDARY', index: i as 0 | 1 });
          dragStartClientRef.current = { x: e.clientX, y: e.clientY };
          e.currentTarget.setPointerCapture(e.pointerId);
          return;
        }
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragTarget) return;
    const pt = clientToImagePx(e.clientX, e.clientY);
    if (!pt) return;
    setCursorPx(pt);

    if (dragStartClientRef.current) {
      const movedCss = Math.hypot(
        e.clientX - dragStartClientRef.current.x,
        e.clientY - dragStartClientRef.current.y,
      );
      if (movedCss >= 4 && dragTarget.kind !== 'REF_CORNER') {
        setHasDraggedEndpoint(true);
      }
    }

    if (dragTarget.kind === 'PRIMARY') {
      const next = [...primarySeg] as [Point2D, Point2D];
      next[dragTarget.index] = pt;
      setPrimarySeg(next);
    } else if (dragTarget.kind === 'SECONDARY' && secondarySeg) {
      const next = [...secondarySeg] as [Point2D, Point2D];
      next[dragTarget.index] = pt;
      setSecondarySeg(next);
    } else if (dragTarget.kind === 'REF_CORNER' && refCorners) {
      const next = [...refCorners] as [Point2D, Point2D, Point2D, Point2D];
      next[dragTarget.index] = pt;
      setRefCorners(next);
      setDetectInfo({ state: 'MANUAL_OK', ms: null });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (dragTarget && e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if already released
      }
    }
    setDragTarget(null);
    dragStartClientRef.current = null;
  };

  const nudgePrimaryHandle = (index: 0 | 1, dx: number, dy: number) => {
    const next = [...primarySeg] as [Point2D, Point2D];
    const [x, y] = next[index]!;
    next[index] = [
      Math.max(0, Math.min(imgSize.w, Math.round((x + dx) * 10) / 10)),
      Math.max(0, Math.min(imgSize.h, Math.round((y + dy) * 10) / 10)),
    ];
    setPrimarySeg(next);
    setHasDraggedEndpoint(true);
  };

  const handleUploadCustomPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const objUrl = URL.createObjectURL(file);
    const probe = new Image();
    probe.onload = () => {
      const natW = probe.naturalWidth || 960;
      const natH = probe.naturalHeight || 1280;
      const maxDim = 1280;
      const ratio = Math.min(1, maxDim / Math.max(natW, natH));
      const w = Math.max(120, Math.round(natW * ratio));
      const h = Math.max(120, Math.round(natH * ratio));
      const normCanvas = document.createElement('canvas');
      normCanvas.width = w;
      normCanvas.height = h;
      const nctx = normCanvas.getContext('2d', { willReadFrequently: true });
      let finalUrl = objUrl;
      if (nctx) {
        nctx.drawImage(probe, 0, 0, w, h);
        try {
          finalUrl = normCanvas.toDataURL('image/jpeg', 0.92);
          URL.revokeObjectURL(objUrl);
        } catch {
          // Keep object URL if toDataURL fails
        }
      }
      // Uploaded photos default to single coplanar measurement — never fabricate unrelated secondary lines
      setIsCustomPhoto(true);
      setHasDraggedEndpoint(false);
      setAutoJambSnapped(false);
      setMeasureSecondary(false);
      setManualRefLocked(false);
      setRoiSnapMode(false);
      setEditRefCorners(false);
      setOrientationOverride('AUTO');
      setAiLocateNote(null);
      autoAlignKeyRef.current = '';
      setImageUrl(finalUrl);
      setImgSize({ w, h });
      setRefCorners(null);
      setPrimarySeg([
        [Math.round(w * 0.22), Math.round(h * 0.62)],
        [Math.round(w * 0.78), Math.round(h * 0.62)],
      ]);
      setSecondarySeg(null);
      setVerticalTopPx(null);
      setDetectInfo({ state: refType === 'NONE' ? 'NO_REF' : 'SCANNING', ms: null });
    };
    probe.onerror = () => {
      URL.revokeObjectURL(objUrl);
    };
    probe.src = objUrl;
    e.target.value = '';
  };

  const handleRestoreSample = () => {
    setIsCustomPhoto(false);
    setHasDraggedEndpoint(false);
    setAutoJambSnapped(false);
    setManualRefLocked(false);
    setRoiSnapMode(false);
    setEditRefCorners(false);
    setOrientationOverride('AUTO');
    setAiLocateNote(null);
    autoAlignKeyRef.current = '';
    setMeasureSecondary(Boolean(sceneCfg.secondaryLabelZh));
  };

  const handleToggleOrientationLock = () => {
    const current = calibration.detectedOrientation ?? 'LANDSCAPE';
    if (orientationOverride === 'AUTO') {
      setOrientationOverride(current === 'LANDSCAPE' ? 'PORTRAIT' : 'LANDSCAPE');
    } else if (orientationOverride === 'LANDSCAPE') {
      setOrientationOverride('PORTRAIT');
    } else {
      setOrientationOverride('AUTO');
    }
  };

  const isCalibrated = calibration.status === 'CALIBRATED' && calibration.primarySpanCm !== null;
  const isCoarseNoRef =
    calibration.status === 'ESTIMATED_NO_REF' && calibration.primarySpanCm !== null;
  const isDetectedHighError =
    !isCalibrated &&
    (detectInfo.state === 'AUTO_OK' || detectInfo.state === 'MANUAL_OK') &&
    calibration.status === 'REJECTED_TOO_SMALL' &&
    calibration.primarySpanCm !== null;
  const needsEndpointAlign =
    isCustomPhoto && isCalibrated && !autoJambSnapped && !hasDraggedEndpoint;
  const canApply = (isCalibrated && !needsEndpointAlign) || isCoarseNoRef;
  const fullLintelVisible =
    isCalibrated &&
    calibration.estimatedVerticalHeightCm !== null &&
    calibration.estimatedVerticalHeightCm >= 180;

  const refLabelShort =
    refType === 'A4_PAPER'
      ? 'A4 打印纸'
      : refType === 'ID1_ACCESS_CARD'
        ? '标准门禁卡'
        : '无参照物';

  const uiScale = Math.max(0.55, Math.min(imgSize.w, imgSize.h) / 960);

  const refCenter = useMemo(() => {
    if (!refCorners) return null;
    const cx = (refCorners[0][0] + refCorners[1][0] + refCorners[2][0] + refCorners[3][0]) / 4;
    const maxY = Math.max(refCorners[0][1], refCorners[1][1], refCorners[2][1], refCorners[3][1]);
    const halfW = 144 * uiScale;
    return [
      Math.max(halfW + 10 * uiScale, Math.min(imgSize.w - halfW - 10 * uiScale, cx)),
      Math.min(imgSize.h - 24 * uiScale, maxY + 34 * uiScale),
    ] as const;
  }, [refCorners, imgSize.w, imgSize.h, uiScale]);

  const isDualActive = Boolean(
    allowSecondaryForField && measureSecondary && sceneCfg.secondaryLabelZh,
  );
  const hasDualResult = isDualActive && calibration.secondarySpanCm !== null;
  const activeTargetSummary = isDualActive
    ? `${activeFieldOpt.shortZh} + ${sceneCfg.secondaryLabelZh!.replace(/^最窄/, '')}`
    : activeFieldOpt.labelZh;

  const orientationBadgeLabel = (() => {
    if (refType === 'NONE' || !refCorners) return null;
    const eff = orientationOverride === 'AUTO' ? calibration.detectedOrientation : orientationOverride;
    if (!eff) return null;
    const dims =
      refType === 'A4_PAPER'
        ? eff === 'LANDSCAPE'
          ? '横放 29.7×21'
          : '竖放 21×29.7'
        : eff === 'LANDSCAPE'
          ? '横放 8.56×5.4'
          : '竖放 5.4×8.56';
    return orientationOverride === 'AUTO' ? dims : `${dims}（已锁定）`;
  })();

  const renderResultCard = () => {
    if (needsEndpointAlign) {
      return (
        <div className="rounded-[var(--radius-card)] border border-[#D8C5A0] bg-[#FBF6EA] p-3.5">
          <div className="flex items-center justify-between gap-2">
            <Badge tone="warn" className="font-semibold">
              比例尺已锁定 · 请先对齐两端点
            </Badge>
            <span className="font-mono-tech text-[11.5px] text-[#786545]">
              {zoomFactor.toFixed(1)}× · 约{' '}
              {Math.round(calibration.effectiveFocal35mm ?? 26 * zoomFactor)}mm
            </span>
          </div>

          <div className="mt-2.5 space-y-2">
            <div className="flex items-baseline justify-between border-b border-[#E7D8BA] pb-1.5">
              <span className="text-[12.5px] text-[#5C5E55]">当前标尺跨度（未对齐）</span>
              <span className="font-mono-tech text-[20px] font-semibold text-[#6E5425]">
                {calibration.primarySpanCm?.toFixed(1)} cm
              </span>
            </div>
            <p className="m-0 text-[12px] leading-snug text-[#5C4924]">
              已通过 {refLabelShort} 锁定地面比例尺；请拖动图中<strong>左右两个圆点</strong>精准贴齐「
              {activeFieldOpt.labelZh}」两侧内边缘，再填入实测尺寸。
            </p>
            <Button
              variant="secondary"
              size="xs"
              onClick={() => setHasDraggedEndpoint(true)}
            >
              当前圆点已对齐，直接确认 {calibration.primarySpanCm?.toFixed(1)} cm
            </Button>
          </div>
        </div>
      );
    }

    if (isCalibrated) {
      const reviewWarn =
        calibration.orientationAmbiguous || calibration.qualityTier === 'REVIEW';
      return (
        <div
          className={`rounded-[var(--radius-card)] border p-3.5 ${
            reviewWarn
              ? 'border-[#D8C5A0] bg-[#FBF6EA]'
              : 'border-[#23533A]/35 bg-[#EDF4EF]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <Badge tone={reviewWarn ? 'warn' : 'pass'} className="font-semibold">
              {reviewWarn
                ? '已标定 · 建议核对纸张横竖方向'
                : isCustomPhoto && autoJambSnapped && !hasDraggedEndpoint
                  ? '已识别比例尺并自动对齐通道边界'
                  : manualRefLocked
                    ? '手动标定参照通过'
                    : '自动识别通过'}
            </Badge>
            <span className="font-mono-tech text-[11.5px] text-[#5C5E55]">
              {zoomFactor.toFixed(1)}× · 约{' '}
              {Math.round(calibration.effectiveFocal35mm ?? 26 * zoomFactor)}mm
            </span>
          </div>

          <div className="mt-2.5 space-y-1.5">
            <div className="flex items-baseline justify-between border-b border-[#CFE0D4] pb-1.5">
              <span className="text-[12.5px] text-[#5C5E55]">{activeFieldOpt.labelZh}</span>
              <span className="font-mono-tech text-[22px] font-semibold text-[#1F211C]">
                {calibration.primarySpanCm?.toFixed(1)} cm
                <span className="ml-1 text-[12px] font-normal text-[#5C5E55]">
                  ±{calibration.primaryUncertaintyCm?.toFixed(1)}
                </span>
              </span>
            </div>

            {hasDualResult && calibration.secondarySpanCm !== null && sceneCfg.secondaryLabelZh && (
              <div className="flex items-baseline justify-between border-b border-[#CFE0D4] pb-1.5">
                <span className="text-[12.5px] text-[#5C5E55]">{sceneCfg.secondaryLabelZh}</span>
                <span className="font-mono-tech text-[17px] font-semibold text-[#1F211C]">
                  {calibration.secondarySpanCm.toFixed(1)} cm
                </span>
              </div>
            )}

            {calibration.conservativePrimaryCm !== null &&
              calibration.primaryUncertaintyCm !== null && (
                <div className="text-[12px] text-[#23533A]">
                  保守下界：{calibration.conservativePrimaryCm.toFixed(1)} cm（填入后按 ±
                  {calibration.primaryUncertaintyCm.toFixed(1)} cm 误差带核验）
                </div>
              )}

            {reviewWarn && (
              <p className="m-0 text-[11.5px] leading-snug text-[#7A480E]">
                当前拍摄角度接近正交临界，请核对上方「横放/竖放」是否与实地一致，可一键切换校正。
              </p>
            )}
          </div>
        </div>
      );
    }

    if (isCoarseNoRef) {
      return (
        <div className="rounded-[var(--radius-card)] border border-[#D8C5A0] bg-[#FBF6EA] p-3.5">
          <div className="flex items-center justify-between gap-2">
            <Badge tone="warn" className="font-semibold">
              无参照粗估 · 仅供参考
            </Badge>
            <span className="font-mono-tech text-[11.5px] text-[#786545]">
              {zoomFactor.toFixed(1)}× 视场推算
            </span>
          </div>

          <div className="mt-2.5 space-y-1.5">
            <div className="flex items-baseline justify-between border-b border-[#E7D8BA] pb-1.5">
              <span className="text-[12.5px] text-[#5C5E55]">{activeFieldOpt.labelZh}</span>
              <span className="font-mono-tech text-[21px] font-semibold text-[#1F211C]">
                约 {calibration.primarySpanCm?.toFixed(1)} cm
                <span className="ml-1 text-[12px] font-normal text-[#8A611C]">
                  ±{calibration.primaryUncertaintyCm?.toFixed(1)}
                </span>
              </span>
            </div>

            {hasDualResult && calibration.secondarySpanCm !== null && sceneCfg.secondaryLabelZh && (
              <div className="flex items-baseline justify-between border-b border-[#E7D8BA] pb-1.5">
                <span className="text-[12.5px] text-[#5C5E55]">{sceneCfg.secondaryLabelZh}</span>
                <span className="font-mono-tech text-[17px] font-semibold text-[#1F211C]">
                  约 {calibration.secondarySpanCm.toFixed(1)} cm
                </span>
              </div>
            )}

            <p className="m-0 text-[12px] leading-snug text-[#6E5425]">
              未放地面参照物，按手机视场粗估误差较大，结果仅供参考；如需精确验算，建议平放 A4 纸或门禁卡重拍。
            </p>
          </div>
        </div>
      );
    }

    if (isDetectedHighError) {
      return (
        <div className="rounded-[var(--radius-card)] border border-[#D8C5A0] bg-[#FBF6EA] p-3.5">
          <div className="flex items-center justify-between gap-2">
            <Badge tone="warn" className="font-semibold">
              已识别 {refLabelShort} · 当前误差偏大
            </Badge>
            <span className="font-mono-tech text-[11.5px] text-[#786545]">
              {calibration.primarySpanCm?.toFixed(1)} ± {calibration.primaryUncertaintyCm?.toFixed(1)} cm
            </span>
          </div>
          <p className="mt-2 mb-2.5 text-[12.5px] leading-snug text-[#5C4924]">
            测量线离参照物所在地面过远或参照物过小导致误差偏大；请拉近距离重拍，或将参照物移至门洞中线地面。
          </p>
          <div className="flex flex-wrap gap-1.5">
            <Button variant="secondary" size="xs" onClick={() => setEditRefCorners(true)}>
              微调参照四角
            </Button>
            <Button variant="secondary" size="xs" onClick={() => setRefType('NONE')}>
              改用无参照粗估
            </Button>
          </div>
        </div>
      );
    }

    const isInvalidQuad =
      Boolean(refCorners) && calibration.status === 'REJECTED_DEGENERATE';

    return (
      <div className="rounded-[var(--radius-card)] border border-[#D8C5A0] bg-[#FBF6EA] p-3.5">
        <div className="flex items-center justify-between gap-2">
          <Badge tone="warn" className="font-semibold">
            {isInvalidQuad
              ? `${refLabelShort} 方向或角点几何校验未通过`
              : `暂未自动检出 ${refLabelShort}`}
          </Badge>
        </div>
        <p className="mt-2 mb-2.5 text-[12.5px] leading-snug text-[#5C4924]">
          {isInvalidQuad && orientationOverride !== 'AUTO'
            ? `已锁定「${orientationOverride === 'LANDSCAPE' ? '横放' : '竖放'}」但与画面中 ${refLabelShort} 透视比例不符，请切回自动方向或微调四角。`
            : calibration.messageZh ||
              '照片中未检出完整平铺的标定物，可点击下方按钮在图中轻点纸张/卡片位置手动吸附，或改用无参照粗估。'}
        </p>
        <div className="flex flex-wrap gap-1.5">
          {isInvalidQuad && orientationOverride !== 'AUTO' && (
            <Button
              variant="secondary"
              size="xs"
              onClick={() => setOrientationOverride('AUTO')}
            >
              <FlipHorizontal2 className="h-3.5 w-3.5 text-[#7C5D43]" aria-hidden="true" />
              <span>恢复自动方向</span>
            </Button>
          )}
          {isInvalidQuad && refType !== 'NONE' && (
            <Button
              variant="secondary"
              size="xs"
              onClick={() => setEditRefCorners(true)}
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-[#7C5D43]" aria-hidden="true" />
              <span>微调参照四角</span>
            </Button>
          )}
          {!isInvalidQuad && refType !== 'NONE' && (
            <Button
              variant="secondary"
              size="xs"
              onClick={() => setRoiSnapMode((v) => !v)}
            >
              <Crosshair className="h-3.5 w-3.5 text-[#7C5D43]" aria-hidden="true" />
              <span>{roiSnapMode ? '请在图中点击参照物' : '点图定位参照物'}</span>
            </Button>
          )}
          {isCustomPhoto && (
            <Button
              variant="secondary"
              size="xs"
              disabled={aiLocateBusy}
              onClick={handleRequestSemanticLocate}
            >
              <Wand2 className="h-3.5 w-3.5 text-[#7C5D43]" aria-hidden="true" />
              <span>{aiLocateBusy ? '定位中…' : '语义辅助定位'}</span>
            </Button>
          )}
          <Button variant="secondary" size="xs" onClick={() => setRefType('NONE')}>
            无参照粗估
          </Button>
        </div>
      </div>
    );
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#1F211C]/55 backdrop-blur-[2px]" />
        <Dialog.Content className="fixed inset-0 z-50 flex h-[100dvh] w-screen flex-col overflow-hidden bg-[#FFFDF7] sm:inset-auto sm:top-1/2 sm:left-1/2 sm:h-auto sm:max-h-[92vh] sm:w-[95vw] sm:max-w-[900px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[var(--radius-modal)] sm:border sm:border-[#D6D0C3] sm:shadow-2xl">
          {/* Compact Header */}
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#EAE5D9] bg-[#FAF7F0] px-4 py-2.5 sm:px-5 sm:py-3">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <Camera className="h-4 w-4 shrink-0 text-[#7C5D43]" aria-hidden="true" />
              <Dialog.Title className="font-serif-muye truncate text-[16px] font-semibold text-[#1F211C] sm:text-[18px]">
                拍照自动测宽 · {sceneCfg.labelZh}
              </Dialog.Title>
              {targetScene === 'STAIR' && (
                <Badge tone="neutral" className="shrink-0">
                  {STAIR_TURN_LABELS[stairTurnType]}
                </Badge>
              )}
              <Badge tone="neutral" className="hidden shrink-0 sm:inline-flex">
                回填：{activeTargetSummary}
              </Badge>
            </div>
            <Dialog.Description className="sr-only">
              先确认当前场景的测量项、地面标定物与镜头倍数，再拍照上传并对齐门框或墙角边缘
            </Dialog.Description>
            <Dialog.Close asChild>
              <Button variant="secondary" size="icon" aria-label="关闭测宽窗口">
                <X className="h-4 w-4" aria-hidden="true" />
              </Button>
            </Dialog.Close>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto px-3.5 py-3 sm:px-5 sm:py-4">
            <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-12 lg:gap-4">
              {/* STEP 1: Setup Controls */}
              <div className="flex flex-col gap-3 lg:col-span-5">
                <div className="space-y-2.5 rounded-[var(--radius-card)] border border-[#E2DCCF] bg-[#FAF7F0] p-3">
                  {/* Step 1: Target Field (locked to the scene already selected outside) */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-[12px] font-semibold text-[#1F211C]">
                        1. 本次测量项
                      </label>
                      <span className="truncate text-[11px] font-medium text-[#7C5D43]">
                        {sceneCfg.fieldOptions.length > 1 ? '同平面单拍最准' : `回填：${activeFieldOpt.labelZh}`}
                      </span>
                    </div>
                    {sceneCfg.fieldOptions.length > 1 ? (
                      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="选择本次测量项">
                        {sceneCfg.fieldOptions.map((opt) => {
                          const active = opt.key === activeFieldOpt.key;
                          return (
                            <button
                              key={opt.key}
                              type="button"
                              role="radio"
                              aria-checked={active}
                              onClick={() => handleSelectTargetField(opt.key)}
                              className={`cursor-pointer rounded-[var(--radius-sm)] px-2.5 py-1 text-[12px] font-medium transition-transform duration-150 active:scale-[0.97] ${
                                active
                                  ? 'bg-[#23533A] text-[#FFFDF7] shadow-xs'
                                  : 'bg-[#FFFDF7] text-[#3F4139] ring-1 ring-[#D6D0C3] hover:bg-[#F3EFE6]'
                              }`}
                            >
                              {opt.shortZh}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <span className="inline-flex items-center rounded-[var(--radius-sm)] bg-[#23533A] px-2.5 py-1 text-[12px] font-medium text-[#FFFDF7]">
                          {activeFieldOpt.shortZh}
                        </span>
                      </div>
                    )}
                    <p className="m-0 text-[11px] leading-snug text-[#6B6B63]">
                      {activeFieldOpt.tipZh}
                    </p>
                  </div>

                  {/* Synced Real-Scene Measurement Position Guide (updates live with scene, stair turn type & targetField) */}
                  <div className="overflow-hidden rounded-[var(--radius-md)] border border-[#E2DCCF] bg-[#FFFDF7]">
                    <div className="flex items-center justify-between gap-2 border-b border-[#EFEAE0] bg-[#F7F3EA] px-2.5 py-1 text-[11px]">
                      <span className="font-medium text-[#3F4139]">
                        拍摄位置示意 · {sceneCfg.labelZh}
                        {targetScene === 'STAIR' ? `（${STAIR_TURN_LABELS[stairTurnType]}）` : ''}
                      </span>
                      <span className="font-medium text-[#23533A]">{activeFieldOpt.shortZh}</span>
                    </div>
                    <svg
                      viewBox="0 0 600 400"
                      className="block aspect-[3/2] w-full select-none bg-[#F7F4EC]"
                      role="img"
                      aria-label={`${sceneCfg.labelZh}${activeFieldOpt.shortZh}拍摄位置示意图`}
                    >
                      <defs>
                        <filter id="calib-guide-shadow" x="-15%" y="-25%" width="130%" height="160%">
                          <feDropShadow dx="0" dy="1.5" stdDeviation="2.2" floodColor="#1F211C" floodOpacity="0.18" />
                        </filter>
                      </defs>
                      <image
                        href={getSceneImagePath(targetScene, stairTurnType)}
                        x={0}
                        y={0}
                        width={600}
                        height={400}
                        preserveAspectRatio="xMidYMid slice"
                      />
                      {guideCallouts
                        .filter((c) => c.fieldKey !== activeFieldOpt.guideFieldKey)
                        .map((item) => {
                          const optKey = guideFieldToOptionKey.get(item.fieldKey);
                          return (
                            <PhotoMeasureOverlayItem
                              key={item.fieldKey}
                              item={item}
                              active={false}
                              showValue={false}
                              pillScale={1.12}
                              muted
                              filterId="calib-guide-shadow"
                              onSelectField={optKey ? () => handleSelectTargetField(optKey) : undefined}
                            />
                          );
                        })}
                      {guideCallouts
                        .filter((c) => c.fieldKey === activeFieldOpt.guideFieldKey)
                        .map((item) => (
                          <PhotoMeasureOverlayItem
                            key={item.fieldKey}
                            item={item}
                            active
                            showValue={false}
                            pillScale={1.3}
                            filterId="calib-guide-shadow"
                          />
                        ))}
                    </svg>
                  </div>

                  {/* Step 2 & 3: Ref & Zoom (compact 2-col row on both mobile and desktop) */}
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <label className="block text-[12px] font-semibold text-[#1F211C]">
                        2. 地面标定物
                      </label>
                      <Select
                        value={refType}
                        onValueChange={(v) => {
                          setRefType(v as CalibrationRefType);
                          setManualRefLocked(false);
                          setRoiSnapMode(false);
                          setEditRefCorners(false);
                          setOrientationOverride('AUTO');
                        }}
                      >
                        <SelectTrigger size="sm" aria-label="选择地面标定物">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem
                            value="A4_PAPER"
                            description="21.0 × 29.7 cm · 自动识别最稳，误差最小"
                          >
                            A4 打印纸
                          </SelectItem>
                          <SelectItem
                            value="ID1_ACCESS_CARD"
                            description="8.56 × 5.40 cm · 请勿拍身份证或银行卡信息面"
                          >
                            标准门禁卡
                          </SelectItem>
                          <SelectItem
                            value="NONE"
                            description="不放参照物也可估算，误差较大仅供参考"
                          >
                            无参照物
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1">
                      <label className="block text-[12px] font-semibold text-[#1F211C]">
                        3. 镜头缩放倍数
                      </label>
                      <Select value={zoomPreset} onValueChange={setZoomPreset}>
                        <SelectTrigger size="sm" aria-label="选择手机镜头缩放倍数">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {ZOOM_PRESET_OPTIONS.map((opt) => (
                            <SelectItem
                              key={opt.value}
                              value={opt.value}
                              description={opt.desc}
                            >
                              {opt.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  {zoomPreset === 'custom' && (
                    <div className="flex items-center gap-2 pt-0.5">
                      <span className="shrink-0 text-[12px] text-[#5C5E55]">自定义倍率</span>
                      <div className="flex h-9 flex-1 items-center overflow-hidden rounded-[var(--radius-md)] border border-[#CFC8B9] bg-[#FFFDF7]">
                        <input
                          type="text"
                          inputMode="decimal"
                          aria-label="输入自定义镜头缩放倍数"
                          value={customZoomText}
                          onChange={(e) => {
                            const raw = e.target.value.replace(/[^\d.]/g, '');
                            setCustomZoomText(raw);
                          }}
                          placeholder="如 0.6"
                          className="font-mono-tech h-full min-w-0 flex-1 bg-transparent px-2.5 text-[15px] font-semibold text-[#1F211C] focus:outline-none"
                        />
                        <span className="border-l border-[#EAE4D7] bg-[#F8F5EE] px-2.5 text-[12px] text-[#6B6B63]">
                          ×
                        </span>
                      </div>
                    </div>
                  )}

                  {zoomFactor < 0.85 && (
                    <p className="m-0 rounded-[var(--radius-sm)] bg-[#FFFDF7] px-2.5 py-1.5 text-[11.5px] leading-snug text-[#5C5E55] ring-1 ring-[#E2DCCF]">
                      已按 {zoomFactor.toFixed(1)}× 广角视场（等效约{' '}
                      {Math.round(calibration.effectiveFocal35mm ?? 26 * zoomFactor)} mm）启用径向去畸变并计入误差带。
                    </p>
                  )}
                </div>

                {/* Desktop Result Card */}
                <div className="hidden lg:block">{renderResultCard()}</div>
              </div>

              {/* STEP 2: Upload & Interactive Photo Canvas */}
              <div className="flex flex-col gap-2 lg:col-span-7">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                    {(detectInfo.state === 'AUTO_OK' || detectInfo.state === 'MANUAL_OK') && (
                      <Badge tone="pass" className="font-medium">
                        <Sparkles className="h-3 w-3" aria-hidden="true" />
                        <span>
                          {detectInfo.state === 'MANUAL_OK' ? '手动锁定' : '已识别'} {refLabelShort}
                          {detectInfo.ms ? ` (${detectInfo.ms} ms)` : ''}
                        </span>
                      </Badge>
                    )}
                    {detectInfo.state === 'NO_REF' && (
                      <Badge tone="warn" className="font-medium">
                        <Info className="h-3 w-3" aria-hidden="true" />
                        <span>无参照粗估 · 仅供参考</span>
                      </Badge>
                    )}
                    {detectInfo.state === 'NOT_FOUND' && (
                      <Badge tone="warn" className="font-medium">
                        <Info className="h-3 w-3" aria-hidden="true" />
                        <span>未检出 {refLabelShort}</span>
                      </Badge>
                    )}
                    {detectInfo.state === 'SCANNING' && (
                      <Badge tone="neutral">正在识别标定物…</Badge>
                    )}
                    {orientationBadgeLabel && (
                      <button
                        type="button"
                        onClick={handleToggleOrientationLock}
                        title="点击切换参照物横放/竖放假设"
                        className="inline-flex cursor-pointer items-center gap-1 rounded-[var(--radius-sm)] border border-[#D6D0C3] bg-[#FFFDF7] px-2 py-0.5 text-[11px] font-medium text-[#3F4139] transition-transform duration-150 hover:bg-[#FAF7F0] active:scale-[0.97]"
                      >
                        <FlipHorizontal2 className="h-3 w-3 text-[#7C5D43]" aria-hidden="true" />
                        <span>{orientationBadgeLabel}</span>
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {isCustomPhoto && (
                      <Button variant="ghost" size="xs" onClick={handleRestoreSample}>
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>恢复示例</span>
                      </Button>
                    )}
                    <Button
                      variant="primary"
                      size="xs"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>拍照 / 上传照片</span>
                    </Button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleUploadCustomPhoto}
                      className="sr-only"
                    />
                  </div>
                </div>

                {/* Contextual guidance bar */}
                {roiSnapMode && (
                  <div className="flex items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[#23533A]/40 bg-[#EDF4EF] px-3 py-2 text-[12px] font-medium text-[#1F4A33]">
                    <span className="inline-flex items-center gap-1.5">
                      <Crosshair className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>请直接轻点照片中地面 {refLabelShort} 的中心，系统将局部吸附四角。</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setRoiSnapMode(false)}
                      className="cursor-pointer text-[11.5px] underline underline-offset-2"
                    >
                      取消
                    </button>
                  </div>
                )}

                {!roiSnapMode &&
                  isCustomPhoto &&
                  (detectInfo.state === 'AUTO_OK' || detectInfo.state === 'MANUAL_OK') &&
                  !hasDraggedEndpoint && (
                    <div
                      className={`flex items-center gap-2 rounded-[var(--radius-md)] border px-3 py-2 text-[12px] font-medium ${
                        autoJambSnapped
                          ? 'border-[#23533A]/30 bg-[#EDF4EF] text-[#1F4A33]'
                          : 'border-[#B07219]/45 bg-[#FBF6EA] text-[#5C4422]'
                      }`}
                    >
                      <MoveHorizontal
                        className={`h-4 w-4 shrink-0 ${autoJambSnapped ? 'text-[#23533A]' : 'text-[#B07219]'}`}
                        aria-hidden="true"
                      />
                      <span>
                        {autoJambSnapped ? (
                          <>
                            已自动标定地面比例尺并初对齐「{activeFieldOpt.shortZh}」两侧内边界，可拖动
                            <strong>左右圆点</strong>微调。
                          </>
                        ) : (
                          <>
                            地面比例尺已锁定，请拖动图中<strong>左右两个圆点</strong>对齐「
                            {activeFieldOpt.labelZh}」两侧内边缘。
                          </>
                        )}
                      </span>
                    </div>
                  )}

                {aiLocateNote && (
                  <div className="rounded-[var(--radius-sm)] border border-[#E2DCCF] bg-[#FAF7F0] px-2.5 py-1.5 text-[11.5px] text-[#5C5E55]">
                    {aiLocateNote}
                  </div>
                )}

                {/* Unclipped Aspect-Preserving Canvas */}
                <div className="relative flex items-center justify-center overflow-hidden rounded-[var(--radius-card)] border border-[#D6D0C3] bg-[#EAE5D9] p-2">
                  <svg
                    ref={svgRef}
                    viewBox={`0 0 ${imgSize.w} ${imgSize.h}`}
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    onPointerCancel={handlePointerUp}
                    className={`h-[260px] w-auto max-w-full touch-none select-none overflow-hidden rounded-[var(--radius-md)] shadow-sm sm:h-[430px] ${
                      roiSnapMode ? 'cursor-crosshair' : ''
                    }`}
                  >
                    <image href={imageUrl} x="0" y="0" width={imgSize.w} height={imgSize.h} />

                    {/* Auto-detected or fine-adjustable reference outline */}
                    {refCorners && refType !== 'NONE' && (
                      <g className={editRefCorners ? '' : 'pointer-events-none'}>
                        <polygon
                          points={refCorners.map((p) => `${p[0]},${p[1]}`).join(' ')}
                          fill="rgba(35, 83, 58, 0.22)"
                          stroke="#22C55E"
                          strokeWidth={5.5 * uiScale}
                        />
                        {editRefCorners &&
                          refCorners.map((corner, idx) => (
                            <g key={idx} className="cursor-grab active:cursor-grabbing">
                              <circle
                                cx={corner[0]}
                                cy={corner[1]}
                                r={22 * uiScale}
                                fill="rgba(34, 197, 94, 0.25)"
                                stroke="#FFFDF7"
                                strokeWidth={2 * uiScale}
                              />
                              <circle
                                cx={corner[0]}
                                cy={corner[1]}
                                r={11 * uiScale}
                                fill="#15803D"
                                stroke="#FFFDF7"
                                strokeWidth={3.5 * uiScale}
                              />
                            </g>
                          ))}
                        {refCenter && (
                          <g className="pointer-events-none">
                            <rect
                              x={refCenter[0] - 132 * uiScale}
                              y={refCenter[1] - 26 * uiScale}
                              width={264 * uiScale}
                              height={42 * uiScale}
                              rx={8 * uiScale}
                              fill="rgba(26, 46, 34, 0.94)"
                            />
                            <text
                              x={refCenter[0]}
                              y={refCenter[1] + 4 * uiScale}
                              textAnchor="middle"
                              fill="#ECFDF3"
                              fontSize={22 * uiScale}
                              fontFamily="var(--sans)"
                              fontWeight="600"
                            >
                              {editRefCorners ? '拖动四角微调' : `${manualRefLocked ? '已锁定' : '自动识别'}：${refLabelShort}`}
                            </text>
                          </g>
                        )}
                      </g>
                    )}

                    {/* Primary measurement caliper line */}
                    <g>
                      <line
                        x1={primarySeg[0][0]}
                        y1={primarySeg[0][1]}
                        x2={primarySeg[1][0]}
                        y2={primarySeg[1][1]}
                        stroke="#FFFDF7"
                        strokeWidth={8.5 * uiScale}
                      />
                      <line
                        x1={primarySeg[0][0]}
                        y1={primarySeg[0][1]}
                        x2={primarySeg[1][0]}
                        y2={primarySeg[1][1]}
                        stroke={isCoarseNoRef || needsEndpointAlign ? '#B07219' : '#7C5D43'}
                        strokeWidth={5 * uiScale}
                        strokeDasharray={
                          isCoarseNoRef || needsEndpointAlign
                            ? `${14 * uiScale} ${8 * uiScale}`
                            : undefined
                        }
                      />
                      {primarySeg.map((pt, idx) => (
                        <g
                          key={idx}
                          role="slider"
                          tabIndex={0}
                          aria-label={`${idx === 0 ? '左侧' : '右侧'}测量端点，可用方向键微调`}
                          aria-valuenow={Math.round(pt[0])}
                          onKeyDown={(ev) => {
                            const step = ev.shiftKey ? 5 : 1;
                            if (ev.key === 'ArrowLeft') {
                              ev.preventDefault();
                              nudgePrimaryHandle(idx as 0 | 1, -step, 0);
                            } else if (ev.key === 'ArrowRight') {
                              ev.preventDefault();
                              nudgePrimaryHandle(idx as 0 | 1, step, 0);
                            } else if (ev.key === 'ArrowUp') {
                              ev.preventDefault();
                              nudgePrimaryHandle(idx as 0 | 1, 0, -step);
                            } else if (ev.key === 'ArrowDown') {
                              ev.preventDefault();
                              nudgePrimaryHandle(idx as 0 | 1, 0, step);
                            }
                          }}
                          className="cursor-grab focus:outline-none active:cursor-grabbing"
                        >
                          <line
                            x1={pt[0]}
                            y1={pt[1] - 32 * uiScale}
                            x2={pt[0]}
                            y2={pt[1] + 32 * uiScale}
                            stroke="#FFFDF7"
                            strokeWidth={6 * uiScale}
                            strokeLinecap="round"
                            opacity="0.9"
                          />
                          <line
                            x1={pt[0]}
                            y1={pt[1] - 30 * uiScale}
                            x2={pt[0]}
                            y2={pt[1] + 30 * uiScale}
                            stroke="#1F2A22"
                            strokeWidth={2.8 * uiScale}
                            strokeLinecap="round"
                          />
                          <circle
                            cx={pt[0]}
                            cy={pt[1]}
                            r={26 * uiScale}
                            fill="rgba(124, 93, 67, 0.22)"
                            stroke="#FFFDF7"
                            strokeWidth={2 * uiScale}
                          />
                          <circle
                            cx={pt[0]}
                            cy={pt[1]}
                            r={16 * uiScale}
                            fill="#1F2A22"
                            stroke="#FFFDF7"
                            strokeWidth={4 * uiScale}
                          />
                          <circle cx={pt[0]} cy={pt[1]} r={4.5 * uiScale} fill="#FFFDF7" />
                        </g>
                      ))}
                      <rect
                        x={Math.max(
                          12 * uiScale,
                          Math.min(
                            imgSize.w - 304 * uiScale,
                            (primarySeg[0][0] + primarySeg[1][0]) / 2 - 146 * uiScale,
                          ),
                        )}
                        y={Math.max(
                          8 * uiScale,
                          (primarySeg[0][1] + primarySeg[1][1]) / 2 - 68 * uiScale,
                        )}
                        width={292 * uiScale}
                        height={42 * uiScale}
                        rx={8 * uiScale}
                        fill={needsEndpointAlign ? '#8A5A12' : '#1F2A22'}
                      />
                      <text
                        x={Math.max(
                          158 * uiScale,
                          Math.min(
                            imgSize.w - 158 * uiScale,
                            (primarySeg[0][0] + primarySeg[1][0]) / 2,
                          ),
                        )}
                        y={
                          Math.max(
                            8 * uiScale,
                            (primarySeg[0][1] + primarySeg[1][1]) / 2 - 68 * uiScale,
                          ) +
                          30 * uiScale
                        }
                        textAnchor="middle"
                        fill="#FFFDF7"
                        fontSize={22 * uiScale}
                        fontFamily="var(--sans)"
                        fontWeight="600"
                      >
                        {needsEndpointAlign
                          ? '请拖动两端对齐通道内边'
                          : `${activeFieldOpt.shortZh} ${
                              calibration.primarySpanCm
                                ? `${isCoarseNoRef ? '约' : ''}${calibration.primarySpanCm.toFixed(1)}cm`
                                : '--'
                            }`}
                      </text>
                    </g>

                    {/* Optional secondary measurement line */}
                    {secondarySeg &&
                      allowSecondaryForField &&
                      sceneCfg.secondaryLabelZh &&
                      measureSecondary && (
                        <g>
                          <line
                            x1={secondarySeg[0][0]}
                            y1={secondarySeg[0][1]}
                            x2={secondarySeg[1][0]}
                            y2={secondarySeg[1][1]}
                            stroke="#FFFDF7"
                            strokeWidth={7.5 * uiScale}
                            opacity="0.75"
                          />
                          <line
                            x1={secondarySeg[0][0]}
                            y1={secondarySeg[0][1]}
                            x2={secondarySeg[1][0]}
                            y2={secondarySeg[1][1]}
                            stroke="#9A5B13"
                            strokeWidth={5 * uiScale}
                            strokeDasharray={`${12 * uiScale} ${7 * uiScale}`}
                          />
                          {secondarySeg.map((pt, idx) => (
                            <g key={idx} className="cursor-grab active:cursor-grabbing">
                              <circle
                                cx={pt[0]}
                                cy={pt[1]}
                                r={24 * uiScale}
                                fill="rgba(154, 91, 19, 0.2)"
                                stroke="#FFFDF7"
                                strokeWidth={2 * uiScale}
                              />
                              <circle
                                cx={pt[0]}
                                cy={pt[1]}
                                r={15 * uiScale}
                                fill="#9A5B13"
                                stroke="#FFFDF7"
                                strokeWidth={4 * uiScale}
                              />
                            </g>
                          ))}
                          <rect
                            x={Math.max(
                              12 * uiScale,
                              Math.min(
                                imgSize.w - 284 * uiScale,
                                (secondarySeg[0][0] + secondarySeg[1][0]) / 2 - 136 * uiScale,
                              ),
                            )}
                            y={Math.max(
                              8 * uiScale,
                              (secondarySeg[0][1] + secondarySeg[1][1]) / 2 - 54 * uiScale,
                            )}
                            width={272 * uiScale}
                            height={42 * uiScale}
                            rx={8 * uiScale}
                            fill="#1F211C"
                          />
                          <text
                            x={Math.max(
                              148 * uiScale,
                              Math.min(
                                imgSize.w - 148 * uiScale,
                                (secondarySeg[0][0] + secondarySeg[1][0]) / 2,
                              ),
                            )}
                            y={
                              Math.max(
                                8 * uiScale,
                                (secondarySeg[0][1] + secondarySeg[1][1]) / 2 - 54 * uiScale,
                              ) +
                              30 * uiScale
                            }
                            textAnchor="middle"
                            fill="#FFFDF7"
                            fontSize={23 * uiScale}
                            fontFamily="var(--sans)"
                            fontWeight="600"
                          >
                            {sceneCfg.secondaryLabelZh.replace(/^最窄/, '')}{' '}
                            {calibration.secondarySpanCm
                              ? `${isCoarseNoRef ? '约' : ''}${calibration.secondarySpanCm.toFixed(1)}cm`
                              : '--'}
                          </text>
                        </g>
                      )}
                  </svg>

                  {dragTarget && (
                    <div className="pointer-events-none absolute top-2.5 right-2.5 overflow-hidden rounded-[var(--radius-md)] border-2 border-[#FFFDF7] bg-[#1F211C] p-1 shadow-lg">
                      <canvas
                        ref={loupeCanvasRef}
                        width={88}
                        height={88}
                        className="block rounded-[var(--radius-xs)]"
                      />
                      <div className="font-mono-tech mt-0.5 text-center text-[10px] text-[#FFFDF7]">
                        4× 对齐放大镜
                      </div>
                    </div>
                  )}
                </div>

                {/* Compact Canvas Action Strip: Manual ROI snap, corner fine-adjust & optional secondary line */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {refType !== 'NONE' && (
                      <>
                        <Button
                          variant={roiSnapMode ? 'primary' : 'secondary'}
                          size="xs"
                          onClick={() => {
                            setRoiSnapMode((v) => !v);
                            setEditRefCorners(false);
                          }}
                        >
                          <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{roiSnapMode ? '点图中纸张' : '点选参照'}</span>
                        </Button>
                        {refCorners && (
                          <Button
                            variant={editRefCorners ? 'primary' : 'secondary'}
                            size="xs"
                            onClick={() => {
                              setEditRefCorners((v) => !v);
                              setRoiSnapMode(false);
                            }}
                          >
                            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{editRefCorners ? '完成微调角点' : '微调参照角'}</span>
                          </Button>
                        )}
                        {manualRefLocked && (
                          <Button
                            variant="ghost"
                            size="xs"
                            onClick={() => {
                              setManualRefLocked(false);
                              setEditRefCorners(false);
                              setRoiSnapMode(false);
                              autoAlignKeyRef.current = '';
                            }}
                          >
                            重跑自动识别
                          </Button>
                        )}
                      </>
                    )}
                    {isCustomPhoto && !autoJambSnapped && (
                      <Button
                        variant="secondary"
                        size="xs"
                        disabled={aiLocateBusy}
                        onClick={handleRequestSemanticLocate}
                      >
                        <Wand2 className="h-3.5 w-3.5 text-[#7C5D43]" aria-hidden="true" />
                        <span>{aiLocateBusy ? '定位中…' : '语义定位'}</span>
                      </Button>
                    )}
                  </div>

                  {allowSecondaryForField && sceneCfg.secondaryLabelZh && (
                    <Button
                      variant="secondary"
                      size="xs"
                      onClick={() => setMeasureSecondary((v) => !v)}
                    >
                      {measureSecondary ? (
                        <span>隐藏「{sceneCfg.secondaryLabelZh.replace(/^最窄/, '')}」线</span>
                      ) : (
                        <>
                          <Plus className="h-3.5 w-3.5 text-[#7C5D43]" aria-hidden="true" />
                          <span>
                            {sceneCfg.secondaryToggleHintZh ?? `同时测${sceneCfg.secondaryLabelZh}`}
                          </span>
                        </>
                      )}
                    </Button>
                  )}
                </div>

                {/* Mobile Result Card */}
                <div className="lg:hidden">{renderResultCard()}</div>
              </div>
            </div>
          </div>

          {/* Footer Action Bar */}
          <div className="safe-pb flex shrink-0 items-center justify-end gap-2.5 border-t border-[#EAE5D9] bg-[#FAF7F0] px-4 py-3 sm:px-5">
            <Dialog.Close asChild>
              <Button variant="secondary" size="md">
                取消
              </Button>
            </Dialog.Close>
            <Button
              variant="primary"
              size="md"
              disabled={!canApply}
              onClick={() => {
                if (!calibration.primarySpanCm) return;
                onApplyMeasurement({
                  targetScene,
                  targetField: activeFieldOpt.key,
                  targetFieldLabelZh: hasDualResult ? activeTargetSummary : activeFieldOpt.labelZh,
                  floorSceneType: sceneCfg.floorSceneType,
                  primaryCm: Math.round(calibration.primarySpanCm * 10) / 10,
                  secondaryCm:
                    hasDualResult && calibration.secondarySpanCm !== null
                      ? Math.round(calibration.secondarySpanCm * 10) / 10
                      : null,
                  verticalHeightCm: fullLintelVisible
                    ? Math.round(calibration.estimatedVerticalHeightCm!)
                    : null,
                  uncertaintyCm:
                    Math.round((calibration.primaryUncertaintyCm ?? 1.0) * 10) / 10,
                  secondaryUncertaintyCm:
                    hasDualResult && calibration.secondaryUncertaintyCm !== null
                      ? Math.round(calibration.secondaryUncertaintyCm * 10) / 10
                      : null,
                  isCoarseNoRef,
                  zoomFactor,
                  labelZh: sceneCfg.labelZh,
                });
                onOpenChange(false);
              }}
            >
              <Check className="h-4 w-4" aria-hidden="true" />
              <span>
                {needsEndpointAlign
                  ? '请先拖动图中圆点对齐边缘'
                  : isCoarseNoRef
                    ? hasDualResult
                      ? '按参考值填入两项'
                      : `按参考值填入「${activeFieldOpt.shortZh}」`
                    : calibration.primarySpanCm
                      ? hasDualResult && calibration.secondarySpanCm !== null
                        ? `填入两项：${calibration.primarySpanCm.toFixed(1)} / ${calibration.secondarySpanCm.toFixed(1)} cm`
                        : `填入「${activeFieldOpt.shortZh}」${calibration.primarySpanCm.toFixed(1)} cm`
                      : `填入「${isDualActive ? activeTargetSummary : activeFieldOpt.shortZh}」`}
              </span>
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
