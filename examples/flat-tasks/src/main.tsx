import { createDomain, domains } from './domains'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { CavinCanvas } from '@cavin/react'
import type { TaskAttrs } from './adapter'
import { createMemoryCavinStorage, layoutNodes } from '@cavin/core'
import { taskAdapter, seedTasks } from './adapter'

// No localStorage: the task board lives in memory for the tab's lifetime
// (two instances on one page would each get their own world).
const storage = createMemoryCavinStorage<TaskAttrs>()

const mode = new URLSearchParams(location.search).get('domain')
const demo = mode === 'project' || mode === 'game' ? createDomain(domains[mode]) : null

const title = mode === 'project' ? 'Project dependencies' : 'Character lineage'
if (demo) document.title = 'Cavin — ' + title

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {demo ? (
      <CavinCanvas adapter={demo.adapter} initialNodes={demo.nodes} initialEdges={demo.edges}
        title={title} />
    ) : (
      <CavinCanvas adapter={taskAdapter} storage={storage} initialNodes={layoutNodes(seedTasks(), taskAdapter)} title="flat tasks" />
    )}
  </StrictMode>,
)
