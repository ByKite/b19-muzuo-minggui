import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  Camera,
  Check,
  Info,
  MoveHorizontal,
  Plus,
  RotateCcw,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {
  autoDetectPassageSpan,
  autoDetectReferenceQuad,
  calibrateFloorPhoto,
  findCalibrationSample,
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

export interface PhotoApplyPayload {
  readonly targetScene: SceneId;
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
  readonly onApplyMeasurement: (payload: PhotoApplyPayload) => void;
}

interface SceneCalibConfig {
  readonly id: SceneId;
  readonly labelZh: string;
  readonly floorSceneType: 'ELEVATOR_FLOOR' | 'CORRIDOR_CORNER';
  readonly primaryLabelZh: string;
  readonly secondaryLabelZh: string | null;
  readonly descriptionZh: string;
  readonly defaultSecondaryOnUpload: boolean;
  readonly secondaryToggleHintZh?: string;
}

const SCENE_CALIB_CONFIGS: readonly SceneCalibConfig[] = [
  {
    id: 'DOORWAY',
    labelZh: '门洞与直通道',
    floorSceneType: 'ELEVATOR_FLOOR',
    primaryLabelZh: '最窄门洞宽',
    secondaryLabelZh: null,
    descriptionZh: '回填：最窄门洞宽（平拍入户门/房门门槛）',
    defaultSecondaryOnUpload: false,
  },
  {
    id: 'ELEVATOR',
    labelZh: '电梯门与轿厢',
    floorSceneType: 'ELEVATOR_FLOOR',
    primaryLabelZh: '最窄电梯门宽',
    secondaryLabelZh: '最窄轿厢深',
    descriptionZh: '回填：最窄电梯门宽（开门拍摄时可同时测轿厢深）',
    defaultSecondaryOnUpload: false,
    secondaryToggleHintZh: '同时测轿厢深（开门时开启）',
  },
  {
    id: 'L_CORRIDOR',
    labelZh: '直角楼道',
    floorSceneType: 'CORRIDOR_CORNER',
    primaryLabelZh: '最窄转弯前廊宽',
    secondaryLabelZh: '最窄转弯后廊宽',
    descriptionZh: '回填：转弯前廊宽 + 转弯后廊宽',
    defaultSecondaryOnUpload: true,
    secondaryToggleHintZh: '同时测转弯后廊宽',
  },
  {
    id: 'T_JUNCTION',
    labelZh: '丁字走廊',
    floorSceneType: 'CORRIDOR_CORNER',
    primaryLabelZh: '最窄主走廊宽',
    secondaryLabelZh: '最窄支路入口宽',
    descriptionZh: '回填：主走廊宽 + 支路入口宽',
    defaultSecondaryOnUpload: true,
    secondaryToggleHintZh: '同时测支路入口宽',
  },
  {
    id: 'STAIR',
    labelZh: '步梯与平台',
    floorSceneType: 'CORRIDOR_CORNER',
    primaryLabelZh: '最窄下梯段宽',
    secondaryLabelZh: '最窄平台宽',
    descriptionZh: '回填：下梯段宽 + 平台宽',
    defaultSecondaryOnUpload: true,
    secondaryToggleHintZh: '同时测平台宽',
  },
];

const ZOOM_PRESET_OPTIONS = [
  { value: '0.5', label: '0.5× 超广角', desc: '视野最广，适合极窄走廊' },
  { value: '0.6', label: '0.6× 广角', desc: '可拍更多墙面，已自动补偿广角误差' },
  { value: '1.0', label: '1.0× 标准主摄', desc: '畸变最小，测量最准（推荐）' },
  { value: '1.5', label: '1.5× 中焦', desc: '适合较远距离取景' },
  { value: '2.0', label: '2.0× 长焦', desc: '适合长通道远端拍摄' },
  { value: 'custom', label: '自定义倍数…', desc: '手动输入手机当前缩放倍率' },
] as const;

type DragTarget =
  | { readonly kind: 'PRIMARY'; readonly index: 0 | 1 }
  | { readonly kind: 'SECONDARY'; readonly index: 0 | 1 }
  | null;

function getSceneConfig(sceneId: SceneId): SceneCalibConfig {
  return SCENE_CALIB_CONFIGS.find((c) => c.id === sceneId) ?? SCENE_CALIB_CONFIGS[2]!;
}

export const PhotoCalibratorModal: React.FC<PhotoCalibratorModalProps> = ({
  open,
  onOpenChange,
  initialSceneId = 'L_CORRIDOR',
  onApplyMeasurement,
}) => {
  const [targetScene, setTargetScene] = useState<SceneId>(initialSceneId);
  const [refType, setRefType] = useState<CalibrationRefType>('A4_PAPER');
  const [zoomPreset, setZoomPreset] = useState<string>('1.0');
  const [customZoomText, setCustomZoomText] = useState<string>('0.6');
  const [isCustomPhoto, setIsCustomPhoto] = useState<boolean>(false);
  const [hasDraggedEndpoint, setHasDraggedEndpoint] = useState<boolean>(false);
  const [autoJambSnapped, setAutoJambSnapped] = useState<boolean>(false);
  const [measureSecondary, setMeasureSecondary] = useState<boolean>(true);

  const sceneCfg = getSceneConfig(targetScene);
  const activeSample = useMemo(
    () => findCalibrationSample(sceneCfg.floorSceneType, refType),
    [sceneCfg.floorSceneType, refType],
  );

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
    readonly state: 'AUTO_OK' | 'NO_REF' | 'NOT_FOUND' | 'SCANNING';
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
  const autoAlignedUploadSeqRef = useRef<number>(-1);

  const zoomFactor = useMemo(() => {
    if (zoomPreset !== 'custom') {
      const n = Number(zoomPreset);
      return Number.isFinite(n) && n >= 0.4 && n <= 5.0 ? n : 1.0;
    }
    const n = Number(customZoomText);
    return Number.isFinite(n) && n >= 0.4 && n <= 5.0 ? Math.round(n * 100) / 100 : 1.0;
  }, [zoomPreset, customZoomText]);

  // Reset cleanly whenever modal opens for a specific scene
  useEffect(() => {
    if (!open) return;
    setTargetScene(initialSceneId);
    setRefType('A4_PAPER');
    setIsCustomPhoto(false);
    setHasDraggedEndpoint(false);
    setAutoJambSnapped(false);
    setMeasureSecondary(Boolean(getSceneConfig(initialSceneId).secondaryLabelZh));
  }, [open, initialSceneId]);

  // Sync secondary measurement toggle when user switches target scene
  const handleSelectTargetScene = (nextScene: SceneId) => {
    setTargetScene(nextScene);
    const nextCfg = getSceneConfig(nextScene);
    if (isCustomPhoto) {
      setMeasureSecondary(nextCfg.defaultSecondaryOnUpload);
    } else {
      setMeasureSecondary(Boolean(nextCfg.secondaryLabelZh));
    }
  };

  // Keep sample photo synchronized with (targetScene, refType) when not viewing an uploaded photo
  useEffect(() => {
    if (isCustomPhoto) {
      if (!sceneCfg.secondaryLabelZh || !measureSecondary) {
        setSecondarySeg(null);
      } else if (!secondarySeg) {
        const midX = Math.round((primarySeg[0][0] + primarySeg[1][0]) / 2);
        const midY = Math.round((primarySeg[0][1] + primarySeg[1][1]) / 2);
        setSecondarySeg([
          [midX, midY],
          [midX, Math.round(Math.max(imgSize.h * 0.25, midY - imgSize.h * 0.16))],
        ]);
      }
      return;
    }
    setImageUrl(activeSample.assetUrl);
    setImgSize({ w: activeSample.imageWidthPx, h: activeSample.imageHeightPx });
    setPrimarySeg(activeSample.primarySegmentPx);
    setSecondarySeg(
      sceneCfg.secondaryLabelZh && measureSecondary ? activeSample.secondarySegmentPx : null,
    );
    setVerticalTopPx(activeSample.verticalTopPx ?? null);
    if (refType === 'NONE') {
      setRefCorners(null);
      setDetectInfo({ state: 'NO_REF', ms: null });
    } else {
      setDetectInfo({ state: 'SCANNING', ms: null });
    }
  }, [activeSample, isCustomPhoto, refType, sceneCfg.secondaryLabelZh, measureSecondary]);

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

  // Automatically detect A4 paper or access card whenever image or refType updates (ZERO manual marking!)
  useEffect(() => {
    if (refType === 'NONE') {
      setRefCorners(null);
      setDetectInfo({ state: 'NO_REF', ms: null });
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
      // For newly uploaded photos, automatically snap onto inner doorway/elevator jambs when present
      // (eliminating shooting-distance drift from a fixed default bar); otherwise align Y to paper depth
      // and explicitly mark the caliper as awaiting user endpoint alignment.
      if (isCustomPhoto && autoAlignedUploadSeqRef.current !== imageLoadSeq) {
        autoAlignedUploadSeqRef.current = imageLoadSeq;
        const allowAutoJamb = targetScene === 'DOORWAY' || targetScene === 'ELEVATOR';
        const autoSpan = allowAutoJamb
          ? autoDetectPassageSpan(
              imgData.data,
              canvas.width,
              canvas.height,
              detected,
              refType,
              zoomFactor,
            )
          : null;

        if (autoSpan) {
          setPrimarySeg(autoSpan.segment);
          setAutoJambSnapped(true);
          if (sceneCfg.secondaryLabelZh && measureSecondary) {
            const midX = Math.round((autoSpan.segment[0][0] + autoSpan.segment[1][0]) / 2);
            const lineY = Math.round((autoSpan.segment[0][1] + autoSpan.segment[1][1]) / 2);
            setSecondarySeg([
              [midX, lineY],
              [midX, Math.round(Math.max(canvas.height * 0.28, lineY - canvas.height * 0.14))],
            ]);
          }
        } else {
          setAutoJambSnapped(false);
          const rcy = (detected[0][1] + detected[1][1] + detected[2][1] + detected[3][1]) / 4;
          const lineY = Math.max(canvas.height * 0.32, Math.min(canvas.height * 0.9, rcy));
          const xLeft = canvas.width * 0.22;
          const xRight = canvas.width * 0.78;
          setPrimarySeg([
            [Math.round(xLeft), Math.round(lineY)],
            [Math.round(xRight), Math.round(lineY)],
          ]);
          if (sceneCfg.secondaryLabelZh && measureSecondary) {
            const midX = Math.round(canvas.width * 0.5);
            setSecondarySeg([
              [midX, Math.round(lineY)],
              [midX, Math.round(Math.max(canvas.height * 0.28, lineY - canvas.height * 0.14))],
            ]);
          }
        }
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
    sceneCfg.secondaryLabelZh,
    measureSecondary,
  ]);

  // 4× Loupe when adjusting measurement endpoints on uploaded photos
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
    ctx.strokeStyle = '#7C5D43';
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
        secondarySegmentPx: measureSecondary ? secondarySeg : null,
        verticalTopPx,
        zoomFactor,
        allowCoarseNoRef: true,
      }),
    [
      sceneCfg.floorSceneType,
      refType,
      imgSize,
      refCorners,
      primarySeg,
      secondarySeg,
      measureSecondary,
      verticalTopPx,
      zoomFactor,
    ],
  );

  const clientToImagePx = (clientX: number, clientY: number): Point2D | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const u = Math.max(0, Math.min(imgSize.w, ((clientX - rect.left) / rect.width) * imgSize.w));
    const v = Math.max(0, Math.min(imgSize.h, ((clientY - rect.top) / rect.height) * imgSize.h));
    return [Math.round(u * 10) / 10, Math.round(v * 10) / 10];
  };

  // Only measurement line endpoints are draggable — ZERO reference corner dragging!
  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const pt = clientToImagePx(e.clientX, e.clientY);
    const svg = svgRef.current;
    if (!pt || !svg) return;
    setCursorPx(pt);

    const rect = svg.getBoundingClientRect();
    const pxPerCss = rect.width > 0 ? imgSize.w / rect.width : 1;
    const hitRadius = (e.pointerType === 'touch' ? 32 : 20) * pxPerCss;
    const hitDist = (a: Point2D, b: Point2D) => Math.hypot(a[0] - b[0], a[1] - b[1]);

    for (let i = 0; i < 2; i++) {
      if (hitDist(pt, primarySeg[i]!) <= hitRadius) {
        setDragTarget({ kind: 'PRIMARY', index: i as 0 | 1 });
        setHasDraggedEndpoint(true);
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }
    }
    if (secondarySeg && measureSecondary) {
      for (let i = 0; i < 2; i++) {
        if (hitDist(pt, secondarySeg[i]!) <= hitRadius) {
          setDragTarget({ kind: 'SECONDARY', index: i as 0 | 1 });
          setHasDraggedEndpoint(true);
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

    if (dragTarget.kind === 'PRIMARY') {
      const next = [...primarySeg] as [Point2D, Point2D];
      next[dragTarget.index] = pt;
      setPrimarySeg(next);
    } else if (dragTarget.kind === 'SECONDARY' && secondarySeg) {
      const next = [...secondarySeg] as [Point2D, Point2D];
      next[dragTarget.index] = pt;
      setSecondarySeg(next);
    }
  };

  const handlePointerUp = () => {
    setDragTarget(null);
  };

  const handleUploadCustomPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const objUrl = URL.createObjectURL(file);
    const probe = new Image();
    probe.onload = () => {
      const natW = probe.naturalWidth || 960;
      const natH = probe.naturalHeight || 1280;
      // Downscale high-MP phone photos (12MP–50MP) to <= 1280px max edge so mobile WebView canvas never overflows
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
      const nextMeasureSecondary = sceneCfg.defaultSecondaryOnUpload;
      setIsCustomPhoto(true);
      setHasDraggedEndpoint(false);
      setAutoJambSnapped(false);
      setMeasureSecondary(nextMeasureSecondary);
      setImageUrl(finalUrl);
      setImgSize({ w, h });
      setRefCorners(null);
      setPrimarySeg([
        [Math.round(w * 0.22), Math.round(h * 0.62)],
        [Math.round(w * 0.78), Math.round(h * 0.62)],
      ]);
      setSecondarySeg(
        sceneCfg.secondaryLabelZh && nextMeasureSecondary
          ? [
              [Math.round(w * 0.5), Math.round(h * 0.62)],
              [Math.round(w * 0.5), Math.round(h * 0.42)],
            ]
          : null,
      );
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
    setMeasureSecondary(Boolean(sceneCfg.secondaryLabelZh));
  };

  const isCalibrated = calibration.status === 'CALIBRATED' && calibration.primarySpanCm !== null;
  const isCoarseNoRef =
    calibration.status === 'ESTIMATED_NO_REF' && calibration.primarySpanCm !== null;
  const isDetectedHighError =
    !isCalibrated &&
    detectInfo.state === 'AUTO_OK' &&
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

  const activeTargetSummary =
    sceneCfg.secondaryLabelZh && measureSecondary
      ? `${sceneCfg.primaryLabelZh} + ${sceneCfg.secondaryLabelZh}`
      : sceneCfg.primaryLabelZh;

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
              {sceneCfg.primaryLabelZh}」两侧内边缘，再填入实测尺寸。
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
      return (
        <div className="rounded-[var(--radius-card)] border border-[#23533A]/35 bg-[#EDF4EF] p-3.5">
          <div className="flex items-center justify-between gap-2">
            <Badge tone="pass" className="font-semibold">
              {isCustomPhoto && autoJambSnapped && !hasDraggedEndpoint
                ? '已识别比例尺并初对齐门框'
                : '自动识别通过'}
            </Badge>
            <span className="font-mono-tech text-[11.5px] text-[#5C5E55]">
              {zoomFactor.toFixed(1)}× · 约{' '}
              {Math.round(calibration.effectiveFocal35mm ?? 26 * zoomFactor)}mm
            </span>
          </div>

          <div className="mt-2.5 space-y-1.5">
            <div className="flex items-baseline justify-between border-b border-[#CFE0D4] pb-1.5">
              <span className="text-[12.5px] text-[#5C5E55]">{sceneCfg.primaryLabelZh}</span>
              <span className="font-mono-tech text-[22px] font-semibold text-[#1F211C]">
                {calibration.primarySpanCm?.toFixed(1)} cm
                <span className="ml-1 text-[12px] font-normal text-[#5C5E55]">
                  ±{calibration.primaryUncertaintyCm?.toFixed(1)}
                </span>
              </span>
            </div>

            {calibration.secondarySpanCm !== null && sceneCfg.secondaryLabelZh && measureSecondary && (
              <div className="flex items-baseline justify-between border-b border-[#CFE0D4] pb-1.5">
                <span className="text-[12.5px] text-[#5C5E55]">{sceneCfg.secondaryLabelZh}</span>
                <span className="font-mono-tech text-[17px] font-semibold text-[#1F211C]">
                  {calibration.secondarySpanCm.toFixed(1)} cm
                </span>
              </div>
            )}

            <div className="text-[12px] text-[#23533A]">
              保守安全值：{calibration.conservativePrimaryCm?.toFixed(1)} cm（将回填至「{sceneCfg.labelZh}」）
            </div>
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
              <span className="text-[12.5px] text-[#5C5E55]">{sceneCfg.primaryLabelZh}</span>
              <span className="font-mono-tech text-[21px] font-semibold text-[#1F211C]">
                约 {calibration.primarySpanCm?.toFixed(1)} cm
                <span className="ml-1 text-[12px] font-normal text-[#8A611C]">
                  ±{calibration.primaryUncertaintyCm?.toFixed(1)}
                </span>
              </span>
            </div>

            {calibration.secondarySpanCm !== null && sceneCfg.secondaryLabelZh && measureSecondary && (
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
            测量线离白纸所在地面过远导致外推误差偏大；请将测量线拉近白纸水平线，或把白纸放到门洞中间重拍。
          </p>
          <Button variant="secondary" size="xs" onClick={() => setRefType('NONE')}>
            改用无参照粗估（仅供参考）
          </Button>
        </div>
      );
    }

    return (
      <div className="rounded-[var(--radius-card)] border border-[#D8C5A0] bg-[#FBF6EA] p-3.5">
        <div className="flex items-center justify-between gap-2">
          <Badge tone="warn" className="font-semibold">
            暂未自动检出 {refLabelShort}
          </Badge>
        </div>
        <p className="mt-2 mb-2.5 text-[12.5px] leading-snug text-[#5C4924]">
          {calibration.messageZh ||
            '照片中未检出完整平铺的标定物，请确保 A4 纸或门禁卡平放地面且无遮挡，或改用无参照粗估。'}
        </p>
        <Button variant="secondary" size="xs" onClick={() => setRefType('NONE')}>
          改用无参照粗估（仅供参考）
        </Button>
      </div>
    );
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#1F211C]/55 backdrop-blur-[2px]" />
        <Dialog.Content className="fixed inset-0 z-50 flex h-[100dvh] w-screen flex-col overflow-hidden bg-[#FFFDF7] sm:inset-auto sm:top-1/2 sm:left-1/2 sm:h-auto sm:max-h-[92vh] sm:w-[95vw] sm:max-w-[880px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[var(--radius-modal)] sm:border sm:border-[#D6D0C3] sm:shadow-2xl">
          {/* Compact Header */}
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#EAE5D9] bg-[#FAF7F0] px-4 py-2.5 sm:px-5 sm:py-3">
            <div className="flex min-w-0 items-center gap-2">
              <Camera className="h-4 w-4 shrink-0 text-[#7C5D43]" aria-hidden="true" />
              <Dialog.Title className="font-serif-muye truncate text-[16px] font-semibold text-[#1F211C] sm:text-[18px]">
                拍照自动测宽
              </Dialog.Title>
              <Badge tone="neutral" className="hidden shrink-0 sm:inline-flex">
                回填：{sceneCfg.labelZh}
              </Badge>
            </div>
            <Dialog.Description className="sr-only">
              先确认标定位置、地面标定物与镜头倍数，再拍照上传并拖动左右端点对齐门框或墙角边缘
            </Dialog.Description>
            <Dialog.Close asChild>
              <Button variant="secondary" size="icon" aria-label="关闭测宽窗口">
                <X className="h-4 w-4" aria-hidden="true" />
              </Button>
            </Dialog.Close>
          </div>

          {/* Body: Step 1 Setup FIRST (top on mobile, left on desktop) -> Step 2 Photo Canvas & Endpoint Alignment */}
          <div className="flex-1 overflow-y-auto px-3.5 py-3 sm:px-5 sm:py-4">
            <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-12 lg:gap-4">
              {/* STEP 1: Setup Controls (Always visible BEFORE upload button on mobile & left on desktop!) */}
              <div className="flex flex-col gap-3 lg:col-span-5">
                <div className="space-y-2.5 rounded-[var(--radius-card)] border border-[#E2DCCF] bg-[#FAF7F0] p-3">
                  {/* Dropdown 1: Target Scene (Full width with clear write-back field indicator) */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-[12px] font-semibold text-[#1F211C]">
                        1. 标定位置
                      </label>
                      <span className="truncate text-[11px] font-medium text-[#7C5D43]">
                        填回：{activeTargetSummary}
                      </span>
                    </div>
                    <Select
                      value={targetScene}
                      onValueChange={(v) => handleSelectTargetScene(v as SceneId)}
                    >
                      <SelectTrigger size="sm" aria-label="选择标定位置">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {SCENE_CALIB_CONFIGS.map((cfg) => (
                          <SelectItem
                            key={cfg.id}
                            value={cfg.id}
                            description={cfg.descriptionZh}
                          >
                            {cfg.labelZh}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Dropdown 2 & 3: Compact 2-column row on mobile so photo canvas stays above the fold */}
                  <div className="grid grid-cols-2 gap-2 lg:grid-cols-1 lg:gap-2.5">
                    <div className="space-y-1">
                      <label className="block text-[12px] font-semibold text-[#1F211C]">
                        2. 地面标定物
                      </label>
                      <Select
                        value={refType}
                        onValueChange={(v) => setRefType(v as CalibrationRefType)}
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
                      {Math.round(calibration.effectiveFocal35mm ?? 26 * zoomFactor)} mm）解算，边缘畸变已计入误差带。
                    </p>
                  )}
                </div>

                {/* Desktop Result Card */}
                <div className="hidden lg:block">{renderResultCard()}</div>
              </div>

              {/* STEP 2: Upload & Interactive Photo Canvas */}
              <div className="flex flex-col gap-2 lg:col-span-7">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    {detectInfo.state === 'AUTO_OK' && (
                      <Badge tone="pass" className="font-medium">
                        <Sparkles className="h-3 w-3" aria-hidden="true" />
                        <span>
                          已识别 {refLabelShort}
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

                {/* Clear step-2 endpoint prompt on uploaded photos */}
                {isCustomPhoto && detectInfo.state === 'AUTO_OK' && !hasDraggedEndpoint && (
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
                          已自动标定地面比例尺并初对齐门框内边，可拖动<strong>左右圆点</strong>微调。
                        </>
                      ) : (
                        <>
                          地面比例尺已锁定，请先拖动图中<strong>左右两个圆点</strong>对齐「
                          {sceneCfg.primaryLabelZh}」两侧内边缘。
                        </>
                      )}
                    </span>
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
                    className="h-[310px] w-auto max-w-full touch-none select-none overflow-hidden rounded-[var(--radius-md)] shadow-sm sm:h-[430px]"
                  >
                    <image href={imageUrl} x="0" y="0" width={imgSize.w} height={imgSize.h} />

                    {/* Read-only auto-detected reference outline */}
                    {refCorners && refType !== 'NONE' && (
                      <g className="pointer-events-none">
                        <polygon
                          points={refCorners.map((p) => `${p[0]},${p[1]}`).join(' ')}
                          fill="rgba(35, 83, 58, 0.22)"
                          stroke="#22C55E"
                          strokeWidth={5.5 * uiScale}
                        />
                        {refCenter && (
                          <g>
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
                              fontSize={23 * uiScale}
                              fontFamily="var(--sans)"
                              fontWeight="600"
                            >
                              自动识别：{refLabelShort}
                            </text>
                          </g>
                        )}
                      </g>
                    )}

                    {/* Primary measurement caliper line (endpoints clearly draggable with vertical alignment ticks!) */}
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
                        <g key={idx} className="cursor-grab active:cursor-grabbing">
                          {/* Vertical caliper alignment tick for lining up with vertical door jambs */}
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
                          {/* Outer touch-affordance halo */}
                          <circle
                            cx={pt[0]}
                            cy={pt[1]}
                            r={26 * uiScale}
                            fill="rgba(124, 93, 67, 0.22)"
                            stroke="#FFFDF7"
                            strokeWidth={2 * uiScale}
                          />
                          {/* Core grab handle */}
                          <circle
                            cx={pt[0]}
                            cy={pt[1]}
                            r={16 * uiScale}
                            fill="#1F2A22"
                            stroke="#FFFDF7"
                            strokeWidth={4 * uiScale}
                          />
                          {/* Inner white dot center */}
                          <circle
                            cx={pt[0]}
                            cy={pt[1]}
                            r={4.5 * uiScale}
                            fill="#FFFDF7"
                          />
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
                        y={(primarySeg[0][1] + primarySeg[1][1]) / 2 - 68 * uiScale}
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
                        y={(primarySeg[0][1] + primarySeg[1][1]) / 2 - 38 * uiScale}
                        textAnchor="middle"
                        fill="#FFFDF7"
                        fontSize={22 * uiScale}
                        fontFamily="var(--sans)"
                        fontWeight="600"
                      >
                        {needsEndpointAlign
                          ? '请拖动两端对齐门框内边'
                          : `${sceneCfg.primaryLabelZh.replace(/^最窄/, '')} ${
                              calibration.primarySpanCm
                                ? `${isCoarseNoRef ? '约' : ''}${calibration.primarySpanCm.toFixed(1)}cm`
                                : '--'
                            }`}
                      </text>
                    </g>

                    {/* Secondary measurement line */}
                    {secondarySeg && sceneCfg.secondaryLabelZh && measureSecondary && (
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
                          y={(secondarySeg[0][1] + secondarySeg[1][1]) / 2 - 54 * uiScale}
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
                          y={(secondarySeg[0][1] + secondarySeg[1][1]) / 2 - 24 * uiScale}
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

                {/* Optional secondary-line toggle for 2-dimension scenes on uploaded photos + concise hint */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="m-0 text-[11.5px] leading-snug text-[#6B6B63]">
                    地面标定物全自动识别，拖动两端圆点对齐门框或墙角内侧即可实时算尺。
                  </p>
                  {sceneCfg.secondaryLabelZh && isCustomPhoto && (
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
                          <span>{sceneCfg.secondaryToggleHintZh ?? `同时测${sceneCfg.secondaryLabelZh}`}</span>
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

          {/* Footer Action Bar: Explicitly names target scene so write-back target is unmistakable! */}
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
                  floorSceneType: sceneCfg.floorSceneType,
                  primaryCm: Math.round(calibration.primarySpanCm * 10) / 10,
                  secondaryCm:
                    measureSecondary && calibration.secondarySpanCm !== null
                      ? Math.round(calibration.secondarySpanCm * 10) / 10
                      : null,
                  verticalHeightCm: fullLintelVisible
                    ? Math.round(calibration.estimatedVerticalHeightCm!)
                    : null,
                  uncertaintyCm:
                    Math.round((calibration.primaryUncertaintyCm ?? 1.0) * 10) / 10,
                  secondaryUncertaintyCm:
                    measureSecondary && calibration.secondaryUncertaintyCm !== null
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
                    ? `按参考值填入「${sceneCfg.labelZh}」`
                    : calibration.primarySpanCm
                      ? `填入「${sceneCfg.labelZh}」${calibration.primarySpanCm.toFixed(1)} cm`
                      : `填入「${sceneCfg.labelZh}」`}
              </span>
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
