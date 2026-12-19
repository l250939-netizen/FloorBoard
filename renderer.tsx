import './strict-renderer'
import React from 'react'
import { createRoot } from 'react-dom/client'
import type { Bridge } from './bridge'
import { mock } from './editor.mts'
import { Desk } from './desk'
declare global { interface Window { floorboard: Bridge } }
const bridge = window.floorboard ?? (location.search === '?mock' ? mock() : undefined)
createRoot(document.getElementById('root')!).render(
  bridge ? <Desk bridge={bridge}/> : <p role="alert">Desktop connection unavailable</p>
)

