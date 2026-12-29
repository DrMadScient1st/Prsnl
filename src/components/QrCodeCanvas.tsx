import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface QrCodeCanvasProps {
  value: string;
  size?: number;
  className?: string;
}

export function QrCodeCanvas({ value, size = 168, className }: QrCodeCanvasProps) {
  const [dataUrl, setDataUrl] = useState<string>('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    if (!value) {
      setDataUrl('');
      setFailed(false);
      return;
    }

    const mod = QRCode as unknown as {
      toDataURL?: typeof QRCode.toDataURL;
      default?: { toDataURL?: typeof QRCode.toDataURL };
    };
    const toDataURL = mod.toDataURL ?? mod.default?.toDataURL;

    if (typeof toDataURL !== 'function') {
      setFailed(true);
      return;
    }

    setFailed(false);
    toDataURL(value, {
      width: size * 2,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0B0F14',
        light: '#F4F1EA',
      },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setFailed(true);
      });

    return () => {
      active = false;
    };
  }, [value, size]);

  if (failed) {
    return (
      <div
        className={`rounded-xl bg-[#F4F1EA]/10 border border-white/15 flex items-center justify-center text-center p-3 text-xs text-[#9AA5B4] ${className ?? ''}`}
        style={{ width: size, height: size }}
      >
        QR unavailable — enter room code manually
      </div>
    );
  }

  if (!dataUrl) {
    return (
      <div
        className={`rounded-xl bg-[#F4F1EA]/10 flex items-center justify-center text-xs text-[#9AA5B4] ${className ?? ''}`}
        style={{ width: size, height: size }}
      >
        Loading QR…
      </div>
    );
  }

  return (
    <img
      src={dataUrl}
      width={size}
      height={size}
      alt="QR code to connect phone controller"
      className={`rounded-xl bg-[#F4F1EA] block ${className ?? ''}`}
      style={{ width: size, height: size }}
    />
  );
}
