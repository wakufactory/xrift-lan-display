import federation from '@originjs/vite-plugin-federation'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const hostPackage = { import: false as const, generate: false, requiredVersion: '*' }

export default defineConfig({
  plugins: [
    react(),
    federation({
      name: 'xrift_lan_display',
      filename: 'remoteEntry.js',
      exposes: { './Item': './src/index.tsx' },
      shared: {
        react: { ...hostPackage },
        'react/jsx-runtime': { ...hostPackage },
        three: { ...hostPackage },
        '@react-three/drei': { ...hostPackage },
        '@xrift/world-components': { ...hostPackage },
      },
    }),
  ],
  build: {
    target: 'esnext',
    minify: false,
    assetsDir: '',
    rollupOptions: {
      // Match the federation entry name when building without the dev HTML.
      input: { __federation_expose_Item: './src/index.tsx' },
    },
  },
})
