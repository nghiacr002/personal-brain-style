import type {BrainDB} from '../../src/core/database.ts';
import {linkRepository} from '../../src/projects/project-scope.ts';

/** Registers a test folder with a new project selecting recordIds; agents get nothing otherwise. */
export function linkFolder(db: BrainDB, dir: string, recordIds: string[] = []) {
  const project = db.saveProject({
    name: 'Linked ' + Math.random().toString(36).slice(2, 8),
    description: '',
    assignments: recordIds.map((recordId) => ({recordId, override: null})),
  });
  linkRepository(dir, project.id);
  return project;
}
