import qrcode from 'qrcode-generator';
import { useMemo } from 'react';

/** Drawn in the browser, so the secret inside never leaves this computer. */
export function Qr({ text, size = 176 }: { text: string; size?: number }) {
  const { d, n } = useMemo(() => { const q = qrcode(0, 'M'); q.addData(text); q.make(); const n = q.getModuleCount(); let d = ''; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + 3} ${y + 3}h1v1h-1z`; return { d, n: n + 6 }; }, [text]);
  return <svg width={size} height={size} viewBox={`0 0 ${n} ${n}`} role="img" aria-label="QR code" shapeRendering="crispEdges" style={{ borderRadius: 8 }}><rect width={n} height={n} fill="#fff" /><path d={d} fill="#111" /></svg>;
}
