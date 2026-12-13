export type Metadata = Record<string, unknown>;
export type CoverMode = 'auto' | 'manual' | 'none';
export interface CoverCandidate { path: string; source: 'manual' | 'body' | 'folder' }
export interface CoverInfo { mode: CoverMode; path: string; source: 'manual' | 'body' | 'folder' | 'broken' | 'ambiguous' | 'empty' | 'none'; candidates: CoverCandidate[]; issues: string[] }
export interface WorkInput { title: string; status: string; summary: string; next_action: string; cover: string; cover_mode?: CoverMode; featured: boolean; column: string; format: string; experience_ids: string[] }
export interface Work { id: string; title: string; path: string; status: string; summary: string; nextAction: string; cover: string; coverInfo?: CoverInfo; featured: boolean; column: string; format: string; order: number; metadata: Metadata; legacy?: boolean; materials: string[]; experienceIds: string[] }
export interface Material { title: string; path: string; summary: string; status: string; source: string; contentIds: string[]; metadata: Metadata; legacy?: boolean }
export interface ReviewInput { facts: string; hypothesis: string; next_test: string }
export interface MetricInput { captured_at: string; window: string; views: string; likes: string; saves: string; comments: string; evidence: string }
export interface Metric { id: string; captured_at: string | null; time_unknown?: boolean; recorded_at?: string; received_on?: string; window: string; views: number | null; likes: number | null; saves: number | null; comments: number | null; shares?: number | null; followers?: number | null; completion_rate?: number | null; two_second_skip_rate?: number | null; evidence: string }
export interface Publication { id: string; path: string; content_id: string; platform: string; planned_at: string; published_at: string; postUrl: string; metrics: Metric[]; metricIssues: number; review: ReviewInput; reviewedAt: string; metadata: Metadata; legacy?: boolean }
export interface ExperienceInput { title: string; summary: string; scope: string; evidence: string; next_test: string; status: string }
export interface Experience { id: string; title: string; path: string; summary: string; scope: string; evidence: string; nextTest: string; status: string; contentIds: string[]; sourcePublicationId: string; metadata: Metadata; legacy?: boolean }
export interface LibraryInfo { existing: boolean; root: string; legacyCount: number; references: { title: string; path: string }[] }
export interface Snapshot { library?: LibraryInfo; owner: string; journal: string; works: Work[]; publications: Publication[]; materials: Material[]; knowledge: Experience[] }
export type Page = 'home' | 'materials' | 'ideas' | 'production' | 'review';
