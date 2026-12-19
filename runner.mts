import { win32 } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import type { WorkspaceStore } from './workspaces.mts'

type Saved = NonNullable<ReturnType<WorkspaceStore['get']>>
type Step = Saved['steps'][number]
type Resource = Exclude<Step,{kind:'timer'}>

// Saved order controls sequencing. No success dependencies exist in the draft schema.
export function planWorkspace(saved: Saved) {
  const seen = new Set<string>()
  const steps = saved.steps.flatMap<Step & {dependsOn:string[]}>(step => {
    if (seen.has(step.id)) throw Error('Duplicate step')
    seen.add(step.id)
    if (step.kind === 'timer') {
      if (!Number.isSafeInteger(step.minutes) || step.minutes <= 0) throw Error('Invalid timer')
    } else if (!step.enabled) return []
    return [{...step, dependsOn:[]}]
  })
  return {workspaceId:saved.id, revision:saved.revision, steps}
}

type Inspect = (path:string,kind:string) => {identity?:string,canonical:string, type:'file'|'folder'} | undefined

export function checkPath(path:string, kind:Resource['kind']) {
  if (!/^[a-z]:[\\/]/i.test(path) || path.slice(3).split(/[\\/]/).some(part =>
    !part || /[. ]$|[<>:"|?*\x00-\x1f]|^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part)))
    throw Error('Unsafe path')
  const ext = win32.extname(path).toLowerCase()
  if (kind === 'file' && !['.pdf','.md','.txt'].includes(ext)) throw Error('Blocked document')
  if (kind === 'app' && (ext !== '.exe' ||
      /^(cmd|powershell(?:_ise)?|pwsh|wscript|cscript|mshta|rundll32|regsvr32|wsl|bash|sh|conhost|msiexec|wt)\.exe$/i.test(win32.basename(path))))
    throw Error('Unsupported application')
}

function resolve(step: Resource, inspect:Inspect) {
  const {kind,target} = step
  if (kind === 'website') {
    if (!/^https:\/\/[^/]/i.test(target) || /[\s\\\x00-\x1f]/.test(target)) throw Error('Invalid HTTPS link')
    const url = new URL(target)
    if (url.protocol !== 'https:' || url.username || url.password) throw Error('Invalid HTTPS link')
    return {destination:url.href, hostname:url.hostname}
  }
  if (!['file','folder','app'].includes(kind)) throw Error('Unknown action')
  checkPath(target,kind)
  const entry = inspect(target,kind)
  if (!entry || entry.type !== (kind === 'folder' ? 'folder':'file')) throw Error('Missing or wrong type')
  checkPath(entry.canonical,kind)
  return kind === 'app'
    ? {identity:entry.identity,destination:entry.canonical, executableId:'editor' as const, args:[] as string[]}
    : {identity:entry.identity,destination:entry.canonical}
}

// Main-process only. Keep the registry and confirmation handle out of renderer IPC.
export function createPolicy(read:WorkspaceStore['get'], inspect:Inspect) {
  const registry = new Map<string,unknown>()
  function current(id:string) {
    const saved = read(id)
    if (!saved || saved.id !== id) throw Error('Unknown workspace')
    return planWorkspace(saved)
  }
  function binding(plan:ReturnType<typeof current>, step:Resource) {
    return {workspaceId:plan.workspaceId, revision:plan.revision, ...step, ...resolve(step,inspect)}
  }
  function preview(id:string) {
    const plan = current(id)
    return {...plan, steps:plan.steps.map(step => {
      if (step.kind === 'timer') return step
      const item = binding(plan,step)
      if (!isDeepStrictEqual(registry.get(step.resourceId),item)) throw Error('Unapproved or changed resource')
      return item
    })}
  }
  return {
    // Show this exact candidate for trusted user approval, including picker selection.
    registration(id:string, resourceId:string) {
      function candidate() {
        const plan = current(id)
        const step = plan.steps.find(s => s.kind !== 'timer' && s.resourceId === resourceId)
        if (!step || step.kind === 'timer') throw Error('Unknown resource')
        return binding(plan,step)
      }
      const original = candidate()
      return {details:structuredClone(original), approve() {
        if (!isDeepStrictEqual(candidate(),original)) throw Error('Registration changed')
        registry.set(resourceId,original)
      }}
    },
    revoke(resourceId:string) { registry.delete(resourceId) },
    prepare(id:string) {
      const baseline = current(id)
      const original = preview(id)
      let state = 'pending'
      function verify() {
        if (state === 'cancelled') throw Error('Cancelled')
        const fresh = preview(id)
        if (!isDeepStrictEqual(original,fresh)) throw Error('Preview changed')
        return fresh
      }
      return {
        preview:structuredClone(original),
        cancel() { state = 'cancelled' },
        confirm() {
          verify()
          if (state !== 'pending') throw Error('Already confirmed')
          state = 'approved'
          return (stepId:string) => {
            if (state !== 'approved') throw Error('Cancelled')
            const live = current(id)
            if (!isDeepStrictEqual(live,baseline)) throw Error('Preview changed')
            const resource = live.steps.find(s=>s.id===stepId)
            const step = original.steps.find(s => s.id === stepId)
            if (resource && resource.kind!=='timer' &&
                (!isDeepStrictEqual(binding(live,resource),step) ||
                 !isDeepStrictEqual(registry.get(resource.resourceId),step)))
              throw Error('Unapproved or changed resource')
            if (!step) throw Error('Unknown step')
            return step
          }
        }
      }
    }
  }
}

