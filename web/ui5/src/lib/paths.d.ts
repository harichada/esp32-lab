export const ROUTE_ROOTS: readonly string[];

export type RouteName =
  | 'home'
  | 'lab'
  | 'learn'
  | 'missions'
  | 'projects'
  | 'parts'
  | 'compare'
  | 'settings'
  | 'share'
  | 'unknown';

export type Route = { name: RouteName; params: Record<string, string> };

export function cleanPath(pathname: string): string;
export function splitPath(pathname: string): { base: string; rest: string };
export function parseRest(rest: string): Route;
export function joinPath(base: string, rest: string): string;
export function hashToRest(hash: string): string | null;
export function rewriteRunUrl(url: string): string;
