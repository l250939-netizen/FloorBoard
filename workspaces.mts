import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'

const required = z.string().trim().min(1).refine(s => !s.includes('\0'))
export const draftSchema = z.strictObject({
  name: required,
  aliases: z.array(required),
  steps: z.array(z.discriminatedUnion('kind', [
    z.strictObject({kind: z.literal('timer'), minutes: z.int().positive()}),
    z.strictObject({
      kind: z.enum(['file','folder','website','app']),
      label: required, target: required, enabled: z.boolean()
    })
  ]))
})
export type WorkspaceDraft = z.infer<typeof draftSchema>

const migrations = [
  `CREATE TABLE workspaces(
    id TEXT PRIMARY KEY, name TEXT NOT NULL, revision INTEGER NOT NULL,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  ) STRICT;
  CREATE TABLE aliases(
    normalized_name TEXT PRIMARY KEY, name TEXT NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspaces ON DELETE CASCADE
  ) STRICT;`,
  `CREATE TABLE resources(
    id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    kind TEXT NOT NULL, label TEXT NOT NULL, target TEXT NOT NULL,
    approved_at TEXT, enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
    UNIQUE(workspace_id,id)
  ) STRICT;
  CREATE TABLE steps(
    id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    position INTEGER NOT NULL, action TEXT NOT NULL, resource_id TEXT, config TEXT,
    UNIQUE(workspace_id,position),
    FOREIGN KEY(workspace_id,resource_id) REFERENCES resources(workspace_id,id),
    CHECK((action='timer' AND resource_id IS NULL AND config IS NOT NULL)
       OR (action!='timer' AND resource_id IS NOT NULL AND config IS NULL))
  ) STRICT;`
]

export class WorkspaceStore {
  private db: DatabaseSync

  constructor(path: string) {
    this.db = new DatabaseSync(path, {enableForeignKeyConstraints:true})
    try {
      this.transaction(() => {
        const version = Number(this.db.prepare('PRAGMA user_version').get()!.user_version)
        if (version < 0 || version > migrations.length) throw Error('Unsupported database version')
        for (let i = version; i < migrations.length; i++) {
          this.db.exec(migrations[i])
          this.db.exec('PRAGMA user_version = ' + (i + 1))
        }
      })
    } catch (error) {
      this.close()
      throw error
    }
  }

  close() { this.db.close() }

  private transaction<T>(work: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = work()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  list() {
    return this.db.prepare('SELECT id,name,revision FROM workspaces ORDER BY name,id').all() as
      {id:string, name:string, revision:number}[]
  }

  get(id: string) {
    const row = this.db.prepare('SELECT * FROM workspaces WHERE id=?').get(id) as
      {id:string,name:string,revision:number,created_at:string,updated_at:string} | undefined
    if (!row) return undefined
    const aliases = this.db.prepare('SELECT name FROM aliases WHERE workspace_id=? ORDER BY rowid')
      .all(id).map(a => String(a.name))
    const steps = this.db.prepare(`SELECT s.id,s.action,s.resource_id,s.config,r.workspace_id,r.kind,r.label,r.target,r.enabled,r.approved_at
      FROM steps s LEFT JOIN resources r ON r.id=s.resource_id
      WHERE s.workspace_id=? ORDER BY s.position`).all(id).map(s => {
        if (s.action !== 'timer' && (s.workspace_id !== id || s.kind !== s.action)) throw Error('Invalid resource binding')
        return s.action === 'timer'
          ? {id:String(s.id), kind:'timer' as const, minutes:Number(JSON.parse(String(s.config)).minutes)}
          : {id:String(s.id), kind:s.action as 'file'|'folder'|'website'|'app',
             resourceId:String(s.resource_id), label:String(s.label), target:String(s.target),
             enabled:Boolean(s.enabled), approvedAt:s.approved_at as string|null} })
    return {...row, aliases, steps}
  }

  delete(id: string) {
    return this.db.prepare('DELETE FROM workspaces WHERE id=?').run(id).changes === 1
  }

  create(draft: WorkspaceDraft) { return this.save(randomUUID(), draft) }
  update(id: string, draft: WorkspaceDraft, revision: number) {
    return this.save(id, draft, z.int().positive().parse(revision))
  }

  private save(id: string, input: WorkspaceDraft, revision?: number) {
    const draft = draftSchema.parse(input)
    return this.transaction(() => {
      const now = new Date().toISOString()
      if (revision === undefined) {
        this.db.prepare('INSERT INTO workspaces VALUES(?,?,1,?,?)').run(id,draft.name,now,now)
      } else {
        const result = this.db.prepare(`UPDATE workspaces SET name=?,updated_at=?,revision=revision+1
          WHERE id=? AND revision=?`).run(draft.name,now,id,revision)
        if (!result.changes) throw Error('Workspace missing or changed. Reload before saving.')
        this.db.prepare('DELETE FROM aliases WHERE workspace_id=?').run(id)
        this.db.prepare('DELETE FROM steps WHERE workspace_id=?').run(id)
        this.db.prepare('DELETE FROM resources WHERE workspace_id=?').run(id)
      }
      const alias = this.db.prepare('INSERT INTO aliases VALUES(?,?,?) ON CONFLICT(normalized_name) DO NOTHING')
      for (const name of draft.aliases) {
        const key = name.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase()
        if (!alias.run(key,name,id).changes) throw Error('Alias already used: ' + name)
      }
      const resource = this.db.prepare('INSERT INTO resources VALUES(?,?,?,?,?,NULL,?)')
      const step = this.db.prepare('INSERT INTO steps VALUES(?,?,?,?,?,?)')
      draft.steps.forEach((item, position) => {
        if (item.kind === 'timer') {
          step.run(randomUUID(),id,position,item.kind,null,JSON.stringify({minutes:item.minutes}))
        } else {
          const resourceId = randomUUID()
          resource.run(resourceId,id,item.kind,item.label,item.target,Number(item.enabled))
          step.run(randomUUID(),id,position,item.kind,resourceId,null)
        }
      })
      return this.get(id)!
    })
  }
}

