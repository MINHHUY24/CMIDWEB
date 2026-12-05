import type { Plugin } from 'vite'
import { getBannerImage, routeBanners } from '../src/models/assets/banner-images.ts'

export function bannerPreloadPlugin(): Plugin {
  const candidates = Object.fromEntries(Object.entries(routeBanners).map(([path, name]) => {
    const { srcSet, sizes } = getBannerImage(name)
    return [path, { srcSet, sizes }]
  }))

  return {
    name: 'cmid-banner-preload',
    transformIndexHtml(html) {
      // The viewport meta must already be parsed for responsive preloading.
      return html.replace('<!-- cmid-banner-preload -->', `<script>(() => {
          const path = location.pathname.replace(/\\/+$/, '').toLowerCase() || '/';
          const image = ${JSON.stringify(candidates)}[path];
          if (!image) return;
          const preload = document.createElement('link');
          if (!('imageSrcset' in preload)) return;
          preload.rel = 'preload';
          preload.as = 'image';
          preload.type = 'image/webp';
          preload.imageSrcset = image.srcSet;
          preload.imageSizes = image.sizes;
          // Start in parallel and let render-blocking CSS and JS take priority.
          // The hero img raises priority when the route is ready to display.
          preload.setAttribute('fetchpriority', 'low');
          document.head.append(preload);
        })();</script>`)
    },
  }
}
