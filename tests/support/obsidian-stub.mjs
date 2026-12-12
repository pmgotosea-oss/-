import { parse } from 'yaml';
export class TFile {
  constructor(path) { this.path = path; this.basename = path.split('/').at(-1).replace(/\.[^.]+$/, ''); this.extension = path.split('.').at(-1); }
}
export function getFrontMatterInfo(source) {
  const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  return { exists: !!match, frontmatter: match?.[1] || '', contentStart: match?.[0].length || 0 };
}
export const parseYaml = parse;
export const normalizePath = path => path.replaceAll('\\', '/');
