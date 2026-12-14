import type { MetadataRoute } from 'next';

/** Installable app. The service worker (public/sw.js) keeps the browser tools working offline. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'OpenPDFEditor',
    short_name: 'OpenPDFEditor',
    description: 'Edit, sign, merge, split, compress and convert PDF files in your browser.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#FFFFFF',
    theme_color: '#1D5BFF',
    categories: ['productivity', 'utilities', 'business'],
    icons: [
      { src: '/icons/192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    file_handlers: [{ action: '/', accept: { 'application/pdf': ['.pdf'] } }],
  } as MetadataRoute.Manifest;
}
