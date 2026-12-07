// Receipt scan: photo → downscale in the browser → /ai/receipt → editable draft (never saved automatically).
import { toast } from './ui.js';
import { post, attempt } from './api.js';
import { editExpenseModal } from './views/transactions.js';
import { refresh } from './main.js';

async function shrink(file, max = 1280) {
  const url = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
  const k = Math.min(1, max / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  for (const q of [0.8, 0.65, 0.5]) { const d = c.toDataURL('image/jpeg', q); if (d.length < 1_200_000) return d; }
  throw new Error('That photo is too large.');
}
export function pickReceipt(done) {
  const f = document.createElement('input'); f.type = 'file'; f.accept = 'image/*'; f.capture = 'environment';
  f.onchange = async () => {
    if (!f.files[0]) return; toast('Reading receipt…', { ms: 20000 });
    let image; try { image = await shrink(f.files[0]); } catch (e) { return toast(e.message || 'Could not open that image', { kind: 'err' }); }
    const r = await attempt(() => post('/ai/receipt', { image })); if (!r) return;
    toast('Check the details, then save', { ms: 4000 }); editExpenseModal({ ...r.draft }, done || refresh);
  };
  f.click();
}
