/** Official DTiQ logo (public/logo.png). On dark surfaces it sits on a white plate so brand colours stay true. */
export function Logo({ plate = false, height = 44 }: { plate?: boolean; height?: number }) {
  const img = <img src="./logo.png" alt="DTiQ" style={{ height }} className="block w-auto select-none" draggable={false} />;
  return plate ? <span className="inline-flex rounded-2xl bg-white px-3 py-1 shadow-sm">{img}</span> : img;
}
export const APP_VERSION = __APP_VERSION__;
