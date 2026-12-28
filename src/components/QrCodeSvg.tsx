import React, { useMemo } from 'react';
import QRCode from 'qrcode';

interface QrCodeSvgProps {
  value: string;
  size?: number;
}

export const QrCodeSvg: React.FC<QrCodeSvgProps> = ({ value, size = 188 }) => {
  const { modules, count } = useMemo(() => {
    const qr = QRCode.create(value || 'textify://add/demo', {
      errorCorrectionLevel: 'M',
    });
    const sz = qr.modules.size;
    const data: boolean[] = [];
    for (let i = 0; i < sz * sz; i++) {
      data.push(Boolean(qr.modules.data[i]));
    }
    return { modules: data, count: sz };
  }, [value]);

  const quiet = 2;
  const viewSize = count + quiet * 2;

  return (
    <div
      className="inline-flex items-center justify-center rounded-2xl bg-white p-3.5 shadow-sm ring-1 ring-[#efe7de]"
      role="img"
      aria-label={`Scannable QR code for ${value}`}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${viewSize} ${viewSize}`}
        fill="none"
        shapeRendering="crispEdges"
      >
        <rect width={viewSize} height={viewSize} fill="#FFFFFF" />
        {modules.map((on, idx) => {
          if (!on) return null;
          const r = Math.floor(idx / count);
          const c = idx % count;
          return (
            <rect
              key={idx}
              x={c + quiet}
              y={r + quiet}
              width={1}
              height={1}
              fill="#501B00"
            />
          );
        })}
      </svg>
    </div>
  );
};
