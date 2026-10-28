import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (
            id.includes('node_modules/react') ||
            id.includes('node_modules/scheduler')
          ) {
            return 'react-vendor'
          }
          if (id.includes('node_modules/zustand')) {
            return 'state'
          }
          if (
            id.includes('/src/store/gameStore') ||
            id.includes('\\src\\store\\gameStore')
          ) {
            return 'game-store'
          }
          if (
            /src[\\/]lib[\\/](rosterRules|etherealPhenomena|godCardEffects|scenarios|scenarioLayouts|setup)/.test(
              id,
            )
          ) {
            return 'game-content'
          }
          if (id.includes('/src/lib/') || id.includes('\\src\\lib\\')) {
            return 'game-engine'
          }
          return undefined
        },
      },
    },
  },
})
