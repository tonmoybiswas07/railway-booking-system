"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";

export function QrImage({
  value,
  size = 160,
  alt = "Ticket QR code",
}: {
  value: string;
  size?: number;
  alt?: string;
}) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setDataUrl(null);
    setError(false);
    QRCode.toDataURL(value, {
      width: size,
      margin: 1,
      errorCorrectionLevel: "M",
      color: { dark: "#0F1E36", light: "#FFFFFF" },
    })
      .then((url) => {
        if (!cancelled) setDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [value, size]);

  if (error) {
    return (
      <div
        className="flex items-center justify-center rounded-xl border border-[#E7E2DA] bg-ivory-50 text-center text-xs text-navy-700"
        style={{ width: size, height: size }}
      >
        QR unavailable
      </div>
    );
  }
  if (!dataUrl) {
    return (
      <div
        className="flex items-center justify-center rounded-xl border border-[#E7E2DA] bg-ivory-50 text-xs text-navy-700"
        style={{ width: size, height: size }}
      >
        Generating QR...
      </div>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={dataUrl} alt={alt} width={size} height={size} className="rounded-xl border border-[#E7E2DA] bg-white" />;
}
