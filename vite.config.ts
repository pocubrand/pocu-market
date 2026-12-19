import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const repository = process.env.GITHUB_REPOSITORY
const isGitHubActions = process.env.GITHUB_ACTIONS === 'true'
const [owner, repo] = repository?.split('/') ?? []
const base = isGitHubActions && owner && repo
  ? repo === owner + '.github.io' ? '/' : '/' + repo + '/'
  : '/'

export default defineConfig({
  base,
  plugins: [react()],
})
