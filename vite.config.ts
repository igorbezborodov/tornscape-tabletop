import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    // game-store намеренно остаётся единым чанком: он связан с persistence
    // циклическим импортом. 520 КБ — рабочий предел для текущего движка.
    chunkSizeWarningLimit: 520,
    rollupOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'react-vendor',
              test: /node_modules[\\/](react|scheduler)/,
            },
            {
              name: 'state',
              test: /node_modules[\\/]zustand/,
            },
            {
              name: 'game-store',
              // persistence импортирует стор, поэтому живёт в одном чанке с ним.
              // Без рекурсивного захвата в чанк не попадают React и Zustand.
              test: /src[\\/](store[\\/]gameStore|lib[\\/]persistence)/,
              includeDependenciesRecursively: false,
            },
            {
              name: 'game-content',
              test: /src[\\/]lib[\\/](rosterRules|etherealPhenomena|godCardEffects|scenarios|scenarioLayouts|setup|summonTemplates)/,
            },
            {
              name: 'game-engine',
              test: /src[\\/]lib[\\/]/,
            },
          ],
        },
      },
    },
  },
})
