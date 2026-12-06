import { describe, expect, it } from 'vitest';
import { WorkspaceNames } from '../src/host/paths';

describe('workspace names from the conversation index', () => {
  it('turns a bare folder name into the one full path seen with that name', () => {
    const names = new WorkspaceNames();
    names.learn(['d:/Projects/Nimbus', 'D:/Projects/Nimbus', 'C:\\work\\api\\']);
    expect(names.resolve('Nimbus')).toBe('d:/Projects/Nimbus');
    expect(names.resolve('nimbus')).toBe('d:/Projects/Nimbus');
    expect(names.resolve('api')).toBe('C:\\work\\api\\');
    // Never seen with a path: stays as it is.
    expect(names.resolve('Projects')).toBe('Projects');
    // Already a path: untouched.
    expect(names.resolve('e:/other/Nimbus')).toBe('e:/other/Nimbus');
  });

  it('leaves a name alone when two different folders share it', () => {
    const names = new WorkspaceNames();
    names.learn(['d:/a/app', 'd:/b/app']);
    expect(names.resolve('app')).toBe('app');
    // Bare names are never learned as paths.
    names.learn(['solo']);
    expect(names.resolve('solo')).toBe('solo');
  });
});
