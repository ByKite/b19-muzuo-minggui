import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Camera, Check, Crop, Crosshair, Upload, X } from 'lucide-react';
import {
  CALIBRATION_SAMPLE_SCENES,
  calibrateFloorPhoto,
  snapQuadInRoi,
} from '../../shared/engine';
import type {
  CalibrationRefType,
  PhotoCalibrationResult,
  Point2D,
} from '../../shared/types';

interface PhotoCalibratorModalProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly initialSceneType?: 'ELEVATOR_FLOOR' | 'CORRIDOR_CORNER';
  readonly onApplyMeasurement: (payload: {
    readonly sceneType: 'ELEVATOR_FLOOR' | 'CORRIDOR_CORNER';
    readonly primaryCm: number;
    readonly secondaryCm: number | null;
    readonly verticalHeightCm: number | null;
    readonly uncertaintyCm: number;
    readonly secondaryUncertaintyCm: number | null;
    readonly labelZh: string;
  }) => void;
}

type ToolMode = 'DRAW_ROI' | 'EDIT_POINTS';

type DragTarget =
  | { readonly kind: 'REF_CORNER'; readonly index: 0 | 1 | 2 | 3 }
  | { readonly kind: 'PRIMARY'; readonly index: 0 | 1 }
  | { readonly kind: 'SECONDARY'; readonly index: 0 | 1 }
  | null;

