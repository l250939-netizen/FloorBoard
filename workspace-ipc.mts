import { z } from 'zod'
import { draftSchema, type WorkspaceStore } from './workspaces.mts'
import type { Saved } from './bridge.ts'
import { problem } from './editor.mts'

const request = z.discriminatedUnion('op', [
  z.strictObject({op:z.literal('list')}),
  z.strictObject({op:z.literal('remove'),id:z.uuid()}),
  z.strictObject({op:z.literal('save'),draft:draftSchema,
    previous:z.strictObject({id:z.uuid(),revision:z.int().positive()}).optional()})
])
export function edit(store:WorkspaceStore, trusted:boolean, args:unknown[]):Saved[] {
  if (!trusted || args.length !== 1) throw Error('Invalid workspace request')
  const action = request.parse(args[0])
  if (action.op === 'remove') store.delete(action.id)
  if (action.op === 'save') {
    const {draft,previous} = action
    const error = problem(draft)
    if (error) throw Error(error)
    if (previous) store.update(previous.id,draft,previous.revision)
    else store.create(draft)
  }
  return store.list().map(({id,name,revision}) => {
    const {aliases,steps} = store.get(id)!
    return {id,name,revision,aliases,steps:steps.map(s => s.kind === 'timer'
      ? {kind:s.kind,minutes:s.minutes}
      : {kind:s.kind,label:s.label,target:s.target,enabled:s.enabled})}
  })
}
