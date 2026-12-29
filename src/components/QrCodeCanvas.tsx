import React, { useEffect, useRef } from 'react';
import QRCode from 'qrcode';

interface QrCodeCanvasProps {
  value: string;
  size?: number;
  className?: string;
}

export function QrCodeCanvas({ value, size = 168, className }: QrCodeCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !value) return;
    QRCode.toCanvas(
      canvas,
      value,
      {
        width: size,
        margin: 2,
        errorCorrectionLevel: 'M',
        color: {
          dark: '#0B0F14',
          light: '#F4F1EA',
        },
      },
      () => {
        // Rendered locally with zero external dependencies
      }
    );
  }, [value, size]);

  if (!value) {
    return (
      <div
        className={`rounded-xl bg-[#F4F1EA]/10 flex items-center justify-center text-xs text-[#9AA5B4] ${className ?? ''}`}
        style={{ width: size, height: size }}
      >
        Generating…
      </div>
    );
  }

  return (
    <canvas
      ref={canvasRef}
      width={size}
      height={size}
      className={`rounded-xl bg-[#F4F1EA] block ${className ?? ''}`}
      aria-label="QR code to connect phone controller"
    />
  );
}