export const PhotoCalibratorModal: React.FC<PhotoCalibratorModalProps> = ({
  open,
  onOpenChange,
  initialSceneType = 'ELEVATOR_FLOOR',
  onApplyMeasurement,
}) => {
  const defaultSample = useMemo(
    () =>
      CALIBRATION_SAMPLE_SCENES.find((s) => s.sceneType === initialSceneType) ??
      CALIBRATION_SAMPLE_SCENES[0]!,
    [initialSceneType],
  );

  const [sampleId, setSampleId] = useState<string>(defaultSample.id);
  const [imageUrl, setImageUrl] = useState<string>(defaultSample.assetUrl);
  const [sceneType, setSceneType] = useState<'ELEVATOR_FLOOR' | 'CORRIDOR_CORNER'>(
    defaultSample.sceneType,
  );
  const [refType, setRefType] = useState<CalibrationRefType>(defaultSample.refType);
  const [imgSize, setImgSize] = useState<{ w: number; h: number }>({
    w: defaultSample.imageWidthPx,
    h: defaultSample.imageHeightPx,
  });
  const [roiBox, setRoiBox] = useState<{ x: number; y: number; w: number; h: number } | null>(
    defaultSample.defaultRoiBoxPx,
  );
  const [refCorners, setRefCorners] = useState<
    readonly [Point2D, Point2D, Point2D, Point2D] | null
  >(defaultSample.defaultRefCornersPx);
  const [primarySeg, setPrimarySeg] = useState<readonly [Point2D, Point2D]>(
    defaultSample.primarySegmentPx,
  );
  const [secondarySeg, setSecondarySeg] = useState<readonly [Point2D, Point2D] | null>(
    defaultSample.secondarySegmentPx,
  );
  const [verticalTopPx, setVerticalTopPx] = useState<Point2D | null>(
    defaultSample.verticalTopPx ?? null,
  );

  const [toolMode, setToolMode] = useState<ToolMode>('DRAW_ROI');
  const [roiDraftStart, setRoiDraftStart] = useState<Point2D | null>(null);
  const [dragTarget, setDragTarget] = useState<DragTarget>(null);
  const [cursorPx, setCursorPx] = useState<Point2D | null>(null);
  const [snapNotice, setSnapNotice] = useState<string>('拖拽框选地面 A4 纸或门禁卡，本地 <10ms 自动吸附四角');

  const svgRef = useRef<SVGSVGElement | null>(null);
  const offscreenCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const loupeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const loadedImageRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const target =
      CALIBRATION_SAMPLE_SCENES.find((s) => s.sceneType === initialSceneType) ??
      CALIBRATION_SAMPLE_SCENES[0]!;
    applySamplePreset(target.id);
  }, [open, initialSceneType]);

  const applySamplePreset = (id: string) => {
    const found = CALIBRATION_SAMPLE_SCENES.find((s) => s.id === id);
    if (!found) return;
    setSampleId(found.id);
    setImageUrl(found.assetUrl);
    setSceneType(found.sceneType);
    setRefType(found.refType);
    setImgSize({ w: found.imageWidthPx, h: found.imageHeightPx });
    setRoiBox(found.defaultRoiBoxPx);
    setRefCorners(found.defaultRefCornersPx);
    setPrimarySeg(found.primarySegmentPx);
    setSecondarySeg(found.secondarySegmentPx);
    setVerticalTopPx(found.verticalTopPx ?? null);
    setSnapNotice(
      found.refType === 'NONE'
        ? '无参照物空拍样本：系统自动拦截入户绿灯'
        : '已载入标定锚点；手指或鼠标可重新框选标定物或拖动角点',
    );
  };

  useEffect(() => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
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
    };
    img.src = imageUrl;
  }, [imageUrl]);

  useEffect(() => {
    const loupe = loupeCanvasRef.current;
    const img = loadedImageRef.current;
    if (!loupe || !img || !cursorPx || (!dragTarget && !roiDraftStart)) return;
    const ctx = loupe.getContext('2d');
    if (!ctx) return;
    const size = 96;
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
  }, [cursorPx, dragTarget, roiDraftStart]);

  const calibration: PhotoCalibrationResult = useMemo(
    () =>
      calibrateFloorPhoto({
        sceneType,
        refType,
        imageWidthPx: imgSize.w,
        imageHeightPx: imgSize.h,
        refCornersPx: refCorners,
        primarySegmentPx: primarySeg,
        secondarySegmentPx: secondarySeg,
        verticalTopPx,
        focal35mmEquiv: 26,
      }),
    [sceneType, refType, imgSize, refCorners, primarySeg, secondarySeg, verticalTopPx],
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

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const pt = clientToImagePx(e.clientX, e.clientY);
    if (!pt) return;
    setCursorPx(pt);

    const hitRadius = e.pointerType === 'touch' ? 40 : 24;
    const hitDist = (a: Point2D, b: Point2D) => Math.hypot(a[0] - b[0], a[1] - b[1]);

    if (refCorners) {
      for (let i = 0; i < 4; i++) {
        if (hitDist(pt, refCorners[i]!) <= hitRadius) {
          setDragTarget({ kind: 'REF_CORNER', index: i as 0 | 1 | 2 | 3 });
          e.currentTarget.setPointerCapture(e.pointerId);
          return;
        }
      }
    }
    for (let i = 0; i < 2; i++) {
      if (hitDist(pt, primarySeg[i]!) <= hitRadius) {
        setDragTarget({ kind: 'PRIMARY', index: i as 0 | 1 });
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }
    }
    if (secondarySeg) {
      for (let i = 0; i < 2; i++) {
        if (hitDist(pt, secondarySeg[i]!) <= hitRadius) {
          setDragTarget({ kind: 'SECONDARY', index: i as 0 | 1 });
          e.currentTarget.setPointerCapture(e.pointerId);
          return;
        }
      }
    }

    if (toolMode === 'DRAW_ROI') {
      if (refType === 'NONE') {
        setRefCorners(null);
        setSnapNotice('当前为「未放置标定物」模式：请先在地面平铺 A4 纸或门禁卡并选择对应参照物，拒绝无锚点估算');
        return;
      }
      setRoiDraftStart(pt);
      setRoiBox({ x: pt[0], y: pt[1], w: 2, h: 2 });
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const pt = clientToImagePx(e.clientX, e.clientY);
    if (!pt) return;
    setCursorPx(pt);

    if (dragTarget) {
      if (dragTarget.kind === 'REF_CORNER' && refCorners) {
        const next = [...refCorners] as [Point2D, Point2D, Point2D, Point2D];
        next[dragTarget.index] = pt;
        setRefCorners(next);
      } else if (dragTarget.kind === 'PRIMARY') {
        const next = [...primarySeg] as [Point2D, Point2D];
        next[dragTarget.index] = pt;
        setPrimarySeg(next);
      } else if (dragTarget.kind === 'SECONDARY' && secondarySeg) {
        const next = [...secondarySeg] as [Point2D, Point2D];
        next[dragTarget.index] = pt;
        setSecondarySeg(next);
      }
      return;
    }

    if (roiDraftStart) {
      const x = Math.min(roiDraftStart[0], pt[0]);
      const y = Math.min(roiDraftStart[1], pt[1]);
      const w = Math.abs(pt[0] - roiDraftStart[0]);
      const h = Math.abs(pt[1] - roiDraftStart[1]);
      setRoiBox({ x, y, w, h });
    }
  };

  const handlePointerUp = () => {
    if (dragTarget) {
      setDragTarget(null);
      return;
    }
    if (roiDraftStart && roiBox) {
      setRoiDraftStart(null);
      if (roiBox.w < 16 || roiBox.h < 12) {
        setSnapNotice('框选区域过小，请围绕完整 A4 纸或卡片外围画框');
        return;
      }
      const canvas = offscreenCanvasRef.current;
      const ctx = canvas?.getContext('2d', { willReadFrequently: true });
      if (canvas && ctx) {
        const t0 = performance.now();
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const snapped = snapQuadInRoi(imgData.data, canvas.width, canvas.height, roiBox);
        const dt = (performance.now() - t0).toFixed(1);
        if (snapped) {
          setRefCorners(snapped);
          setSnapNotice(`已自动吸附标定物 4 角 (${dt} ms)，可拖动微调`);
        } else {
          setRefCorners(null);
          setSnapNotice('框选区域内未检出清晰标定物边缘，请重新框选真实 A4 纸或门禁卡');
        }
      }
    }
  };

  const handleUploadCustomPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      const probe = new Image();
      probe.onload = () => {
        const w = probe.naturalWidth || 960;
        const h = probe.naturalHeight || 1280;
        setSampleId('custom');
        setImageUrl(reader.result as string);
        setImgSize({ w, h });
        setRoiBox(null);
        setRefCorners(null);
        setPrimarySeg([
          [Math.round(w * 0.2), Math.round(h * 0.58)],
          [Math.round(w * 0.8), Math.round(h * 0.58)],
        ]);
        setSecondarySeg([
          [Math.round(w * 0.5), Math.round(h * 0.58)],
          [Math.round(w * 0.5), Math.round(h * 0.34)],
        ]);
        setVerticalTopPx(null);
        setToolMode('DRAW_ROI');
        setSnapNotice('实拍照已载入（纯本地不上传）：请先画框圈出地面标定物');
      };
      probe.src = reader.result;
    };
    reader.readAsDataURL(file);
  };

  const isPass = calibration.status === 'CALIBRATED' && calibration.primarySpanCm !== null;
  const fullLintelVisible =
    calibration.estimatedVerticalHeightCm !== null && calibration.estimatedVerticalHeightCm >= 180;

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#1F211C]/55 backdrop-blur-[2px]" />
        <Dialog.Content className="fixed inset-0 z-50 flex h-[100dvh] w-screen flex-col overflow-hidden bg-[#FFFDF7] sm:inset-auto sm:top-1/2 sm:left-1/2 sm:h-auto sm:max-h-[92vh] sm:w-[95vw] sm:max-w-[1020px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:border sm:border-[#1F211C] sm:shadow-2xl">
          {/* Header */}
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#D6D0C3] bg-[#F3F0E8] px-4 py-3 sm:px-5">
            <div className="min-w-0">
              <Dialog.Title className="font-serif-muye flex items-center gap-2 text-[16px] font-semibold text-[#1F211C] sm:text-[18px]">
                <Camera className="h-4 w-4 shrink-0 text-[#7C5D43]" aria-hidden="true" />
                <span className="truncate">免胶带地面单应拍照测宽</span>
              </Dialog.Title>
              <Dialog.Description className="mt-0.5 truncate text-[12px] text-[#5C5E55]">
                地面平铺 A4 纸或门禁卡（放门洞正中更稳，靠边自动 6-DoF 刚性防偏置），0 ms 本地解算门宽与楼道净宽
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="关闭测宽窗口"
                className="btn-press inline-flex h-9 w-9 shrink-0 items-center justify-center border border-[#BFB8A9] bg-[#FFFDF7] text-[#1F211C]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </Dialog.Close>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto px-4 py-3 sm:px-5">
            {/* 1-Row Scrollable Presets + Phone Camera Upload */}
            <div className="flex items-center justify-between gap-2">
              <div className="no-scrollbar flex min-w-0 items-center gap-1.5 overflow-x-auto whitespace-nowrap">
                {CALIBRATION_SAMPLE_SCENES.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => applySamplePreset(s.id)}
                    className={`btn-press min-h-[36px] shrink-0 border px-2.5 text-[12px] font-medium ${
                      sampleId === s.id
                        ? 'border-[#1F2A22] bg-[#1F2A22] text-[#FFFDF7]'
                        : 'border-[#D6D0C3] bg-[#F3F0E8] text-[#1F211C]'
                    }`}
                  >
                    {s.labelZh}
                  </button>
                ))}
              </div>

              <label className="btn-press inline-flex min-h-[36px] shrink-0 cursor-pointer items-center gap-1 border border-[#7C5D43] bg-[#7C5D43]/10 px-3 text-[12px] font-semibold text-[#7C5D43]">
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                <span>拍照 / 相册</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleUploadCustomPhoto}
                  className="sr-only"
                />
              </label>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-4 lg:grid-cols-12">
              {/* Interactive Photo Canvas */}
              <div className="lg:col-span-7">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5 border border-[#D6D0C3] bg-[#F3F0E8] px-2.5 py-1.5 text-[12px]">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setToolMode('DRAW_ROI')}
                      className={`btn-press inline-flex min-h-[32px] items-center gap-1 border px-2.5 font-medium ${
                        toolMode === 'DRAW_ROI'
                          ? 'border-[#1F2A22] bg-[#1F2A22] text-[#FFFDF7]'
                          : 'border-[#BFB8A9] bg-[#FFFDF7] text-[#1F211C]'
                      }`}
                    >
                      <Crop className="h-3 w-3" aria-hidden="true" />
                      <span>1. 圈出标定物</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setToolMode('EDIT_POINTS')}
                      className={`btn-press inline-flex min-h-[32px] items-center gap-1 border px-2.5 font-medium ${
                        toolMode === 'EDIT_POINTS'
                          ? 'border-[#1F2A22] bg-[#1F2A22] text-[#FFFDF7]'
                          : 'border-[#BFB8A9] bg-[#FFFDF7] text-[#1F211C]'
                      }`}
                    >
                      <Crosshair className="h-3 w-3" aria-hidden="true" />
                      <span>2. 微调角点</span>
                    </button>
                  </div>
                  <span className="text-[11.5px] text-[#5C5E55]">{snapNotice}</span>
                </div>

                <div className="relative flex justify-center border border-[#BFB8A9] bg-[#1F211C]">
                  <svg
                    ref={svgRef}
                    viewBox={`0 0 ${imgSize.w} ${imgSize.h}`}
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    className="max-h-[360px] w-auto cursor-crosshair touch-none select-none sm:max-h-[460px]"
                  >
                    <image href={imageUrl} x="0" y="0" width={imgSize.w} height={imgSize.h} />

                    {roiBox && (
                      <rect
                        x={roiBox.x}
                        y={roiBox.y}
                        width={roiBox.w}
                        height={roiBox.h}
                        fill="rgba(124, 93, 67, 0.12)"
                        stroke="#D4A97A"
                        strokeWidth="3.5"
                        strokeDasharray="10 6"
                      />
                    )}

                    {refCorners && (
                      <g>
                        <polygon
                          points={refCorners.map((p) => `${p[0]},${p[1]}`).join(' ')}
                          fill="rgba(35, 83, 58, 0.24)"
                          stroke="#23533A"
                          strokeWidth="3.5"
                        />
                        {refCorners.map((pt, idx) => (
                          <circle
                            key={idx}
                            cx={pt[0]}
                            cy={pt[1]}
                            r="13"
                            fill="#FFFDF7"
                            stroke="#23533A"
                            strokeWidth="4"
                          />
                        ))}
                      </g>
                    )}

                    <g>
                      <line
                        x1={primarySeg[0][0]}
                        y1={primarySeg[0][1]}
                        x2={primarySeg[1][0]}
                        y2={primarySeg[1][1]}
                        stroke="#FFFDF7"
                        strokeWidth="6.5"
                      />
                      <line
                        x1={primarySeg[0][0]}
                        y1={primarySeg[0][1]}
                        x2={primarySeg[1][0]}
                        y2={primarySeg[1][1]}
                        stroke="#7C5D43"
                        strokeWidth="4"
                      />
                      {primarySeg.map((pt, idx) => (
                        <circle
                          key={idx}
                          cx={pt[0]}
                          cy={pt[1]}
                          r="14"
                          fill="#1F2A22"
                          stroke="#FFFDF7"
                          strokeWidth="3.5"
                        />
                      ))}
                      <rect
                        x={(primarySeg[0][0] + primarySeg[1][0]) / 2 - 84}
                        y={(primarySeg[0][1] + primarySeg[1][1]) / 2 - 38}
                        width="168"
                        height="29"
                        fill="#1F2A22"
                      />
                      <text
                        x={(primarySeg[0][0] + primarySeg[1][0]) / 2}
                        y={(primarySeg[0][1] + primarySeg[1][1]) / 2 - 18}
                        textAnchor="middle"
                        fill="#FFFDF7"
                        fontSize="18"
                        fontFamily="var(--sans)"
                        fontWeight="600"
                      >
                        {sceneType === 'ELEVATOR_FLOOR' ? '门宽 Dw' : '入弯 W1'}:{' '}
                        {calibration.primarySpanCm ? `${calibration.primarySpanCm.toFixed(1)}cm` : '--'}
                      </text>
                    </g>

                    {secondarySeg && (
                      <g>
                        <line
                          x1={secondarySeg[0][0]}
                          y1={secondarySeg[0][1]}
                          x2={secondarySeg[1][0]}
                          y2={secondarySeg[1][1]}
                          stroke="#9A5B13"
                          strokeWidth="4.5"
                          strokeDasharray="10 6"
                        />
                        {secondarySeg.map((pt, idx) => (
                          <circle
                            key={idx}
                            cx={pt[0]}
                            cy={pt[1]}
                            r="13"
                            fill="#9A5B13"
                            stroke="#FFFDF7"
                            strokeWidth="3.5"
                          />
                        ))}
                        <rect
                          x={(secondarySeg[0][0] + secondarySeg[1][0]) / 2 - 84}
                          y={(secondarySeg[0][1] + secondarySeg[1][1]) / 2 - 14}
                          width="168"
                          height="29"
                          fill="#1F211C"
                        />
                        <text
                          x={(secondarySeg[0][0] + secondarySeg[1][0]) / 2}
                          y={(secondarySeg[0][1] + secondarySeg[1][1]) / 2 + 6}
                          textAnchor="middle"
                          fill="#FFFDF7"
                          fontSize="17"
                          fontFamily="var(--sans)"
                          fontWeight="600"
                        >
                          {sceneType === 'ELEVATOR_FLOOR' ? '进深 Cd' : '出弯 W2'}:{' '}
                          {calibration.secondarySpanCm
                            ? `${calibration.secondarySpanCm.toFixed(1)}cm`
                            : '--'}
                        </text>
                      </g>
                    )}
                  </svg>

                  {(dragTarget || roiDraftStart) && (
                    <div className="pointer-events-none absolute top-2.5 right-2.5 border-2 border-[#FFFDF7] bg-[#1F211C] p-1 shadow-lg">
                      <canvas ref={loupeCanvasRef} width={96} height={96} className="block" />
                      <div className="font-mono-tech mt-0.5 text-center text-[10px] text-[#FFFDF7]">
                        4× 放大镜
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Right: Reference Options + Solved Result */}
              <div className="space-y-3 lg:col-span-5">
                <div className="border border-[#D6D0C3] bg-[#F3F0E8] p-3">
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSceneType('ELEVATOR_FLOOR')}
                      className={`btn-press min-h-[38px] border px-2 text-[12px] font-medium ${
                        sceneType === 'ELEVATOR_FLOOR'
                          ? 'border-[#1F2A22] bg-[#1F2A22] text-[#FFFDF7]'
                          : 'border-[#BFB8A9] bg-[#FFFDF7] text-[#1F211C]'
                      }`}
                    >
                      电梯平层 (门宽+进深)
                    </button>
                    <button
                      type="button"
                      onClick={() => setSceneType('CORRIDOR_CORNER')}
                      className={`btn-press min-h-[38px] border px-2 text-[12px] font-medium ${
                        sceneType === 'CORRIDOR_CORNER'
                          ? 'border-[#1F2A22] bg-[#1F2A22] text-[#FFFDF7]'
                          : 'border-[#BFB8A9] bg-[#FFFDF7] text-[#1F211C]'
                      }`}
                    >
                      L型拐角 (双测 W1/W2)
                    </button>
                  </div>

                  <div className="mt-2.5 space-y-1.5">
                    {(
                      [
                        {
                          value: 'A4_PAPER',
                          title: 'A4 打印纸平铺地面 (21.0 × 29.7 cm)',
                          note: '免胶带平放，像素占比大，外推误差约 ±1.2 cm',
                        },
                        {
                          value: 'ID1_ACCESS_CARD',
                          title: '标准门禁卡 / 公交卡 (8.56 × 5.40 cm)',
                          note: '需蹲近门坎拍摄；请勿拍摄身份证或银行卡信息面',
                        },
                        {
                          value: 'NONE',
                          title: '未放置标定物 (防误判测试)',
                          note: '无尺度锚点强制拦截，拒绝给出入户绿灯',
                        },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          setRefType(opt.value);
                          if (opt.value === 'NONE') setRefCorners(null);
                        }}
                        className={`btn-press flex w-full flex-col border p-2.5 text-left ${
                          refType === opt.value
                            ? 'border-[#1F2A22] bg-[#FFFDF7]'
                            : 'border-[#D6D0C3] bg-[#FFFDF7]/60'
                        }`}
                      >
                        <span className="text-[12.5px] font-semibold text-[#1F211C]">
                          {opt.title}
                        </span>
                        <span className="text-[11.5px] text-[#5C5E55]">{opt.note}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div
                  className={`border p-3.5 ${
                    isPass
                      ? 'border-[#23533A] bg-[#EDF4EF]'
                      : 'border-[#B8352B] bg-[#FDF2F0]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`font-mono-tech text-[12px] font-semibold ${
                        isPass ? 'text-[#23533A]' : 'text-[#B8352B]'
                      }`}
                    >
                      {isPass ? 'CALIBRATED · 单应标定通过' : `BLOCKED · ${calibration.status}`}
                    </span>
                    <span className="font-mono-tech text-[11.5px] text-[#5C5E55]">
                      最短边 {calibration.minRefEdgePx.toFixed(1)} px
                    </span>
                  </div>

                  {isPass ? (
                    <div className="mt-2 space-y-1.5">
                      <div className="flex items-baseline justify-between border-b border-[#CFE0D4] pb-1.5">
                        <span className="text-[12.5px] text-[#5C5E55]">
                          {sceneType === 'ELEVATOR_FLOOR' ? '电梯门洞净宽 Dw' : '入弯走廊净宽 W1'}
                        </span>
                        <span className="font-mono-tech text-[22px] font-semibold text-[#1F211C]">
                          {calibration.primarySpanCm?.toFixed(1)} cm
                          <span className="ml-1 text-[12px] font-normal text-[#5C5E55]">
                            ±{calibration.primaryUncertaintyCm?.toFixed(1)}
                          </span>
                        </span>
                      </div>

                      {calibration.secondarySpanCm !== null && (
                        <div className="flex items-baseline justify-between border-b border-[#CFE0D4] pb-1.5">
                          <span className="text-[12.5px] text-[#5C5E55]">
                            {sceneType === 'ELEVATOR_FLOOR' ? '电梯轿厢净深 Cd' : '出弯走廊净宽 W2'}
                          </span>
                          <span className="font-mono-tech text-[17px] font-semibold text-[#1F211C]">
                            {calibration.secondarySpanCm.toFixed(1)} cm
                          </span>
                        </div>
                      )}

                      <div className="text-[12px] text-[#23533A]">
                        保守扣减安全值：{calibration.conservativePrimaryCm?.toFixed(1)} cm（自动计入误差带）
                      </div>
                    </div>
                  ) : (
                    <div className="mt-1.5 text-[12.5px] font-medium text-[#B8352B]">
                      {calibration.messageZh}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Sticky Bottom Action Bar */}
          <div className="safe-pb flex shrink-0 items-center justify-end gap-2.5 border-t border-[#D6D0C3] bg-[#F3F0E8] px-4 py-3 sm:px-5">
            <Dialog.Close asChild>
              <button
                type="button"
                className="btn-press min-h-[42px] border border-[#BFB8A9] bg-[#FFFDF7] px-4 text-[13px] font-medium text-[#1F211C]"
              >
                取消
              </button>
            </Dialog.Close>
            <button
              type="button"
              disabled={!isPass}
              onClick={() => {
                if (!calibration.primarySpanCm) return;
                onApplyMeasurement({
                  sceneType,
                  primaryCm: Math.round(calibration.primarySpanCm * 10) / 10,
                  secondaryCm:
                    calibration.secondarySpanCm !== null
                      ? Math.round(calibration.secondarySpanCm * 10) / 10
                      : null,
                  verticalHeightCm: fullLintelVisible
                    ? Math.round(calibration.estimatedVerticalHeightCm!)
                    : null,
                  uncertaintyCm:
                    Math.round((calibration.primaryUncertaintyCm ?? 1.0) * 10) / 10,
                  secondaryUncertaintyCm:
                    calibration.secondaryUncertaintyCm !== null
                      ? Math.round(calibration.secondaryUncertaintyCm * 10) / 10
                      : null,
                  labelZh:
                    sceneType === 'ELEVATOR_FLOOR'
                      ? `实拍标定电梯 (${calibration.primarySpanCm.toFixed(1)}cm)`
                      : `实拍标定楼道 (${calibration.primarySpanCm.toFixed(1)}×${(calibration.secondarySpanCm ?? calibration.primarySpanCm).toFixed(1)}cm)`,
                });
                onOpenChange(false);
              }}
              className="btn-press inline-flex min-h-[42px] items-center gap-1.5 bg-[#1F2A22] px-5 text-[13px] font-medium tracking-[0.03em] text-[#FFFDF7] hover:bg-[#2B3A2F] disabled:cursor-not-allowed disabled:bg-[#BFB8A9]"
            >
              <Check className="h-4 w-4" aria-hidden="true" />
              <span>带入入户几何测算</span>
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
