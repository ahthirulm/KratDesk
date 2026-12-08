/** Placeholder wordmark. Replace /public/logo with the official DTiQ SVG when available. */
export function Logo({ light = false, size = 28 }: { light?: boolean; size?: number }) {
  return (
    <span className="inline-flex items-center gap-2 font-extrabold tracking-tight" style={{ fontSize: size * 0.62 }}>
      <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="22" fill="none" stroke="#117FC3" strokeWidth="9" /><circle cx="48" cy="14" r="8" fill="#F79227" /></svg>
      <span className={`whitespace-nowrap ${light ? "text-white" : ""}`}>DTiQ<span className="text-[#4db0ea] font-semibold"> Workforce Hub</span></span>
    </span>
  );
}
