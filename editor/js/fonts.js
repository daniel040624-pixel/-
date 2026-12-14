// 폰트 로딩: 브랜드에 쓰인 폰트를 미리 불러와 캔버스에 바로 반영
import { idb } from './storage.js';
import { storeAsset } from './media.js';

const registered = new Set();

export async function registerFont(family, assetId) {
  if (registered.has(family)) return;
  const blob = await idb.get('blobs', assetId);
  if (!blob) return;
  const ff = new FontFace(family, await blob.arrayBuffer());
  await ff.load();
  document.fonts.add(ff);
  registered.add(family);
}

export async function registerBrandFonts(brands) {
  for (const b of brands) {
    for (const f of b.fonts || []) {
      try {
        await registerFont(f.family, f.assetId);
      } catch (e) {
        console.warn('폰트 등록 실패', f.family, e);
      }
    }
  }
}

export async function uploadFont(file) {
  const family = file.name.replace(/\.(ttf|otf|woff2?|TTF|OTF)$/, '').replace(/[^\w가-힣 -]/g, '').trim() || 'CustomFont';
  const assetId = await storeAsset(file);
  await registerFont(family, assetId);
  return { family, assetId };
}

export function loadBrandFonts(brand) {
  const specs = [
    [brand.captions.weight, brand.captions.font],
    [brand.hook.weight, brand.hook.font],
  ];
  return Promise.all(specs.map(([w, f]) => document.fonts.load(`${w} 40px "${f}"`, '가나다ABC').catch(() => null)));
}
